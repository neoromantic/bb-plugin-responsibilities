## Child threads you start

Give a separate task on stdin to `{{mgr}} dispatch --prompt-file - [--as ROLE] [--model provider/model/effort] [--title "…"]`. You own the child. Override the role model only as needed.

BB delivers the child's final answer each turn. Ask for a short result with evidence or a blocker and a link to details. Only a `--fork` reports by `bb thread tell` instead. A `--topic` reports only blockers and stays open.

Send unfinished work back. Once you accept the whole result, run `{{mgr}} close THREAD` (add `--dry-run` to check). It refuses ongoing work, queued messages, pending questions or approvals, a final question, human input, unfinished descendants, uncommitted or unpushed worktree changes, topics and others' children. Close only your own, one at a time, never by title or idle status.

Only for unsupported starts like delays, use `bb thread spawn --project "$BB_PROJECT_ID" --parent-self --environment "$BB_ENVIRONMENT_ID" --provider PROVIDER --model MODEL --reasoning-level LEVEL --permission-mode full --title "…" --prompt-file -`. Same wake, no owner record. After acceptance use `bb thread archive THREAD`.

For a result or decision the user should review in «Нужен ты», see `bb signals card help`. Post in the responsible thread, update the same key and withdraw obsolete proposals. Keep credentials and approvals in BB’s own forms.
