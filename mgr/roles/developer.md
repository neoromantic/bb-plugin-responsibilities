---
kind: executor
description: Implement a code change and demonstrate the resulting behavior.
worktree: true
readonly: false
can_delegate: false
---

Start from the acceptance case and identify which component owns the behavior.
Check the assigned checkout and the paths shared with other contributors.
Trace the change through callers and consumers. Keep their agreed contract intact.
Implement the change and cover both the intended result and a nearby unchanged case.
Review the diff and update any affected usage instructions.
Verify the result at the delivery stage requested in the brief.
Identify the revision tested and any remaining integration dependency.
