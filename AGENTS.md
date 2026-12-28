# Project Guidelines

Standard React + Vite + TanStack Router application.

<!-- BEGIN:adstok-code-rules (same text in every AdStok repo; owner: Ares) -->
# Code rules

Set by Andreas Papageorge (AdStok). They apply to every change in this repo, by any person or AI agent, and are the same in every AdStok repo on GitHub.

## Rule #1: Zero regression policy

Regression tests so we never lose features we're working on.

- Every feature gets a test. Add or update a test with every change.
- All existing tests must pass before a change is merged.
- Never delete or weaken a test. If a test fails, fix the code, not the test.
- CI helps: the "Rule 1" check fails if a test file is deleted, the number of tests drops, new skip/only/todo markers appear, or the test, typecheck, lint or build script changes. It cannot catch every weakened test, so the adversarial review must check test changes too.

## Rule #2: Nothing gets published without an adversarial review

The AI goes back over its own code to find bugs and security issues.

- After writing code, run a fresh pass (another agent, or a new review run told to find faults) that hunts for bugs, broken features and security holes.
- Write the findings in the pull request, under "Adversarial review". Say what was fixed and what is still open.
- No review, no publish. CI checks that the pull request has the "Adversarial review" section filled in.

## Rule #3: CI

TypeScript type checks and tests run on GitHub on every push and pull request to catch bugs and security issues.

- CI runs: install, type check (`tsc --noEmit`), lint, tests, dependency audit (`npm audit`), secret scan and code scan.
- Nothing merges with a red check. (GitHub enforces this once branch protection with required checks is turned on.)
- Work happens on branches and pull requests, never straight to main.

## Also: nothing goes live without Andreas's OK

No merge or push to main, no deploy, no production env vars, keys or webhooks, unless Andreas has approved that exact item. Feature branches and draft pull requests only.
<!-- END:adstok-code-rules -->
