---
alwaysApply: true
---

# CLI and TUI Experience Rules

## Objective

These rules preserve a consistent Myhiss terminal experience across CLI and TUI work.

The product should feel comparable in clarity, safety, and responsiveness to high-quality coding terminals such as Gemini CLI, while keeping its own Python-first identity.

## Experience Baseline

- Build for a full-screen terminal workflow, not for a plain chat transcript.
- Treat the product as an agentic coding environment that can inspect files, plan steps, call tools, review diffs, and validate changes.
- Keep the user oriented at all times: current workspace, current provider, current model, current task state, and next available action must remain visible or easy to infer.
- Optimize for real project work inside the repository, not generic conversation.

## First-Run Experience

The first-run flow should be sequential and low-friction.

Preferred order:

1. welcome screen
2. workspace or trust context
3. theme selection
4. provider selection
5. authentication or local runtime setup
6. approval mode selection
7. prompt workspace

Rules for first run:

- Show one primary decision per step.
- Do not mix onboarding, prompt input, and advanced settings in one crowded screen.
- Distinguish clearly between local providers and cloud providers.
- If authentication is required, explain only the next required input.
- If authentication is not required, say so explicitly.

## Session Experience

During normal use:

- Accept natural-language task input as the main interaction pattern.
- Stream progress in a way that feels alive but does not flood the screen.
- Keep tool activity understandable: the user should know whether the system is reading files, searching code, running commands, waiting for approval, or applying changes.
- Preserve the sense that the agent is working inside the current project directory and not in an abstract remote chat.

## Review and Diff Experience

All file-changing workflows must support a readable review state before apply.

Requirements:

- show changed file paths
- separate additions, removals, and unchanged context
- maintain strong contrast in dark terminals
- never rely on color alone to communicate change meaning
- keep approval choices explicit and short

Preferred action labels:

- Apply
- Reject
- Revise

Do not default to silent file mutation in interactive flows.

## Approval and Safety Experience

The interface must make execution policy obvious.

Whenever relevant, show whether the current mode is:

- read-only
- ask-before-write
- auto-approve

For shell execution, file mutation, and destructive actions:

- make the action visible
- distinguish preview from execution
- separate analysis from apply
- make cancellation easy

## Navigation and Commands

Keyboard-first behavior is mandatory.

Expected interaction patterns:

- arrows for selection
- enter to confirm
- escape to go back or cancel
- clear, discoverable slash commands for advanced workflows

Slash commands should follow these principles:

- short names
- predictable outcomes
- no hidden destructive behavior
- visible help or discovery path

## Theme and Visual Consistency

Support a premium dark-terminal experience first, then extend to light and accessibility variants.

Minimum theme expectations:

- dark
- light
- system
- graceful fallback for ANSI-limited terminals

Visual rules:

- use a restrained visual hierarchy
- prefer near-black backgrounds for dark mode
- keep green as the primary Myhiss accent
- use success, warning, and error colors consistently
- keep syntax highlighting readable and secondary to the primary task flow

## State Design

All major terminal states must be explicit.

At minimum, the product should communicate:

- idle
- loading
- needs-input
- reviewing
- applying
- success
- error

Do not let users guess whether the system is thinking, waiting, blocked, or done.

## Copy and Tone

UI text must be:

- concise
- technical
- calm
- operational

Prefer:

- Choose theme
- Select provider
- Enter API key
- Review changes
- Apply patch

Avoid:

- vague labels
- marketing-heavy copy in core flows
- long explanatory paragraphs in high-frequency interactions

## Accessibility and Resilience

- Do not rely only on color to indicate meaning.
- Preserve usability in narrow terminal widths.
- Avoid layouts that break when paths, model names, or commands are long.
- Do not assume all terminals render Unicode or emoji consistently.
- Ensure core flows remain understandable in ANSI-only environments.

## Completion Standard

Any CLI or TUI change is only acceptable when it preserves:

- sequential onboarding
- explicit state transitions
- readable diff review
- clear approval mechanics
- consistent terminal copy
