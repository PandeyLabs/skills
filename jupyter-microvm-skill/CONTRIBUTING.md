# Contributing

Thanks for your interest in improving this project! Here's how to get involved.

## Reporting Issues

- Open a GitHub Issue describing the problem or feature request.
- Include your AWS CLI version, region, and any error output.

## Submitting Changes

1. **Fork** this repository.
2. Create a **feature branch** from `main`:
   ```bash
   git checkout -b my-feature
   ```
3. Make your changes and test them end-to-end against a real MicroVM.
4. **Commit** with a clear message:
   ```bash
   git commit -m "Add support for custom port mapping"
   ```
5. **Push** and open a Pull Request against `main`.

## Guidelines

- Keep the skill self-contained — someone should be able to clone this repo and follow SKILL.md from scratch.
- Scripts should be POSIX-compatible where possible (`bash` is fine; avoid `zsh`-isms).
- Document any new "gotchas" you discover in the SKILL.md **Gotchas** section.
- Don't commit credentials, tokens, or account-specific values.

## Code of Conduct

Be kind, constructive, and respectful. We're all here to learn and build cool things.

## License

By contributing, you agree that your contributions will be licensed under the [Apache License 2.0](./LICENSE).
