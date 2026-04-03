# Project Rules

## Scope
This repository contains the `myhiss-code` CLI runtime, provider integration services, security guard scripts, and project automation.

## Mandatory Validation
- Run `npm run typecheck` after every code change.
- Run `npm run test:cli`, `npm run test:provider-recommendation`, `npm run test:scripts`, and `npm run test:provider` before closing a change set.
- Run `npm run smoke` before release-oriented changes.

## Security
- Never commit `.env`, `.env.*` secret variants, `.myhiss`, or `INFO.md`.
- Keep API credentials in the local runtime store only.
- Preserve `0o600` permissions on generated credential and profile files.

## Implementation Conventions
- Keep all source code, scripts, prompts, and repository metadata in English.
- Prefer existing TypeScript utilities and Node.js standard library modules before adding dependencies.
- Keep file mutations workspace-scoped and reversible whenever possible.

## Documentation Consistency
- Keep `.trae/skills` aligned with the project structure described in `INFO.md`.
- Update CI and onboarding instructions together whenever validation commands change.
