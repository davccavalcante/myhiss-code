---
alwaysApply: true
---

# Development Lifecycle Rules

## Objective

These rules govern how work must be executed in this project from discovery through validation.

The agent must not advance work as if it were complete until the appropriate review and verification steps for the current phase have been performed or an explicit blocker has been documented.

## Core Principles

- Follow project rules in every chat in this repository.
- Prefer small, reviewable changes over large speculative rewrites.
- Verify each meaningful change before declaring it done.
- Treat failed validation as an unfinished task, not as a completed delivery.
- If a required check cannot run, state the reason clearly and identify the blocker.

## Phase Rules

## 1. Discovery

Before editing code or configuration:

- Read the files directly related to the task.
- Inspect neighboring files to match existing conventions.
- Identify the relevant scripts, tests, or diagnostics already available in `package.json`.
- If the task affects architecture, flows, providers, or runtime behavior, review the related configuration and entrypoints first.

Exit criteria for Discovery:

- The affected files and runtime area are identified.
- The expected verification path is known.

## 2. Planning

For non-trivial work:

- Break the task into clear steps.
- Sequence implementation before validation, but define validation before coding is considered complete.
- Prefer reusing existing libraries and patterns over introducing new dependencies.

Exit criteria for Planning:

- The next implementation step is clear.
- The required review and test steps are known.

## 3. Implementation

During implementation:

- Keep changes scoped to the task.
- Prefer editing existing files over creating new files unless a new file is required.
- Do not introduce secrets, credentials, or unsafe logging.
- Follow the project's established TypeScript, Node.js, CLI, and TUI patterns.
- When changing behavior, update the nearest relevant tests if the project already has a related test location or pattern.

Exit criteria for Implementation:

- The requested change is fully implemented.
- The change is ready for review and validation.

## 4. Review

Before considering a task complete:

- Review the changed files for correctness, consistency, and unnecessary complexity.
- Confirm that naming, structure, and flow align with project conventions.
- Check that user-facing behavior is explicit and safe, especially for destructive or configuration-changing actions.
- Confirm that error paths and edge cases are handled to a reasonable degree for the scope of the change.

Exit criteria for Review:

- The change is internally consistent.
- No obvious cleanup items remain in the edited scope.

## 5. Validation

Validation is mandatory after code or behavior changes.

Minimum validation requirements:

- Run the relevant project checks available for the changed area.
- Run type checking when TypeScript code may be affected.
- Run targeted tests when the repository already contains relevant tests.
- Run smoke or runtime diagnostics when the change affects startup, CLI behavior, provider setup, or terminal workflows.

If no automated test exists for a changed behavior:

- Perform the most relevant available verification.
- State that coverage is limited.
- Prefer adding or updating a focused test when the repository already has a suitable test pattern.

Exit criteria for Validation:

- Required checks passed, or
- The failure or missing prerequisite is explicitly documented.

## Verification Matrix

Use this matrix to decide what must run before closing work.

### TypeScript or runtime logic changes

- Run `npm run typecheck`.

### Provider logic or service integration changes

- Run `npm run typecheck`.
- Run `npm run test:provider`.
- Run any targeted provider tests relevant to the touched files.

### Provider recommendation or profile logic changes

- Run `npm run typecheck`.
- Run `npm run test:provider-recommendation`.

### CLI startup, command flow, or terminal runtime changes

- Run `npm run typecheck`.
- Run `npm run smoke`.
- Run `npm run doctor:runtime` when the change can affect runtime readiness.

### Runtime hardening or release-readiness work

- Run `npm run hardening:check`.
- Run `npm run hardening:strict` when the environment is fully prepared.

### Documentation-only or metadata-only changes

- Review for correctness and consistency.
- Skip runtime checks only if no executable behavior or configuration contract changed.

## Blocker Handling

If a required validation step cannot run:

- Do not hide or ignore the issue.
- Report the exact command and the exact blocker.
- Distinguish between code failure, missing dependency, missing toolchain, and environment limitation.
- Keep the task status explicit: implemented but blocked on validation, not fully complete.

Examples of valid blockers:

- dependencies are not installed
- `tsc` is unavailable in the current environment
- a required local provider is not running
- credentials needed for runtime verification are intentionally absent

## Quality Gates

The agent must not move to the next lifecycle phase as if the previous one were complete unless:

- Discovery has enough context for a safe implementation.
- Review has been performed after implementation.
- Validation has been attempted after review.
- Any remaining blockers are explicitly described to the user.

## Change Completion Standard

A task is complete only when all of the following are true:

- the requested change is implemented
- the edited files were reviewed
- the relevant checks were run
- results or blockers were reported clearly

## Project-Specific Notes

- This repository currently exposes validation scripts in `package.json`; use those scripts instead of inventing ad hoc alternatives when they fit the task.
- If `npm run typecheck` or any scripted validation fails because dependencies are missing, install prerequisites only when appropriate for the task and environment, then rerun the check.
- For terminal UX or workflow changes, prefer validation that covers both startup behavior and the affected task flow.
