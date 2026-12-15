import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  activeEvolutionRun,
  dispatchedExecutors,
  listDispatchedIds,
  removeDispatched,
  threadContexts,
} from "./instructions";

function home() {
  const dir = mkdtempSync(join(tmpdir(), "resp-instructions-"));
  mkdirSync(join(dir, "state"));
  return dir;
}
const write = (dir: string, threads: object) =>
  writeFileSync(join(dir, "state", "thread-context.json"), JSON.stringify({ version: 1, threads }));

test("a node's own thread gets its entry; a worker, a user's conversation and any other thread get none", () => {
  const dir = home();
  write(dir, { thr_node: "This thread is the manager of «Parents»." });
  const context = threadContexts(dir);
  expect(context("thr_node")).toBe("This thread is the manager of «Parents».");
  expect(context("thr_worker")).toBeNull();
  expect(context("thr_conversation")).toBeNull();
});

test("an entry written after the spawn is read at the thread's next start, and none exists before the file", () => {
  const dir = home();
  const context = threadContexts(dir);
  expect(context("thr_new")).toBeNull();
  write(dir, { thr_new: "Manager of «Reports»." });
  expect(context("thr_new")).toBe("Manager of «Reports».");
  write(dir, { thr_new: "Manager of «Reports and invoices»." });
  expect(context("thr_new")).toBe("Manager of «Reports and invoices».");
});

test("dispatchedExecutors tracks ordinary vs delegating executors and removeDispatched prunes cleanly", () => {
  const dir = home();
  const exec = dispatchedExecutors(dir);
  expect(exec("thr_exec")).toBeNull();
  expect(listDispatchedIds(dir)).toEqual([]);

  const file = join(dir, "state", "dispatched.json");
  writeFileSync(
    file,
    JSON.stringify({
      thr_exec: { by: "thr_mgr", key: "root", role: "developer", at: "2026-12-15T10:00:00Z" },
      thr_big: {
        by: "thr_mgr",
        key: "root",
        role: "developer",
        canDelegate: true,
        at: "2026-12-15T10:05:00Z",
      },
    }),
  );
  expect(exec("thr_exec")).toMatchObject({ by: "thr_mgr", role: "developer" });
  expect(exec("thr_big")?.canDelegate).toBe(true);
  expect(listDispatchedIds(dir)).toEqual(["thr_exec", "thr_big"]);

  expect(removeDispatched(dir, ["thr_missing"])).toBe(0);
  expect(removeDispatched(dir, ["thr_exec"])).toBe(1);
  expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
    thr_big: {
      by: "thr_mgr",
      key: "root",
      role: "developer",
      canDelegate: true,
      at: "2026-12-15T10:05:00Z",
    },
  });
  expect(exec("thr_exec")).toBeNull();
  expect(exec("thr_big")?.canDelegate).toBe(true);
});

test("activeEvolutionRun returns only a currently running evolution run", () => {
  const dir = home();
  expect(activeEvolutionRun(dir)).toBeNull();
  const file = join(dir, "state", "roles-evolution.json");
  writeFileSync(
    file,
    JSON.stringify({ active: { runId: "evo_1", threadId: "thr_evo", status: "running" } }),
  );
  expect(activeEvolutionRun(dir)).toEqual({ runId: "evo_1", threadId: "thr_evo" });
  writeFileSync(
    file,
    JSON.stringify({
      active: null,
      lastRun: { runId: "evo_1", threadId: "thr_evo", status: "done" },
    }),
  );
  expect(activeEvolutionRun(dir)).toBeNull();
});
