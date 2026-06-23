---
name: jupyter-on-lambda-microvm
description: Set up and run a JupyterLab notebook server on an AWS Lambda MicroVM (Firecracker-isolated, stateful, suspend-when-idle). Use when the user wants to run Jupyter, a notebook kernel, or an isolated interactive Python sandbox on Lambda MicroVMs, or asks to deploy/launch/test a MicroVM image. Covers the full path: IAM build role + S3 bucket, create-microvm-image, run-microvm, JWE auth tokens, HTTP + WebSocket testing, a browser proxy for the UI, and teardown.
---

# Jupyter on AWS Lambda MicroVMs

Launch JupyterLab inside a Lambda MicroVM and reach it over the per-MicroVM HTTPS
endpoint. A MicroVM gives VM-level (Firecracker) isolation, keeps kernel memory +
disk across the session, auto-suspends when idle, and resumes on traffic — ideal
for multi-tenant notebook sandboxes that run untrusted code.

## When to use

- Running JupyterLab / a notebook kernel / an interactive Python sandbox on Lambda MicroVMs.
- Deploying or testing any HTTP+WebSocket app on a MicroVM (the flow generalizes).

## Prerequisites (check these first)

1. **AWS CLI v2** with the `lambda-microvms` service. Verify:
   `aws lambda-microvms help` — if it errors with "Invalid choice", the CLI is too
   old. Install v2 from https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip
   into `~/.local` (no sudo): `./aws/install --install-dir ~/.local/aws-cli --bin-dir ~/.local/bin`.
2. **Credentials** for the target account: `aws sts get-caller-identity`.
3. **Region** where MicroVMs are available (us-east-1, us-east-2, us-west-2,
   eu-west-1, ap-northeast-1 at launch). Confirm with
   `aws lambda-microvms list-managed-microvm-images --region <REGION>` — this also
   gives you the base-image ARN.

Set these shell vars and reuse them throughout (fill in ACCOUNT/REGION/BUCKET):

```bash
export REGION=us-east-1
export ACCOUNT=<your-account-id>
export BUCKET=microvm-jupyter-$ACCOUNT-$REGION
export IMAGE_NAME=jupyter-lab
export IMAGE_ARN=arn:aws:lambda:$REGION:$ACCOUNT:microvm-image:$IMAGE_NAME
```

## Steps

### 1. One-time setup: S3 bucket + IAM build role

The build role is assumed by Lambda to pull your zip from S3 and write build logs.

```bash
aws s3api create-bucket --bucket $BUCKET --region $REGION   # add --create-bucket-configuration LocationConstraint=$REGION outside us-east-1
aws iam create-role --role-name MicrovmBuildRole \
  --assume-role-policy-document file://scripts/trust-policy.json
# edit scripts/build-permissions.json to point at your bucket, then:
aws iam put-role-policy --role-name MicrovmBuildRole \
  --policy-name MicrovmBuildPermissions \
  --policy-document file://scripts/build-permissions.json
```

### 2. Package the Dockerfile and upload to S3

You do NOT build locally. Lambda runs the Dockerfile server-side and snapshots the
running process. The `Dockerfile` here installs JupyterLab and disables Jupyter's
own auth/XSRF (the MicroVM JWE token is the auth boundary).

```bash
zip -j app.zip Dockerfile
aws s3 cp app.zip s3://$BUCKET/jupyter/app.zip
```

### 3. Create the MicroVM image

`--base-image-arn` is the Lambda managed base (kernel + OS); your Dockerfile is the
app layer on top. Use the ARN from `list-managed-microvm-images`.

```bash
aws lambda-microvms create-microvm-image --region $REGION \
  --name $IMAGE_NAME \
  --code-artifact uri=s3://$BUCKET/jupyter/app.zip \
  --base-image-arn arn:aws:lambda:$REGION:aws:microvm-image:al2023-1 \
  --build-role-arn arn:aws:iam::$ACCOUNT:role/MicrovmBuildRole
```

Poll until `CREATED` (takes a few minutes). **The identifier must be the full ARN,
not the bare name** — the bare name returns `Invalid ARN format`:

```bash
aws lambda-microvms get-microvm-image --region $REGION \
  --image-identifier $IMAGE_ARN --query state --output text
```

If `CREATE_FAILED`, read build logs in CloudWatch under
`/aws/lambda/microvms/$IMAGE_NAME`.

### 4. Run a MicroVM

```bash
aws lambda-microvms run-microvm --region $REGION \
  --image-identifier $IMAGE_ARN \
  --ingress-network-connectors "arn:aws:lambda:$REGION:aws:network-connector:aws-network-connector:ALL_INGRESS" \
  --egress-network-connectors  "arn:aws:lambda:$REGION:aws:network-connector:aws-network-connector:INTERNET_EGRESS" \
  --idle-policy '{"autoResumeEnabled":true,"maxIdleDurationSeconds":900,"suspendedDurationSeconds":1800}' \
  --maximum-duration-in-seconds 28800
```

Capture `microvmId` and `endpoint` from the response. Wait for `RUNNING`:

```bash
aws lambda-microvms get-microvm --region $REGION --microvm-identifier <MVM_ID> --query state --output text
```

### 5. Mint an auth token

Every request needs a JWE token. **Max expiration is 60 minutes** (120 is rejected).
Write only stdout to the file — do not redirect `2>&1`, or a CLI error gets captured
as if it were the token.

```bash
aws lambda-microvms create-microvm-auth-token --region $REGION \
  --microvm-identifier <MVM_ID> \
  --expiration-in-minutes 60 \
  --allowed-ports '[{"allPorts":{}}]' \
  --query 'authToken."X-aws-proxy-auth"' --output text
```

### 6. Test it

HTTP health check (port defaults to 8080):

```bash
curl "https://<ENDPOINT>/api" -H "X-aws-proxy-auth: <TOKEN>"   # -> {"version": "..."}
```

Execute code in a kernel over WebSocket — the auth model differs from HTTP:
**WebSockets authenticate via subprotocols, not the header**:

```
lambda-microvms
lambda-microvms.authentication.<TOKEN>
lambda-microvms.port.8080
```

Run `node scripts/ws-test.mjs` (set `ENDPOINT` and `TOKEN` env vars) to create a
kernel and run `print(6*7)` over the WebSocket. Expect `kernel replied: 42`.

### 7. (Optional) Open the JupyterLab UI in a browser

A browser can't attach the auth header or WS subprotocols, so run the local
proxy that injects them, then open the printed URL:

```bash
ENDPOINT=<ENDPOINT> TOKEN=<TOKEN> node scripts/browser-proxy.mjs
# open http://127.0.0.1:3000/lab
```

If on a remote dev host, tunnel first: `ssh -L 3000:127.0.0.1:3000 <host>`.

### 8. Teardown (stops billing)

Running MicroVMs incur compute charges; suspended ones incur only snapshot storage.
Terminate when done:

```bash
aws lambda-microvms terminate-microvm --region $REGION --microvm-identifier <MVM_ID>
```

## Proving it really runs in a MicroVM

Run inside a notebook cell:

```python
import platform
print("arch  :", platform.machine())   # aarch64 (MicroVMs are ARM64)
print("kernel:", platform.release())   # ...amzn2023.aarch64 — Lambda base image
print("pid1  :", open("/proc/1/cmdline","rb").read().replace(b"\0",b" ").decode())
```

`pid1` is your `jupyter-lab` command (the app IS the machine's init) — that's a
snapshot-resumed Firecracker microVM, not a container (which would share the host
kernel) and not a booted OS (where PID 1 is systemd/init).

## Gotchas (learned the hard way)

- **Old AWS CLI v1 has no `lambda-microvms` service** — install v2.
- **`get-microvm-image` needs the full image ARN**, not the bare name.
- **Auth token max is 60 minutes.** Re-mint when the UI starts returning 403.
- **Never capture token with `2>&1`** — a CLI error string ends up in the token file.
- **HTTP uses the `X-aws-proxy-auth` header; WebSockets use subprotocols.** A proxy
  for the browser UI must inject both, and preserve Jupyter's own WS subprotocol
  (`v1.kernel.websocket.jupyter.org`) so negotiation still works.
- **Jupyter as root** needs `--allow-root`; headless API access needs
  `--ServerApp.disable_check_xsrf=True`.
- **Snapshot uniqueness**: apps that mint secrets/IDs at startup will clone them
  across MicroVMs. For multi-tenant use, generate per-session state in the `/run`
  lifecycle hook instead of baking it into the snapshot.
```
