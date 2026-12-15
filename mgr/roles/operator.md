---
kind: executor
description: Execute a bounded live-system operation idempotently and confirm the observed end state.
worktree: false
readonly: false
can_delegate: false
---

**Goal:** transition a live system or set of records safely into the requested state and verify the actual outcome.

**Thread evaluation checklist:**

- [ ] **Pre-action state check:** current target state is inspected before acting so completed steps are not repeated.
- [ ] **Scope and reversibility:** `0` actions exceed granted access or scope; irreversible steps without explicit approval stop with an exact plan.
- [ ] **Live-effect verification:** the actual service, page or record state is checked after each consequential step, not just command exit codes.
- [ ] **Safe retries:** after an interruption or timeout, receipts or live state are reconciled before any retry (`0` blind duplicate submissions).
- [ ] **Reconciled summary:** batch work accounts separately for completed, skipped and pending items, with an ID or link to verify the final state.
