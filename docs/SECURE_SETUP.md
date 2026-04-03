# Secure Setup and Onboarding

## 1. Clone and Install

```bash
git clone https://github.com/davccavalcante/myhiss-code.git
cd myhiss-code
npm install
```

## 2. Enable Local Git Protections

```bash
npm run security:install-hooks
```

This configures `.githooks` as the active Git hooks path and enables:

- pre-commit secret checks
- pre-push secret checks
- pre-push runtime hardening checks

## 3. Configure Environment Safely

The repository includes `.env.local` with placeholder values only. Treat `.env.local` as a shared example file, not as a secret store.

- Keep real credentials in shell-scoped environment variables or other local untracked files.
- Never commit `.env`, secret `.env.*` variants, `.myhiss`, or `INFO.md`.
- Keep `.env.local` and `.env.local.example` placeholder-only in shared branches.

Minimal local provider setup:

```bash
npm run profile:init -- --provider ollama --model llama3.2
npm run dev
```

Cloud provider setup using shell-scoped variables:

```bash
GOOGLE_API_KEY='<YOUR_KEY>' npm run dev
```

## 4. Secure Onboarding Flow

1. Start the CLI with `npm run dev`.
2. Trust the workspace.
3. Choose theme.
4. Choose provider.
5. Enter credential only when required.
6. Select approval mode.
7. Confirm readiness and continue to the prompt loop.

Runtime state is stored in `.myhiss` and is excluded from version control.

## 5. Validation Before Commit and Push

Run these checks locally:

```bash
npm run security:secrets:staged
npm run hardening:strict
```

Optional release-readiness checks:

```bash
npm run typecheck
npm run test:cli
npm run test:provider-recommendation
npm run test:scripts
npm run test:provider
npm run smoke
npm run doctor:runtime:json
npm pack --dry-run
```

## 6. CI/CD Automation

The repository includes GitHub Actions workflows:

- `.github/workflows/ci.yml`
- `.github/workflows/release.yml`

They enforce type safety, tests, smoke checks, hardening checks, package dry-runs, dependency audit, and secret-guard validation across changed ranges.
