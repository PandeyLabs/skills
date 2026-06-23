# 🧪 PandeyLabs / skills

A collection of [Claude Code](https://docs.claude.com/en/docs/claude-code) skills for AWS infrastructure and developer tooling — built from real production experience.

## Skills

| Skill | Description |
|-------|-------------|
| [jupyter-microvm-skill](./jupyter-microvm-skill/) | Run JupyterLab inside an AWS Lambda MicroVM — Firecracker isolation, stateful sessions, auto-suspend/resume |

## Usage

Clone the repo and point Claude Code at any skill folder:

```bash
cp -r skills/<skill-name> ~/.claude/skills/
```

Then ask Claude to execute it — e.g., *"Set up Jupyter on a Lambda MicroVM."*

## About

Built by [Rajesh Kumar Pandey](https://github.com/PandeyLabs) — Principal Engineer at AWS, working on Lambda MicroVMs and serverless infrastructure.

## License

[Apache License 2.0](./jupyter-microvm-skill/LICENSE)
