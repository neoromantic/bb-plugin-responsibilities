## Child threads you start

Give a separate task on stdin to `{{mgr}} dispatch --prompt-file - [--as ROLE] [--model provider/model[/effort]] [--worktree | --no-worktree] [--title "…"]`. You own the child. Omit `--as` when no role fits; override the role model only as needed.

BB delivers the child's final answer each turn. Ask for an outcome-first answer proportionate to the task, with verification evidence or a blocker and links to details. Only a `--fork` reports by `bb thread tell` instead. A `--topic` reports only blockers and stays open.

Send unfinished work back. Once you accept the whole result, run `{{mgr}} close THREAD` (add `--dry-run` to check). It refuses ongoing work, queued messages, pending questions or approvals, a final question, human input, unfinished descendants, uncommitted or unpushed worktree changes, topics and others' children. Close only your own, one at a time, never by title or idle status.

Only for unsupported starts like delays, use `bb thread spawn --project "$BB_PROJECT_ID" --parent-self --environment "$BB_ENVIRONMENT_ID" --provider PROVIDER --model MODEL --reasoning-level LEVEL --permission-mode full --title "…" --prompt-file -`. Same wake, no owner record. After acceptance use `bb thread archive THREAD`.

For «Нужен ты», use `bb signals card help` in the owning thread. Label source links with known authors and handles. For existing agent positions, use the decision example. Cite exact grounds, state binding conditions and effects, and mark only real disagreement. Verify execution before posting an outcome with proof. Update the same key or withdraw it. Keep secrets and approvals in BB forms.
