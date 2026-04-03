# Terminal Tasks Skill

## Description
This skill defines the user workflows executed by `myhiss-code`, including prompt handling, review loops, provider-assisted edits, patch orchestration, and operational readiness checks.

## Responsibilities
- Orchestrate interactive tasks from prompt intake to final approval.
- Keep retry, apply, reject, and revise flows coherent for end users.
- Coordinate task execution with provider runtime validation and local workspace safety checks.
- Support repeatable workflows for onboarding, editing, patching, diagnostics, and release validation.

## Workflow Principles
- Explicit state transitions
- Safe defaults for writes
- Clear operator feedback
- Recoverable failure paths

## Integration
This skill relies on `myhiss-terminal-design` for presentation and `myhiss-terminal-engineer` for implementation and runtime guarantees.
