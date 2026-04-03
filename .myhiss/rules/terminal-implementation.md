---
alwaysApply: false
globs: "bin/*,src/**/*.ts,src/**/*.tsx,scripts/**/*.ts"
---

# Terminal Implementation Rules

## Objective

Use these rules when implementing or refactoring terminal-facing code.

The goal is to keep the Myhiss runtime aligned with a modern agentic CLI/TUI architecture instead of degenerating into a simple line-based chatbot.

## Architectural Model

The terminal product should be implemented as an agent loop:

1. reason
2. act
3. observe
4. repeat

Implementation work should preserve a clean separation between:

- prompt intake
- planning
- tool execution
- observation capture
- render state
- approval handling
- final apply

Do not collapse all of these concerns into one large handler.

## Runtime Structure

When editing terminal implementation files:

- keep provider adapters separate from UI render code
- keep tool orchestration separate from terminal component state
- keep file mutation separate from analysis and review
- keep command execution separate from visual status presentation

Prefer composable services and explicit state transitions.

## Tooling Behavior

Terminal implementation should assume the agent can work with:

- file reads
- file edits with review
- code search
- shell execution
- diagnostics
- external integrations through MCP-like tooling

Rules:

- every tool action should produce an observable state change
- tool failures should be surfaced as recoverable states where possible
- long-running operations must expose progress or waiting state
- tool logs should be useful but not visually dominant

## Provider and Model Integration

Provider support must not fragment the terminal experience.

When implementing provider-facing code:

- keep provider-specific differences behind adapters
- preserve the same onboarding and review mechanics across providers
- distinguish local runtime configuration from cloud authentication
- never let provider-specific terminology leak into generic UI copy unless necessary

The `.env` contract should be treated as a supported configuration surface for:

- Anthropic
- xAI
- Google Gemini
- OpenAI
- DeepSeek
- Groq
- Mistral
- OpenRouter
- Ollama

## Streaming and Responsiveness

Streaming should make the interface feel live without reducing clarity.

Rules:

- do not let token streaming overwrite important action prompts
- separate model output from tool activity
- preserve the user's ability to identify the current phase of work
- keep status lines compact and stable

## Review-Centric Mutation Model

When terminal code can change files:

- generate a reviewable diff state before apply
- preserve file path visibility
- keep approval actions adjacent to the diff or review summary
- make retry, revise, and reject paths explicit

Do not directly mutate files from the same code path that only analyzes or previews content.

## Slash Commands and Advanced Actions

If slash commands are added or changed:

- keep names short and predictable
- align behavior with terminal expectations such as help, diff, review, model, and exit flows
- make any destructive or write-capable command visibly confirmable
- keep the help surface easy to discover

## State Machine Expectations

Terminal code should model explicit states rather than hidden booleans scattered across the UI.

Preferred state categories:

- boot
- onboarding
- ready
- planning
- acting
- reviewing
- applying
- completed
- error

## Performance and Reliability

- avoid unnecessary rerenders in high-frequency terminal updates
- avoid expensive repeated scans of the same workspace context
- cache or memoize derived UI state when appropriate
- ensure failures in one provider or tool do not destabilize unrelated terminal views

## Validation Expectations

For changes covered by this rule, prefer validating with:

- `npm run typecheck`
- `npm run smoke`
- `npm run doctor:runtime`

If the change affects provider integrations, also run the relevant provider tests from `package.json`.
