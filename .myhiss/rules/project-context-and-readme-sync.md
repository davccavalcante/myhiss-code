---
alwaysApply: true
---

# Project Context and README Sync Rules

## Objective

Ensure that core project context is consistently read before meaningful work and that root documentation stays synchronized with implementation reality.

This rule is mandatory for all chats in this repository.

## Mandatory Context Reads

Before planning or implementing non-trivial changes, always read:

- `INFO.md`
- `package.json`
- `.env`

Purpose of each file:

- `INFO.md`: product intent, scope, constraints, and target experience.
- `package.json`: runtime, scripts, dependencies, binary entrypoints, and validation commands.
- `.env`: supported provider configuration surface and runtime defaults.

Do not assume this context from memory when the task can be affected by product scope, scripts, providers, onboarding flow, or runtime behavior.

## Read Triggers

Force a fresh read of the three files when at least one condition is true:

- starting a new implementation phase
- changing CLI or TUI behavior
- changing provider integration logic
- changing scripts, runtime expectations, or binary behavior
- changing onboarding, auth, approval, or configuration flows
- updating project documentation

If any of these files changed during the session, refresh reads before finalizing decisions.

## README Synchronization Rule

The root `README.md` is the canonical public-facing project description and must remain aligned with the real project state.

Whenever behavior, architecture, setup, scripts, providers, or UX flows change:

- review root `README.md`
- update sections impacted by the change
- ensure setup commands and script names match `package.json`
- ensure provider support statements match `.env`
- ensure product narrative matches `INFO.md`

If no README update is required, explicitly confirm that documentation remains accurate.

## Missing README Handling

If `README.md` does not exist at the project root:

- create `README.md` before considering documentation work complete
- include at least: project overview, installation, startup, provider configuration summary, validation commands, and current limitations
- align wording with current implementation, not aspirational features

## Consistency Checks Before Completion

Before closing any task that can affect project understanding:

- verify referenced script commands exist in `package.json`
- verify provider names and defaults align with `.env`
- verify experience and scope descriptions do not contradict `INFO.md`
- verify README examples and command names are still valid

If inconsistencies are found, fix documentation in the same delivery whenever possible.

## Security and Documentation Hygiene

- never publish real secrets from `.env`
- keep credential examples as placeholders only
- document authentication behavior without exposing sensitive values
- avoid claiming support for providers or features not currently implemented

## Completion Standard

A task that changes behavior, setup, or user workflow is complete only when:

- `INFO.md`, `package.json`, and `.env` were reviewed for context
- `README.md` was reviewed and updated when required
- any unresolved documentation mismatch is explicitly reported as a blocker
