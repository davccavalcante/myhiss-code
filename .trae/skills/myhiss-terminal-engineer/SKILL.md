# Terminal Engineer Skill

## Description
This skill owns the implementation of the `myhiss-code` terminal runtime. It covers CLI entrypoints, provider session setup, edit and patch execution, local state handling, and release-safe automation.

## Responsibilities
- Implement reliable CLI and TUI behavior with TypeScript and Node.js.
- Maintain provider bootstrap, credential persistence, and model selection flows.
- Keep file editing, review, and rollback paths deterministic and testable.
- Ensure compatibility between development scripts, build artifacts, and published binaries.

## Engineering Principles
- Secure by default
- Strong validation before writes
- Minimal dependency surface
- Production-ready automation

## Integration
This skill consumes UI guidance from `myhiss-terminal-design` and exposes execution primitives used by `myhiss-terminal-tasks`.
