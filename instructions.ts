import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const threadContext = z.object({
  version: z.literal(1),
  threads: z.record(z.string(), z.string()),
});

/** The node-thread instructions `mgr` keeps in `state/thread-context.json`, read again only when the file changes. */
export function threadContexts(home: string) {
  const file = join(home, "state", "thread-context.json");
  let seen: { stamp: string; threads: Record<string, string> } | null = null;
  return (threadId: string) => {
    let stamp: string;
    try {
      const stat = statSync(file);
      stamp = `${stat.mtimeMs}:${stat.size}`;
    } catch {
      return null;
    }
    if (seen?.stamp !== stamp)
      seen = {
        stamp,
        threads: threadContext.parse(JSON.parse(readFileSync(file, "utf8"))).threads,
      };
    return seen.threads[threadId] ?? null;
  };
}
