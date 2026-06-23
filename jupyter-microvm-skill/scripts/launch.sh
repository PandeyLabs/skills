#!/usr/bin/env bash
# End-to-end: build a Jupyter MicroVM image, run it, and print connection info.
# Assumes the S3 bucket + MicrovmBuildRole already exist (see SKILL.md step 1).
#
# Usage:
#   REGION=us-east-1 ACCOUNT=123456789012 BUCKET=my-bucket ./launch.sh
set -euo pipefail

: "${REGION:?set REGION}"; : "${ACCOUNT:?set ACCOUNT}"; : "${BUCKET:?set BUCKET}"
IMAGE_NAME="${IMAGE_NAME:-jupyter-lab}"
IMAGE_ARN="arn:aws:lambda:${REGION}:${ACCOUNT}:microvm-image:${IMAGE_NAME}"
HERE="$(cd "$(dirname "$0")/.." && pwd)"   # repo root (Dockerfile lives here)

echo "==> Package + upload Dockerfile"
( cd "$HERE" && zip -j -FS /tmp/app.zip Dockerfile >/dev/null )
aws s3 cp /tmp/app.zip "s3://${BUCKET}/jupyter/app.zip"

echo "==> create-microvm-image"
aws lambda-microvms create-microvm-image --region "$REGION" \
  --name "$IMAGE_NAME" \
  --code-artifact "uri=s3://${BUCKET}/jupyter/app.zip" \
  --base-image-arn "arn:aws:lambda:${REGION}:aws:microvm-image:al2023-1" \
  --build-role-arn "arn:aws:iam::${ACCOUNT}:role/MicrovmBuildRole" >/dev/null

echo "==> Wait for image CREATED (full ARN required)"
while :; do
  s=$(aws lambda-microvms get-microvm-image --region "$REGION" \
        --image-identifier "$IMAGE_ARN" --query state --output text)
  echo "    image: $s"
  [ "$s" = "CREATED" ] && break
  [ "$s" = "CREATE_FAILED" ] && { echo "build failed; see CloudWatch /aws/lambda/microvms/${IMAGE_NAME}"; exit 1; }
  sleep 15
done

echo "==> run-microvm"
RUN=$(aws lambda-microvms run-microvm --region "$REGION" \
  --image-identifier "$IMAGE_ARN" \
  --ingress-network-connectors "arn:aws:lambda:${REGION}:aws:network-connector:aws-network-connector:ALL_INGRESS" \
  --egress-network-connectors  "arn:aws:lambda:${REGION}:aws:network-connector:aws-network-connector:INTERNET_EGRESS" \
  --idle-policy '{"autoResumeEnabled":true,"maxIdleDurationSeconds":900,"suspendedDurationSeconds":1800}' \
  --maximum-duration-in-seconds 28800)
MVM=$(echo "$RUN"  | python3 -c 'import sys,json;print(json.load(sys.stdin)["microvmId"])')
EP=$(echo "$RUN"   | python3 -c 'import sys,json;print(json.load(sys.stdin)["endpoint"])')

echo "==> Wait for RUNNING"
while :; do
  s=$(aws lambda-microvms get-microvm --region "$REGION" --microvm-identifier "$MVM" --query state --output text)
  echo "    microvm: $s"; [ "$s" = "RUNNING" ] && break; sleep 5
done

echo "==> Mint token (60 min max; stdout only, no 2>&1)"
TOKEN=$(aws lambda-microvms create-microvm-auth-token --region "$REGION" \
  --microvm-identifier "$MVM" --expiration-in-minutes 60 \
  --allowed-ports '[{"allPorts":{}}]' \
  --query 'authToken."X-aws-proxy-auth"' --output text)

echo "==> Health check"
curl -s "https://${EP}/api" -H "X-aws-proxy-auth: ${TOKEN}" ; echo

cat <<EOF

Ready.
  MVM_ID   = $MVM
  ENDPOINT = $EP

  Test kernel:  ENDPOINT=$EP TOKEN='$TOKEN' node scripts/ws-test.mjs
  Browser UI:   ENDPOINT=$EP TOKEN='$TOKEN' node scripts/browser-proxy.mjs   # http://127.0.0.1:3000/lab
  Terminate:    aws lambda-microvms terminate-microvm --region $REGION --microvm-identifier $MVM
EOF
