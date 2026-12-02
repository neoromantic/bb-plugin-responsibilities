import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { threadContexts } from "./instructions";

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
