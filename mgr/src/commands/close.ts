import { parseArgs } from "node:util";
import { bb } from "../lib/bb";
import { loadCards } from "../lib/cards";
import { forgetDispatched, keepsOpen } from "../lib/executors";

export const name = "close";
export const summary =
  "THREAD [--dry-run] — archive a child thread you started with mgr dispatch, after you accepted its result; refuses, with the reason, while it works, waits for an answer, holds a person's messages, has unfinished threads below it or unsaved work in its own worktree";

export async function run(argv: string[]) {
  const {
    values,
    positionals: [threadId],
  } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { "dry-run": { type: "boolean" } },
  });
  if (!threadId) throw new Error(`usage: close ${summary}`);
  const { thread, environment } = await bb(["thread", "show", threadId]);
  if (thread.archivedAt) {
    forgetDispatched(threadId);
    return console.log(`${threadId} is archived already`);
  }
  const why = await keepsOpen(thread, environment, process.env.BB_THREAD_ID, loadCards());
  if (why) throw new Error(`«${thread.title ?? threadId}» остаётся открытым: ${why}`);
  if (values["dry-run"])
    return console.log(
      `${threadId} may be closed\nDry run only. The thread is still open. After accepting all the work, run\nmgr close ${threadId}`,
    );
  await bb(["thread", "archive", threadId]);
  forgetDispatched(threadId);
  console.log(`${threadId} archived`);
}
