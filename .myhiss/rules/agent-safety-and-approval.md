---
alwaysApply: false
description: "Use this rule when implementing approval modes, shell execution, diff review, provider authentication, workspace trust, or other agentic actions with user safety implications."
---

# Agent Safety and Approval Rules

## Objective

Use these rules for work that affects trust, approval, execution safety, or credential handling.

The user experience must feel powerful, but never ambiguous about what the agent is allowed to do.

## Safety Model

The terminal should behave as a controlled agent with explicit permission boundaries.

Every agentic action should fit one of these categories:

- inspect only
- propose changes
- run command
- apply file changes
- configure provider

The current category should remain understandable to the user.

## Approval Modes

When approval modes are implemented or changed:

- clearly name the active mode
- keep mode semantics stable across the product
- distinguish read-only from ask-before-write from auto-approve
- never blur review mode with apply mode

If a mode can execute commands or write files automatically, the UI must make that capability obvious before use.

## Shell Execution Rules

For shell-facing workflows:

- show the command before or during execution
- separate command planning from command execution
- expose success, failure, and cancellation clearly
- avoid hidden background execution for risky actions

If a command can change project state, the user should be able to infer that immediately from the interface.

## Diff and File Apply Rules

Before applying file mutations in interactive flows:

- present a readable diff or patch summary
- identify target files clearly
- show explicit approval options
- preserve a clear reject path

Do not silently convert a review flow into an apply flow.

## Workspace Trust Rules

If the product uses workspace-level configuration or local instructions:

- make trust status visible during onboarding
- explain why trust matters in one concise line
- avoid loading powerful local behavior without a visible trust decision when trust is part of the design

## Authentication and Credentials

Credential flows must be minimal and safe.

Rules:

- never echo secrets back to the screen
- never log API keys
- distinguish providers that require credentials from providers that do not
- keep setup instructions short and action-oriented
- prefer workspace-local configuration when that is the intended project behavior

The `.env` file is configuration context, not a place to expose secrets in logs or previews.

## Tool Observation and Recovery

When an agentic action fails:

- describe what failed
- identify whether the issue is provider, network, tool, command, or permissions related
- preserve user context
- offer a safe next step such as retry, revise, switch provider, or cancel

Do not leave the interface in a silent failure state.

## UX Consistency Requirements

Safety features must feel like part of the product, not external interruptions.

That means:

- approval prompts should use the same copy style as the rest of the terminal
- warnings should be concise and precise
- trust, approval, and apply flows should remain visually consistent across providers and tasks
- riskier actions should produce stronger visual emphasis without turning the entire UI into warning noise

## Validation Expectations

When changing behavior covered by this rule, validate with the most relevant combination of:

- `npm run typecheck`
- `npm run smoke`
- `npm run doctor:runtime`
- `npm run test:provider`
- `npm run test:provider-recommendation`

If validation is blocked by environment limitations, document the exact blocker explicitly.
