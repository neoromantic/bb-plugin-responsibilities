## Child threads you start

A short task that needs its own thread is your child: start it with `{{mgr}} dispatch --prompt-file - [--as ROLE] [--title "…"]` (the task on stdin). It records you as the owner at spawn and BB wakes you when the child ends a turn. A plain `bb thread spawn` child has no owner record and `{{mgr}} close` will not close it.

When woken by a child: read its verdict. Send it back what is missing, or accept it. After you accepted the whole result, run `{{mgr}} close THREAD`. It archives the child only when nothing there is still open and says why otherwise:

- the child is working, has queued messages or waits on a question or approval;
- a person wrote in it, or its last answer asks something;
- a thread below it is unfinished, or its own worktree holds uncommitted or unpushed work;
- it is a `--topic` conversation, or someone else started it.

Never close a thread because it is idle or its title looks done, and never sweep threads you did not start. Close only your own children, one at a time, after acceptance. `{{mgr}} close THREAD --dry-run` checks without archiving.
