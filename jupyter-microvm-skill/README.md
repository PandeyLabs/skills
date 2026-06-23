# 🚀 Jupyter on AWS Lambda MicroVMs

[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)

Run a **JupyterLab** notebook server inside an **AWS Lambda MicroVM** — Firecracker
VM-level isolation, stateful kernel memory across sessions, auto-suspend when idle,
and resume on traffic. Ideal for multi-tenant notebook sandboxes that run untrusted code.

This repo is also a [Claude Code](https://docs.claude.com/en/docs/claude-code) **skill**:
drop it in your skills directory and Claude will walk you through the full flow — IAM role,
image build, launch, auth, testing, and opening the browser UI.

## ✨ Features

- **VM-level isolation** — each notebook runs in its own Firecracker microVM
- **Stateful sessions** — kernel memory and disk persist across requests
- **Auto-suspend / resume** — suspends when idle, resumes on traffic (saves cost)
- **ARM64 (Graviton)** — runs on AWS's most efficient compute
- **Platform auth** — JWE tokens handle authentication; no Jupyter passwords needed

## 📁 What's Inside

| File | Purpose |
|------|---------|
| `SKILL.md` | Full skill instructions + gotchas (for Claude Code or humans) |
| `Dockerfile` | JupyterLab app layer (Lambda builds it server-side and snapshots it) |
| `scripts/launch.sh` | One-shot: build image → run MicroVM → print connection info |
| `scripts/ws-test.mjs` | Run `print(6*7)` in a kernel over WebSocket |
| `scripts/browser-proxy.mjs` | Local proxy that injects auth so a browser can reach the UI |
| `scripts/trust-policy.json` | IAM trust policy for the build role |
| `scripts/build-permissions.json` | IAM permissions for the build role |

## ⚡ Quick Start

### Prerequisites

- **AWS CLI v2** with the `lambda-microvms` service (`aws lambda-microvms help`)
- AWS credentials for an account with MicroVM access
- A supported region: `us-east-1`, `us-east-2`, `us-west-2`, `eu-west-1`, or `ap-northeast-1`

### Launch

```bash
# 1. One-time setup: S3 bucket + IAM build role (see SKILL.md step 1)

# 2. Build image + run MicroVM
REGION=us-east-1 ACCOUNT=<your-account-id> BUCKET=<your-bucket> ./scripts/launch.sh

# 3. Open the JupyterLab UI in your browser
ENDPOINT=<endpoint> TOKEN=<token> node scripts/browser-proxy.mjs
# → http://127.0.0.1:3000/lab
```

See [SKILL.md](./SKILL.md) for the full step-by-step walkthrough, including IAM setup,
image building, WebSocket testing, and teardown.

## 🧑‍💻 Use as a Claude Code Skill

Copy this folder into `~/.claude/skills/jupyter-on-lambda-microvm/` (or your
project's `.claude/skills/`), then ask Claude:

> *"Set up Jupyter on a Lambda MicroVM."*

Claude will follow the instructions in `SKILL.md` end-to-end.

## 🔬 Prove It's Really a MicroVM

In a notebook cell:

```python
import platform
print("arch  :", platform.machine())   # aarch64 (ARM64)
print("kernel:", platform.release())   # ...amzn2023.aarch64 — Lambda base
print("pid1  :", open("/proc/1/cmdline","rb").read().replace(b"\0",b" ").decode())
```

PID 1 being `jupyter-lab` — not `systemd`, not a container shim sharing the host kernel
— is the signature of a snapshot-resumed Firecracker microVM.

## ⚠️ Important Notes

- **Auth tokens expire** — max 60 minutes. Re-mint when you get a 403.
- **Running MicroVMs bill for compute**; suspended ones bill only snapshot storage.
  Always **terminate** when done (`launch.sh` prints the command).
- **Multi-tenant use** — generate per-session secrets in the `/run` lifecycle hook,
  not at image build time, to avoid cloning snapshot values across MicroVMs.

## 🤝 Contributing

Contributions welcome! See [CONTRIBUTING.md](./CONTRIBUTING.md) for guidelines.

## 📄 License

[Apache License 2.0](./LICENSE) — Copyright 2026 Rajesh Kumar Pandey.

---

*Built and verified end-to-end against Lambda MicroVMs in `us-east-1`.*
