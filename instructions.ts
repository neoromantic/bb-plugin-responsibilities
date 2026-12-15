import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

const threadContext = z.object({
  version: z.literal(1),
  threads: z.record(z.string(), z.string()),
});

const dispatchedSchema = z.record(
  z.string(),
  z.object({
    by: z.string(),
    key: z.string().nullable(),
    role: z.string().optional(),
    topic: z.literal(true).optional(),
    canDelegate: z.literal(true).optional(),
    at: z.string(),
  }),
);

const evolutionStateSchema = z.object({
  active: z
    .object({
      runId: z.string(),
      threadId: z.string(),
      status: z.enum(["running", "done", "failed"]),
    })
    .nullable()
    .optional(),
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

/** Dispatched executor metadata from `state/dispatched.json`, read again only when the file changes. */
export function dispatchedExecutors(home: string) {
  const file = join(home, "state", "dispatched.json");
  let seen: { stamp: string; entries: z.infer<typeof dispatchedSchema> } | null = null;
  return (threadId: string) => {
    let stamp: string;
    try {
      const stat = statSync(file);
      stamp = `${stat.mtimeMs}:${stat.size}`;
    } catch {
      seen = null;
      return null;
    }
    if (seen?.stamp !== stamp) {
      try {
        seen = {
          stamp,
          entries: dispatchedSchema.parse(JSON.parse(readFileSync(file, "utf8"))),
        };
      } catch {
        seen = null;
        return null;
      }
    }
    return seen.entries[threadId] ?? null;
  };
}

/** Returns thread IDs currently recorded in `state/dispatched.json`. */
export function listDispatchedIds(home: string) {
  const file = join(home, "state", "dispatched.json");
  if (!existsSync(file)) return [];
  try {
    return Object.keys(dispatchedSchema.parse(JSON.parse(readFileSync(file, "utf8"))));
  } catch {
    return [];
  }
}

/** Atomically removes finished or archived thread IDs from `state/dispatched.json`. */
export function removeDispatched(home: string, ids: Iterable<string>) {
  const drop = new Set(ids);
  if (!drop.size) return 0;
  const file = join(home, "state", "dispatched.json");
  if (!existsSync(file)) return 0;
  let current: Record<string, unknown>;
  try {
    current = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return 0;
  }
  let removed = 0;
  const next: Record<string, unknown> = {};
  for (const [threadId, entry] of Object.entries(current)) {
    if (drop.has(threadId)) removed++;
    else next[threadId] = entry;
  }
  if (!removed) return 0;
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n");
  renameSync(tmp, file);
  return removed;
}

/** Reads the currently running role evolution run from `state/roles-evolution.json`, if any. */
export function activeEvolutionRun(home: string) {
  const file = join(home, "state", "roles-evolution.json");
  if (!existsSync(file)) return null;
  try {
    const active = evolutionStateSchema.parse(JSON.parse(readFileSync(file, "utf8"))).active;
    return active && active.status === "running"
      ? { runId: active.runId, threadId: active.threadId }
      : null;
  } catch {
    return null;
  }
}
