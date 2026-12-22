import { afterAll } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const MGR = join(import.meta.dir, "../bin/mgr");
const folders: string[] = [];
afterAll(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

const FAKE_BB = `#!/usr/bin/env bun
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const file = process.env.BB_FIXTURE + "/state.json";
const args = process.argv.slice(2);
appendFileSync(process.env.BB_FIXTURE + "/calls.jsonl", JSON.stringify(args) + "\\n");
const state = JSON.parse(readFileSync(file, "utf8"));
const save = () => writeFileSync(file, JSON.stringify(state));
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const fail = (message) => { console.error(message); process.exit(1); };
const reply = (value) => console.log(JSON.stringify(value));
const find = (id) => state.threads.find((thread) => thread.id === id) ?? fail("thread_not_found: " + id);
const [group, action, third, fourth] = args;
if (args.at(-1) !== "--json") fail("expected --json: " + args.join(" "));
if (group === "pool") reply(state.pool ?? { accounts: [], routing: {} });
else if (group === "project" && action === "list")
  reply(state.projects ?? [{ id: "proj_home", kind: "personal", name: "Personal" }]);
else if (group === "signals" && action === "looks") reply(state.looks);
else if (group === "automation" && action === "list")
  reply((state.automations ?? []).filter((automation) => automation.projectId === flag("--project")));
else if (group !== "thread") fail("unexpected: " + args.join(" "));
else if (action === "show") {
  const { environment = null, output, ...thread } = find(third);
  reply({ thread, environment });
} else if (action === "list") {
  const parent = flag("--parent-thread");
  reply(state.threads.filter((thread) => thread.parentThreadId === parent && !thread.archivedAt && (args.includes("--include-hidden") || thread.visibility !== "hidden")));
} else if (action === "archive") {
  find(third).archivedAt = Date.now();
  save();
  reply({ ok: true, threadId: third });
} else if (action === "history") reply(state.history[third] ?? []);
else if (action === "log") {
  const seq = flag("--message");
  const found = (state.messages?.[third] ?? []).find((m) => String(m.messageSeq ?? m.seq) === seq);
  if (!found) fail("message_not_found: " + third + "#" + seq);
  reply({ message: found });
} else if (action === "interactions" && third === "list") reply(state.interactions[fourth] ?? []);
else if (action === "output") reply({ output: find(third).output ?? "" });
else if (action === "spawn") {
  const thread = { id: "thr_spawned" + state.threads.length, title: flag("--title"), status: "starting", parentThreadId: flag("--parent-thread") ?? null, archivedAt: null, projectId: flag("--project"), environmentId: flag("--environment") ?? "env_spawned" };
  state.threads.push(thread);
  save();
  writeFileSync(process.env.BB_FIXTURE + "/prompt-" + thread.id + ".txt", await Bun.stdin.text());
  reply(thread);
} else if (action === "fork") {
  const source = find(third);
  const thread = { id: "thr_forked" + state.threads.length, title: flag("--title"), status: "idle", parentThreadId: null, archivedAt: null, projectId: source.projectId, environmentId: source.environmentId };
  state.threads.push(thread);
  save();
  reply(thread);
} else if (action === "update") {
  find(third).parentThreadId = flag("--parent-thread");
  save();
  reply({ ok: true });
} else if (action === "wait") {
  if (state.neverIdle) fail("Timed out waiting for " + third);
  reply({ ok: true });
} else if (action === "tell") {
  writeFileSync(process.env.BB_FIXTURE + "/prompt-" + third + ".txt", await Bun.stdin.text());
  reply({ ok: true });
} else fail("unexpected: " + args.join(" "));
`;

export type Thread = {
  id: string;
  status: string;
  parentThreadId: string | null;
  title?: string;
  archivedAt?: number | null;
  queuedMessageCount?: number;
  visibility?: string;
  projectId?: string;
  environmentId?: string | null;
  canSpawnChild?: boolean;
  providerId?: string;
  output?: string;
  environment?: { id: string; path: string; isWorktree: boolean; isGitRepo: boolean } | null;
};

export const thread = (id: string, parentThreadId: string | null, extra: Partial<Thread> = {}) =>
  ({
    id,
    title: `title ${id}`,
    status: "idle",
    parentThreadId,
    archivedAt: null,
    queuedMessageCount: 0,
    visibility: "visible",
    projectId: "proj_test",
    environmentId: "env_shared",
    canSpawnChild: true,
    providerId: "codex",
    ...extra,
  }) satisfies Thread;

type State = {
  threads: Thread[];
  history: Record<string, unknown[]>;
  interactions: Record<string, unknown[]>;
  messages?: Record<string, unknown[]>;
  automations?: unknown[];
  pool?: unknown;
  looks?: unknown;
  neverIdle?: boolean;
};

export function world(threads: Thread[] = []) {
  const root = mkdtempSync(join(tmpdir(), "mgr-"));
  folders.push(root);
  const home = join(root, "home"),
    notes = join(root, "notes"),
    fixture = join(root, "fixture");
  for (const folder of [home, notes, fixture]) mkdirSync(folder, { recursive: true });
  writeFileSync(join(fixture, "bb"), FAKE_BB);
  chmodSync(join(fixture, "bb"), 0o755);
  writeFileSync(
    join(fixture, "state.json"),
    JSON.stringify({ threads, history: {}, interactions: {} }),
  );
  const state = () => JSON.parse(readFileSync(join(fixture, "state.json"), "utf8"));
  const put = (path: string, text: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  return {
    root,
    home,
    notes,
    put,
    read: (path: string) => readFileSync(path, "utf8"),
    json: (path: string) => JSON.parse(readFileSync(path, "utf8")),
    state,
    setState: (change: (value: State) => void) => {
      const value: State = state();
      change(value);
      writeFileSync(join(fixture, "state.json"), JSON.stringify(value));
    },
    calls: () =>
      existsSync(join(fixture, "calls.jsonl"))
        ? readFileSync(join(fixture, "calls.jsonl"), "utf8")
            .split("\n")
            .filter(Boolean)
            .map((line) => JSON.parse(line) as string[])
        : [],
    prompt: (id: string) => readFileSync(join(fixture, `prompt-${id}.txt`), "utf8"),
    mgr(
      args: string[],
      options: { thread?: string; stdin?: string; env?: Record<string, string> } = {},
    ) {
      const done = Bun.spawnSync([MGR, ...args], {
        env: {
          PATH: process.env.PATH!,
          HOME: root,
          MGR_HOME: home,
          VAULT_DIR: notes,
          BB_CLI: join(fixture, "bb"),
          BB_FIXTURE: fixture,
          ...(options.thread ? { BB_THREAD_ID: options.thread } : {}),
          ...options.env,
        },
        stdin: options.stdin === undefined ? "ignore" : new Blob([options.stdin]),
      });
      return {
        code: done.exitCode,
        out: done.stdout.toString().trim(),
        err: done.stderr.toString().trim(),
      };
    },
  };
}
export type World = ReturnType<typeof world>;

export function tree(w: World) {
  for (const args of [
    ["init", "--project", "proj_test"],
    ["orient", "add", "--kind", "value", "--title", "Здоровье"],
    [
      "sprout",
      "--key",
      "root",
      "--title",
      "Дом",
      "--what",
      "Квартира и быт",
      "--why",
      "отдельная забота",
    ],
    ["sprout", "keep", "root-dom"],
  ]) {
    const done = w.mgr(args);
    if (done.code !== 0) throw new Error(`mgr ${args.join(" ")}: ${done.err}`);
  }
}
