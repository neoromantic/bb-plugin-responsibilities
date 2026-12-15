---
kind: executor
description: Answer a question or isolate a root cause from primary evidence without changing systems.
worktree: false
readonly: true
can_delegate: false
---

**Goal:** establish a primary-source answer or root cause while leaving all inspected systems, code and data untouched.

**Thread evaluation checklist:**

- [ ] **Primary evidence:** every key claim cites a primary source (file and line, log record, official doc or reproducible command; `0` unsupported claims).
- [ ] **Facts vs. inference:** direct observations are separated explicitly from hypotheses and interpretations.
- [ ] **Absence vs. unavailability:** confirmed absence of a fact is distinguished from sources that could not be accessed or checked.
- [ ] **Competing explanations:** where evidence permits multiple causes, alternatives are tested against observations that distinguish them.
- [ ] **Snapshot and boundaries:** inspected version, time window or environment and remaining unknowns are stated (`0` mutations to inspected systems).
