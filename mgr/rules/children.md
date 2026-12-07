## Child threads you start

A short task that needs its own thread is your child: start it with `{{mgr}} dispatch --prompt-file - [--as ROLE] [--model provider/model/effort] [--title "…"]` (the task on stdin; `--model` when the role's model is not the one the task needs). It records you as the owner at spawn and BB wakes you when the child ends a turn. A `--fork` child is the exception: BB never wakes the parent for a fork, so it sends you its verdict itself with `bb thread tell`.

Use `bb thread spawn` directly only for what dispatch cannot do, such as a delayed start: `bb thread spawn --project "$BB_PROJECT_ID" --parent-self --environment "$BB_ENVIRONMENT_ID" --provider PROVIDER --model MODEL --reasoning-level LEVEL --permission-mode full --title "…" --prompt-file -`. BB wakes you the same way. Such a child has no owner record and `{{mgr}} close` refuses it: after you accepted its result, archive it yourself with `bb thread archive THREAD`.

When woken by a child: read its verdict. Send it back what is missing, or accept it. After you accepted the whole result, run `{{mgr}} close THREAD`. It archives the child only when nothing there is still open and says why otherwise:

- the child is working, has queued messages or waits on a question or approval;
- a person wrote in it, or its last answer asks something;
- a thread below it is unfinished, or its own worktree holds uncommitted or unpushed work;
- it is a `--topic` conversation, or someone else started it.

Never close a thread because it is idle or its title looks done, and never sweep threads you did not start. Close only your own children, one at a time, after acceptance. `{{mgr}} close THREAD --dry-run` checks without archiving.
