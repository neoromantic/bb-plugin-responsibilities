import { Database } from "bun:sqlite";
import { expect, setSystemTime, test } from "bun:test";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DAY, type Board } from "./board";
import type { StatusView } from "./contract";
import { gridAfter, LOOK_TABLES } from "./looks";
import { NEED_TABLES } from "./need-store";
import plugin from "./server";

type Page = object[];
type Rpc = Record<string, (input: never) => unknown>;

const OFF = {
  decisionSource: "",
  managersFile: "",
  nodes: false,
  dataFolder: "",
  notesFolder: "",
  ownerName: "",
  ownerId: "owner",
  collector: false,
  looks: false,
  jevCli: "",
  senderProject: "",
};

function load(
  list: (args: { beforeSeq?: string; types?: string[] }) => Promise<Page>,
  {
    dataDir = "/nonexistent",
    threads = [] as object[],
    settings = {} as Partial<typeof OFF>,
    sdk = {},
  } = {},
) {
  const db = new Database(":memory:");
  const values = { ...OFF, ...settings };
  const migrations: string[] = [];
  const setup: string[] = [];
  const schedules: Record<string, () => Promise<void>> = {};
  let cli!: {
    run(
      argv: string[],
      ctx: object,
    ): Promise<{ exitCode: number; stdout?: string; stderr?: string }>;
  };
  let instructions!: (ctx: { threadId: string; projectId: string }) => string | null;
  const events: Record<string, (payload: { thread: object }) => Promise<void> | void> = {};
  let rpc!: Rpc;
  const services: Record<string, (signal: AbortSignal) => Promise<void>> = {};
  const order: string[] = [];
  const invalidated: string[][] = [];
  const server = { experimental_dataDir: dataDir, loopbackBaseUrl: "http://127.0.0.1:1" };
  const warnings: string[] = [];
  const logged = Promise.withResolvers<void>();
  plugin({
    pluginId: "responsibilities",
    settings: { define: () => ({ get: async () => values, onChange() {} }) },
    storage: {
      database: () => db,
      migrate: (_: unknown, statements: string[]) =>
        statements.forEach((sql) => (migrations.push(sql), db.run(sql))),
    },
    status: { needsConfiguration: (message: string) => setup.push(message) },
    cli: { register: (registration: typeof cli) => (cli = registration) },
    agents: {
      contributeInstructions: (provider: typeof instructions) => (instructions = provider),
    },
    server,
    realtime: { publish() {} },
    rpc: {
      register: (_: unknown, handlers: Rpc) => (order.push("rpc"), (rpc = handlers)),
      experimental_invalidate: (tags: string[]) => invalidated.push(tags),
    },
    events: {
      on: (name: string, handler: (typeof events)[string]) => {
        if (name === "thread.idle") order.push("idle");
        events[name] = handler;
      },
    },
    background: {
      service: (name: string, service: { start: (signal: AbortSignal) => Promise<void> }) =>
        (services[name] = service.start),
      schedule: (name: string, _cron: string, run: () => Promise<void>) => (schedules[name] = run),
    },
    log: { info: () => logged.resolve(), warn: (message: string) => warnings.push(message) },
    sdk: {
      threads: {
        experimental_listDescendants: async () => ({
          threads: [
            { threadId: "t", descendantIds: ["grand", "child", "sibling", "pinChild", "pin"] },
          ],
        }),
        experimental_listAncestors: async () => ({ threads: [{ threadId: "t", ancestorIds: [] }] }),
        list: async ({ archived }: { archived: boolean }) => (archived ? [] : threads),
        events: { list },
        ...sdk,
      },
      projects: {
        list: async ({ includePersonal = false } = {}) =>
          includePersonal ? [{ id: "proj_home", kind: "personal" }] : [],
      },
    },
  } as unknown as BbPluginApi);
  const row = () =>
    db
      .query(
        "SELECT result_at AS resultAt, quiet_attention_at AS quietAttentionAt, seen_at AS seenAt FROM attention",
      )
      .get();
  const idle = async (payload: { thread: object }) => events["thread.idle"]!(payload);
  const start = () => {
    const abort = new AbortController();
    const running = services.nodes!(abort.signal);
    return async () => {
      abort.abort();
      await running;
    };
  };
  return {
    idle,
    events,
    rpc,
    row,
    services,
    order,
    invalidated,
    server,
    warnings,
    logged: logged.promise,
    db,
    migrations,
    setup,
    schedules,
    cli: () => cli,
    instructions: () => instructions,
    start,
  };
}

const thread = (updatedAt: number, parentThreadId: string | null = "root") => ({
  id: "t",
  parentThreadId,
  updatedAt,
  latestAttentionAt: updatedAt,
});
const request = (seq: number, createdAt: number) => ({
  seq,
  type: "client/turn/requested",
  createdAt,
  data: { target: { kind: "follow-up" } },
});
const tool = (seq: number) => ({
  seq,
  type: "item/completed",
  createdAt: seq,
  data: { item: { type: "commandExecution" } },
});
const reply = (seq: number, createdAt: number, text = "Done") => ({
  seq,
  type: "item/completed",
  createdAt,
  data: { item: { type: "agentMessage", text } },
});

test("REPRO: run 1's idle read sees run 2's request first and still records run 1's result", async () => {
  const { idle, row } = load(async () => [
    request(4, 110),
    reply(3, 90, "Run 1 result"),
    request(1, 80),
  ]);
  await idle({ thread: thread(100) });
  expect(row()).toEqual({ resultAt: 90, quietAttentionAt: null, seenAt: null });
});

test("REPRO: reversed completion with a read in between never moves the result back", async () => {
  const reads = [Promise.withResolvers<Page>(), Promise.withResolvers<Page>()];
  let call = 0;
  const { idle, rpc, row } = load(() => reads[call++]!.promise);
  const first = idle({ thread: thread(100) });
  const second = idle({ thread: thread(200) });
  reads[1]!.resolve([reply(6, 190, "Run 2"), request(5, 150)]);
  await second;
  rpc.seen!({ threadId: "t", resultAt: 190 } as never);
  reads[0]!.resolve([reply(3, 90, "Run 1"), request(1, 80)]);
  await first;
  expect(row()).toEqual({ resultAt: 190, quietAttentionAt: null, seenAt: 190 });
});

test("REPRO: a full page without the run's request reads the next page instead of assuming quiet", async () => {
  const pages: Record<string, Page> = {
    "": Array.from({ length: 100 }, (_, n) => tool(300 - n)),
    "201": [tool(200), reply(150, 150), request(100, 100)],
  };
  const asked: (string | undefined)[] = [];
  const { idle, row } = load(
    async ({ beforeSeq }) => (asked.push(beforeSeq), pages[beforeSeq ?? ""]!),
  );
  await idle({ thread: thread(400, null) });
  expect(asked).toEqual([undefined, "201"]);
  expect(row()).toEqual({ resultAt: 150, quietAttentionAt: null, seenAt: null });
});

test("a root run proven quiet stores its attention so BB's dot for it can be hidden", async () => {
  const { idle, row } = load(async () => [tool(3), request(1, 1)]);
  await idle({ thread: thread(400, null) });
  expect(row()).toEqual({ resultAt: null, quietAttentionAt: 400, seenAt: null });
});

const manager = (seq: number, text: string) => ({
  seq,
  type: "system/manager/user_message",
  createdAt: seq,
  data: { text },
});
const filtered = (page: { type: string }[]) => async (args: object) =>
  page.filter((event) => (args as { types: string[] }).types.includes(event.type));

test("REPRO: a run whose only output is a manager message is a result, on a root and on a child", async () => {
  for (const parent of [null, "root"]) {
    const { idle, row } = load(filtered([manager(90, "Report"), tool(2), request(1, 1)]));
    await idle({ thread: thread(100, parent) });
    expect(row()).toEqual({ resultAt: 90, quietAttentionAt: null, seenAt: null });
  }
});

test("an empty manager message is quiet only once the run's request is reached", async () => {
  const complete = load(filtered([manager(90, ""), tool(2), request(1, 1)]));
  await complete.idle({ thread: thread(100, null) });
  expect(complete.row()).toEqual({ resultAt: null, quietAttentionAt: 100, seenAt: null });

  const asked: (string | undefined)[] = [];
  const pages: Record<string, Page> = {
    "": [manager(300, ""), ...Array.from({ length: 99 }, (_, n) => tool(299 - n))],
    "201": [reply(150, 150), request(100, 100)],
  };
  const paged = load(async ({ beforeSeq }) => (asked.push(beforeSeq), pages[beforeSeq ?? ""]!));
  await paged.idle({ thread: thread(400, null) });
  expect(asked).toEqual([undefined, "201"]);
  expect(paged.row()).toEqual({ resultAt: 150, quietAttentionAt: null, seenAt: null });
});

test("a quiet child run stores nothing", async () => {
  const { idle, row } = load(async () => [tool(3), request(1, 1)]);
  await idle({ thread: thread(400) });
  expect(row()).toBeNull();
});

test("REPRO: seen marks a failed thread that has no result row, and only ever grows", async () => {
  const { rpc, row } = load(async () => []);
  rpc.seen!({ threadId: "t", resultAt: 300 } as never);
  expect(row()).toEqual({ resultAt: null, quietAttentionAt: null, seenAt: 300 });
  rpc.seen!({ threadId: "t", resultAt: 200 } as never);
  expect(row()).toEqual({ resultAt: null, quietAttentionAt: null, seenAt: 300 });
});

test("a result after a seen failure is unread again, and seeing it keeps the newer mark", async () => {
  const { idle, rpc, row } = load(async () => [reply(3, 350), request(1, 1)]);
  rpc.seen!({ threadId: "t", resultAt: 300 } as never);
  await idle({ thread: thread(400) });
  expect(row()).toEqual({ resultAt: 350, quietAttentionAt: null, seenAt: 300 });
  rpc.seen!({ threadId: "t", resultAt: 350 } as never);
  expect(row()).toEqual({ resultAt: 350, quietAttentionAt: null, seenAt: 350 });
});

test("REPRO: the takeover imports before the RPC exists, then scans completed turns after the idle handler is live", async () => {
  const root = mkdtempSync(join(tmpdir(), "resp-server-"));
  mkdirSync(join(root, "plugins", "model-effort-badges"), { recursive: true });
  const old = new Database(join(root, "plugins", "model-effort-badges", "data.db"));
  old.run(
    "CREATE TABLE attention (thread_id TEXT PRIMARY KEY, result_at INTEGER, quiet_attention_at INTEGER, seen_at INTEGER)",
  );
  old.run("INSERT INTO attention VALUES ('t', 50, NULL, 60)");
  old.close();
  const turn = (seq: number, type: string, createdAt: number, data: object) => ({
    seq,
    type,
    createdAt,
    scope: { kind: "turn", turnId: "a" },
    data,
  });
  const { rpc, row, services, order, invalidated, logged } = load(
    async () => [
      turn(1, "turn/started", 100, {}),
      turn(2, "item/completed", 120, { item: { type: "agentMessage", text: "Missed" } }),
      turn(3, "turn/completed", 130, { status: "completed" }),
    ],
    { dataDir: root, threads: [{ id: "t" }] },
  );
  expect(order).toEqual(["idle", "rpc"]);
  expect(rpc.list!({} as never)).toEqual([
    { threadId: "t", resultAt: 50, quietAttentionAt: null, seenAt: 60, recentHiddenAt: null },
  ]);
  const abort = new AbortController();
  const scan = services["takeover-scan"]!(abort.signal);
  await logged;
  expect(row()).toEqual({ resultAt: 120, quietAttentionAt: null, seenAt: 60 });
  expect(invalidated).toContainEqual(["attention"]);
  abort.abort();
  await scan;
});

test("without a previous plugin's data there is no takeover scan", () => {
  expect(Object.keys(load(async () => []).services)).toEqual(["nodes", "files-recorder"]);
});

test("REPRO: a thread hidden from Recent comes back when a run starts, ends quietly or fails", async () => {
  for (const event of ["thread.active", "thread.idle", "thread.failed"]) {
    const rows = [
      { id: "t", parentThreadId: null, pinnedAt: null },
      { id: "child", parentThreadId: "t", pinnedAt: null },
      { id: "grand", parentThreadId: "child", pinnedAt: null },
      { id: "sibling", parentThreadId: "t", pinnedAt: null },
      { id: "pin", parentThreadId: "t", pinnedAt: 1 },
      { id: "pinChild", parentThreadId: "pin", pinnedAt: null },
    ];
    const { events, rpc, db, invalidated } = load(async () => [tool(3), request(1, 1)], {
      threads: rows,
    });
    const hidden = () =>
      db
        .query(
          "SELECT thread_id AS id FROM attention WHERE recent_hidden_at IS NOT NULL ORDER BY id",
        )
        .all();
    const before = invalidated.length;
    await rpc.hideRecent!({ threadId: "t" } as never);
    expect(hidden()).toEqual([{ id: "child" }, { id: "grand" }, { id: "sibling" }, { id: "t" }]);
    expect(invalidated.slice(before)).toEqual([["attention"]]);
    await events[event]!({ thread: { ...thread(400, "child"), id: "grand" } });
    expect(hidden()).toEqual([{ id: "child" }, { id: "sibling" }, { id: "t" }]);
  }
});

test("the migration list keeps v0.4.0's statements byte for byte, then the layout, the sender slot, the Files folders and the looks", () => {
  expect(load(async () => []).migrations).toEqual([
    "CREATE TABLE attention (thread_id TEXT PRIMARY KEY, result_at INTEGER, quiet_attention_at INTEGER, seen_at INTEGER)",
    "CREATE TABLE migration (source TEXT PRIMARY KEY, scanned_version REAL)",
    "ALTER TABLE attention ADD COLUMN recent_hidden_at INTEGER",
    "CREATE TABLE layout (key TEXT PRIMARY KEY, x REAL NOT NULL, y REAL NOT NULL)",
    "CREATE TABLE signal_sender (slot INTEGER PRIMARY KEY CHECK (slot = 1), thread TEXT NOT NULL)",
    "CREATE TABLE files (source TEXT PRIMARY KEY, name TEXT NOT NULL, root TEXT, enabled INTEGER NOT NULL, types TEXT NOT NULL, changes TEXT NOT NULL, jev_context TEXT NOT NULL, removed_at INTEGER)",
    ...LOOK_TABLES,
    ...NEED_TABLES,
  ]);
});

test("with Nodes off nothing runs: no tick, no agent rules, «Узлы» says off and bb signals refuses in one line", async () => {
  const plugin = load(async () => []);
  const stop = plugin.start();
  expect(await plugin.rpc.board!({} as never)).toEqual({ state: "off" });
  await plugin.schedules["signals-tick"]!();
  expect(plugin.instructions()({ threadId: "thr_a", projectId: "proj_a" })).toBeNull();
  expect(await plugin.cli().run(["list"], { threadId: "thr_a" })).toEqual({
    exitCode: 1,
    stderr: "Signals need Nodes: turn it on in Responsibilities settings",
  });
  const status = (await plugin.rpc.status!({} as never)) as {
    rows: { id: string; text: string }[];
  };
  expect(Object.fromEntries(status.rows.map((row) => [row.id, row.text]))).toEqual({
    managers: "Off",
    nodes: "Off",
    collector: "Off",
    jev: "Not set",
    sender: "Created on first delivery",
    files: "Off",
  });
  expect(plugin.setup).toEqual([]);
  await stop();
});

test("signals tick logs only process diagnostics and keeps the failure detail in Status", async () => {
  const root = mkdtempSync(join(tmpdir(), "resp-tick-"));
  const notesFolder = join(root, "notes");
  mkdirSync(notesFolder);
  const python = join(root, "python3");
  const script = (body: string) => writeFileSync(python, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  script("echo private-output; echo first >&2; echo detail >&2; exit 23");
  const plugin = load(async () => [], {
    settings: { nodes: true, collector: true, dataFolder: join(root, "data"), notesFolder },
  });
  const collector = async () => {
    const { rows } = (await plugin.rpc.status!({} as never)) as StatusView;
    return rows.find((row) => row.id === "collector")!.text;
  };
  const tick = async () => {
    const before = plugin.warnings.length;
    await plugin.schedules["signals-tick"]!();
    return plugin.warnings.slice(before);
  };
  const failure = (fields = "") => [
    expect.stringMatching(
      new RegExp(`^signals tick: failed durationMs=\\d+ limitMs=240000${fields}$`),
    ),
  ];
  const original = process.env.PATH!;
  process.env.PATH = `${root}:${original}`;
  const stop = plugin.start();
  try {
    expect(await collector()).toBe("Running");
    expect(await tick()).toEqual(failure(" code=23 killed=false"));
    expect(await collector()).toBe("Last run failed: detail");
    script("kill -TERM $$");
    expect(await tick()).toEqual(failure(" signal=SIGTERM killed=false"));
    expect(await collector()).toStartWith("Last run failed: Command failed:");
    script("exit 0");
    expect(await tick()).toEqual([]);
    expect(await collector()).toStartWith("Running · last run");
    rmSync(python);
    expect(await tick()).toEqual(failure(" code=ENOENT"));
    let error: unknown = Object.assign(new Error("private-message\nmore"), {
      code: "EPRIVATE",
      signal: "SIGPRIVATE",
      killed: "private",
    });
    Object.defineProperty(plugin.server, "loopbackBaseUrl", {
      get() {
        throw error;
      },
    });
    expect(await tick()).toEqual(failure());
    expect(await collector()).toBe("Last run failed: private-message");
    error = null;
    expect(await tick()).toEqual(failure());
    expect(await collector()).toBe("Last run failed: Command failed");
  } finally {
    process.env.PATH = original;
    await stop();
    rmSync(root, { recursive: true });
  }
});

test("the signals report belongs to the invoking thread", async () => {
  const root = mkdtempSync(join(tmpdir(), "resp-server-report-"));
  mkdirSync(join(root, "notes"));
  const plugin = load(async () => [], {
    settings: { nodes: true, dataFolder: join(root, "data"), notesFolder: join(root, "notes") },
  });
  const stop = plugin.start();
  try {
    const owner = { threadId: "thr_owner" };
    const other = { threadId: "thr_other" };
    const cli = plugin.cli();
    expect(await cli.run(["add", "invoices", "--scope", "Invoices"], owner)).toMatchObject({
      exitCode: 0,
    });
    const mine = await cli.run(["report"], owner);
    expect(JSON.parse(mine.stdout!)).toMatchObject([{ name: "invoices", waiting: 0, expired: 0 }]);
    expect(JSON.parse((await cli.run(["report"], other)).stdout!)).toEqual([]);
    for (const args of [["--all"], ["--al"], ["--thread", owner.threadId]]) {
      expect(await cli.run(["report", ...args], other)).toEqual({
        exitCode: 1,
        stderr: "The subscriber is the invoking thread",
      });
    }
  } finally {
    await stop();
    rmSync(root, { recursive: true });
  }
});

test("Nodes switched on without a data folder asks for configuration and says what is missing", async () => {
  const plugin = load(async () => [], { settings: { nodes: true, collector: true } });
  const stop = plugin.start();
  expect(await plugin.rpc.board!({} as never)).toEqual({
    state: "setup",
    reason: "Set «Nodes data folder»",
  });
  expect(plugin.setup).toEqual(["Nodes: set the data folder"]);
  const status = (await plugin.rpc.status!({} as never)) as {
    rows: { id: string; text: string }[];
  };
  expect(status.rows.find((row) => row.id === "collector")!.text).toBe("Waiting for Nodes");
  await stop();
});

test("Files folders are refused or saved through the settings section, and Notes follows the notes folder", async () => {
  const root = mkdtempSync(join(tmpdir(), "resp-server-files-"));
  for (const dir of ["notes", "reports", "data/state/signals"])
    mkdirSync(join(root, dir), { recursive: true });
  const events = new Database(join(root, "data/state/signals/events.sqlite"));
  events.run("CREATE TABLE archived_sources (name TEXT PRIMARY KEY, at INTEGER, config TEXT)");
  events.run("INSERT INTO archived_sources VALUES ('files:ledger', 1, '{}')");
  events.close();
  const plugin = load(async () => [], {
    settings: { nodes: true, dataFolder: join(root, "data"), notesFolder: join(root, "notes") },
  });
  const stop = plugin.start();
  expect(
    await plugin.rpc.addFolder!({ name: "vault", root: join(root, "reports") } as never),
  ).toEqual({ ok: false, field: "name", message: "Reserved for Notes" });
  expect(
    await plugin.rpc.addFolder!({ name: "ledger", root: join(root, "reports") } as never),
  ).toEqual({ ok: false, field: "name", message: "This name belonged to a removed source" });
  expect(
    await plugin.rpc.addFolder!({ name: "notes-copy", root: join(root, "notes") } as never),
  ).toEqual({ ok: false, field: "root", message: "Overlaps with «Notes»" });
  expect(
    await plugin.rpc.addFolder!({ name: "reports", root: join(root, "reports") } as never),
  ).toEqual({ ok: true });
  expect(
    await plugin.rpc.updateFolder!({ source: "files:reports", types: "pdf DOCX" } as never),
  ).toEqual({ ok: true });
  expect(
    await plugin.rpc.updateFolder!({ source: "files:reports", changes: [] } as never),
  ).toMatchObject({ ok: false, field: "changes" });
  const view = (await plugin.rpc.files!({} as never)) as {
    notice: string;
    folders: { source: string; types: unknown; state: string }[];
  };
  expect(view.notice).toBe("The collector is off — folders are not watched.");
  expect(view.folders.map(({ source, types, state }) => [source, types, state])).toEqual([
    ["vault", ["md"], "Off"],
    ["files:reports", ["pdf", "docx"], "Waiting"],
  ]);
  await stop();
});

test("REPRO: the first responsibility is filed under BB's personal project, which BB lists only on request", async () => {
  const root = mkdtempSync(join(tmpdir(), "resp-server-root-"));
  mkdirSync(join(root, "notes"));
  const plugin = load(async () => [], {
    settings: { nodes: true, dataFolder: join(root, "data"), notesFolder: join(root, "notes") },
  });
  const stop = plugin.start();
  expect(await plugin.rpc.board!({} as never)).toMatchObject({
    state: "ready",
    board: { nodes: [], reviews: null },
  });
  expect(await plugin.rpc.createRoot!({ title: "Дом" } as never)).toMatchObject({
    state: "ready",
    board: { roots: { responsibilities: "root", values: "whole" } },
  });
  const wiring = JSON.parse(readFileSync(join(root, "data/state/wiring.json"), "utf8"));
  expect([wiring.root.project, wiring.whole.project]).toEqual(["proj_home", "proj_home"]);
  await stop();
});

async function workshop() {
  const root = mkdtempSync(join(tmpdir(), "resp-server-looks-"));
  mkdirSync(join(root, "notes"));
  const sent: { threadId: string; senderThreadId: string; text: string }[] = [];
  const log: object[] = [];
  const bb = { unreachable: false, beforeList: async () => {} };
  const levelsWhenSent: string[] = [];
  const node = {
    id: "thr_root",
    title: "Дом",
    status: "idle",
    queuedWork: "none",
    hasPendingInteraction: false,
    archivedAt: null,
  };
  const sender = { id: "thr_sender", title: "Сигналы", originPluginId: "responsibilities" };
  const plugin = load(
    async ({ types }: { types?: string[] }) =>
      log.filter((event) => types?.includes((event as { type: string }).type)).toReversed(),
    {
      settings: {
        nodes: true,
        looks: true,
        dataFolder: join(root, "data"),
        notesFolder: join(root, "notes"),
      },
      sdk: {
        list: async () => {
          await bb.beforeList();
          if (bb.unreachable) throw new Error("BB is not answering");
          return [node];
        },
        spawn: async () => sender,
        get: async () => ({ ...sender, deletedAt: null, archivedAt: null }),
        getPluginMetadata: async () => ({ purpose: "signal-delivery" }),
        queuedMessages: { list: async () => [] },
        interactions: { list: async () => [] },
        send: async (args: {
          threadId: string;
          senderThreadId: string;
          input: { text: string }[];
        }) => {
          sent.push({ ...args, text: args.input[0]!.text });
          levelsWhenSent.push(
            JSON.parse(readFileSync(join(root, "data/registry.json"), "utf8")).managers[0].level,
          );
          log.push(
            {
              seq: 7,
              type: "client/turn/requested",
              createdAt: Date.now(),
              scope: { kind: "thread" },
              data: { requestId: "creq_1", target: { kind: "new-turn" } },
            },
            {
              seq: 8,
              type: "turn/input/accepted",
              createdAt: Date.now(),
              scope: { kind: "turn", turnId: "turn_1" },
              data: { clientRequestId: "creq_1" },
            },
          );
          return { ok: true, delivery: "sent", messageSequence: 7 };
        },
      },
    },
  );
  const stop = plugin.start();
  const start = Date.UTC(2026, 0, 5);
  setSystemTime(new Date(start));
  expect(await plugin.rpc.board!({} as never)).toMatchObject({ state: "ready" });
  await plugin.rpc.createRoot!({ title: "Дом" } as never);
  const wiring = join(root, "data/state/wiring.json");
  const wires = JSON.parse(readFileSync(wiring, "utf8"));
  writeFileSync(wiring, JSON.stringify({ ...wires, root: { ...wires.root, thread: "thr_root" } }));
  await plugin.rpc.setRhythm!({ key: "root", rhythm: "день" } as never);
  return {
    root,
    plugin,
    sent,
    levelsWhenSent,
    log,
    bb,
    node,
    start,
    due: gridAfter("root", DAY, start),
    tick: () => plugin.schedules["signals-tick"]!(),
    level: (level: string) => plugin.rpc.setLevel!({ key: "root", level } as never),
    async stop() {
      setSystemTime();
      await stop();
    },
  };
}

test("with the collector off Looks wakes a node at its due through the hidden sender, once, and its turn's end becomes a journal line", async () => {
  const { plugin, sent, log, node, start, due, tick, level, stop } = await workshop();
  const board = async () => ((await level("сам")) as { board: Board }).board;
  expect((await board()).nodes.find((each) => each.key === "root")).toMatchObject({
    rhythm: "день",
    threadId: "thr_root",
  });

  await tick();
  expect((await board()).grid).toEqual({ root: { since: start, due } });
  const dueNow = async () => JSON.parse((await plugin.cli().run(["looks", "--json"], {})).stdout!);
  expect(await dueNow()).toMatchObject({
    on: true,
    perDay: 1,
    next: null,
    nodes: [{ key: "root", rhythm: "день", due, why: null, late: false }],
  });
  setSystemTime(new Date(due - 60_000));
  await tick();
  expect(sent).toHaveLength(0);

  setSystemTime(new Date(due + 1000));
  expect(await dueNow()).toMatchObject({ next: "root", holding: null });
  await tick();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ threadId: "thr_root", senderThreadId: "thr_sender" });
  expect(sent[0]!.text).toStartWith("Плановый взгляд по ритму «день». Прошлый: не было.");
  node.status = "active";
  setSystemTime(new Date(due + 61_000));
  await tick();
  expect(sent).toHaveLength(1);
  expect((await board()).looks).toEqual([
    { key: "root", due, sentAt: due + 1000, startedAt: due + 1000, endedAt: null, result: null },
  ]);

  setSystemTime(new Date(due + 180_000));
  log.push({
    seq: 9,
    type: "turn/completed",
    createdAt: Date.now(),
    scope: { kind: "turn", turnId: "turn_1" },
    data: { status: "completed" },
  });
  node.status = "idle";
  await plugin.idle({
    thread: { ...node, updatedAt: Date.now(), parentThreadId: null, latestAttentionAt: null },
  });
  setSystemTime(new Date(due + 240_000));
  await tick();
  const after = await board();
  expect(after.looks[0]).toMatchObject({ endedAt: due + 180_000, result: "same" });
  expect(after.runs).toEqual([]);
  expect(after.grid.root!.due).toBe(due + DAY);
  expect(after.journal[0]).toMatchObject({
    node: "root",
    kind: "look",
    text: "Дом: посмотрел по ритму «день» — за этот ход «Сейчас» не изменилось.",
    undoable: false,
  });
  await tick();
  expect(sent).toHaveLength(1);
  await stop();
});

test("a node put to sleep while the board could not be reread gets no look by the level it had before", async () => {
  const { root, sent, bb, due, tick, level, stop } = await workshop();
  await level("сам");
  await tick();
  bb.unreachable = true;
  expect(await level("спит")).toMatchObject({ state: "failed" });
  const registry = JSON.parse(readFileSync(join(root, "data/registry.json"), "utf8"));
  expect(registry.managers[0]).toMatchObject({ key: "root", level: "спит" });
  setSystemTime(new Date(due + 1000));
  await tick();
  expect(sent).toHaveLength(0);
  bb.unreachable = false;
  await tick();
  expect(sent).toHaveLength(0);

  await level("сам");
  await tick();
  expect(sent).toHaveLength(0);
  setSystemTime(new Date(gridAfter("root", DAY, due + 1000) + 1000));
  await tick();
  expect(sent).toHaveLength(1);
  expect(sent[0]!.text).toContain("Твой уровень «сам»");
  await stop();
});

test("a level set while a look is on its way takes effect after it; an older reading of the cards never replaces a newer board", async () => {
  const { plugin, sent, levelsWhenSent, bb, due, tick, level, stop } = await workshop();
  await level("сам");
  await tick();
  setSystemTime(new Date(due + 1000));
  const reading = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  let lists = 0;
  bb.beforeList = async () => {
    if (++lists !== 2) return;
    reading.resolve();
    await resume.promise;
  };
  const ticking = tick();
  await reading.promise;
  const saving = level("спит");
  resume.resolve();
  await ticking;
  expect(await saving).toMatchObject({ state: "ready" });
  expect(levelsWhenSent).toEqual(["сам"]);
  const shown = (await plugin.rpc.board!({} as never)) as { board: Board };
  expect(shown.board.nodes.find((each) => each.key === "root")!.level).toBe("спит");
  await tick();
  expect(sent).toHaveLength(1);
  await stop();
});

test("contributeInstructions skips children.md for ordinary executors and prunes dispatched.json at startup and on archive", async () => {
  const root = mkdtempSync(join(tmpdir(), "resp-server-exec-"));
  for (const dir of ["notes", "data/state"]) mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(
    join(root, "data/state/thread-context.json"),
    JSON.stringify({ version: 1, threads: { thr_node: "Ты узел." } }),
  );
  writeFileSync(
    join(root, "data/state/dispatched.json"),
    JSON.stringify({
      thr_exec: { by: "thr_node", key: "root", role: "developer", at: "2026-12-15T10:00:00Z" },
      thr_big: {
        by: "thr_node",
        key: "root",
        role: "developer",
        canDelegate: true,
        at: "2026-12-15T10:01:00Z",
      },
      thr_archived: { by: "thr_node", key: "root", at: "2026-12-15T09:00:00Z" },
      thr_missing: { by: "thr_node", key: "root", at: "2026-12-15T08:00:00Z" },
    }),
  );
  const plugin = load(async () => [], {
    threads: [
      { id: "thr_exec", archivedAt: null, deletedAt: null },
      { id: "thr_big", archivedAt: null, deletedAt: null },
      { id: "thr_archived", archivedAt: 123, deletedAt: null },
    ],
    settings: { nodes: true, dataFolder: join(root, "data"), notesFolder: join(root, "notes") },
  });
  const stop = plugin.start();
  try {
    await plugin.rpc.board!({} as never);
    const ledger = () => JSON.parse(readFileSync(join(root, "data/state/dispatched.json"), "utf8"));
    expect(Object.keys(ledger()).sort()).toEqual(["thr_big", "thr_exec"]);

    const getInstr = (threadId: string) =>
      plugin.instructions()({ threadId, projectId: "proj_test" });
    expect(getInstr("thr_node")).toContain("Ты узел.");
    expect(getInstr("thr_node")).toContain("## Child threads you start");
    expect(getInstr("thr_plain")).toContain("## Child threads you start");
    expect(getInstr("thr_exec")).toBeNull();
    expect(getInstr("thr_big")).toContain("## Child threads you start");

    await plugin.events["thread.archived"]!({ thread: { id: "thr_exec" } });
    expect(Object.keys(ledger())).toEqual(["thr_big"]);
    expect(getInstr("thr_exec")).toContain("## Child threads you start");

    await plugin.events["thread.deleted"]!({ thread: { id: "thr_big" } });
    expect(ledger()).toEqual({});
  } finally {
    await stop();
    rmSync(root, { recursive: true });
  }
});

test("roles RPC serves catalog, thread-titled proposals, optimistic concurrency, review settings and rollback", async () => {
  const root = mkdtempSync(join(tmpdir(), "resp-server-roles-"));
  for (const dir of ["notes", "data/state"]) mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(
    join(root, "data/state/role-proposals.json"),
    JSON.stringify([
      {
        id: "prop_1",
        at: Date.now() - 1000,
        runId: "evo_1",
        threadId: "thr_review",
        action: "update",
        role: "operator",
        reason: "Clarify checks",
        evidence: ["thr_ev1", "thr_missing"],
        status: "pending",
        after: {
          description: "Updated op",
          model: "codex/gpt-6.2-sol/high",
          fallback: null,
          other: null,
          worktree: false,
          readonly: false,
          canDelegate: false,
          text: "Check state carefully.",
        },
      },
    ]),
  );
  const plugin = load(async () => [], {
    threads: [{ id: "thr_ev1", title: "Synthetic evidence thread" }],
    settings: { nodes: true, dataFolder: join(root, "data"), notesFolder: join(root, "notes") },
  });
  const stop = plugin.start();
  try {
    const initial = (await plugin.rpc.roles!({} as never)) as {
      roles: { slug: string; origin: string; revision: number }[];
      review: { schedule: string; mode: string; appliedToday: number };
      proposals: { id: string; threads: { id: string; title: string | null }[] }[];
    };
    expect(initial.roles.some((r) => r.slug === "developer" && r.origin === "starter")).toBe(true);
    expect(initial.review).toMatchObject({ schedule: "off", mode: "propose", appliedToday: 0 });
    expect(initial.proposals[0]!.threads).toEqual([
      { id: "thr_ev1", title: "Synthetic evidence thread" },
      { id: "thr_missing", title: null },
    ]);

    const saved = (await plugin.rpc.saveRole!({
      slug: "developer",
      base: 0,
      description: "Edited",
      model: "codex/gpt-6.3-astra/high",
      fallback: null,
      other: null,
      worktree: true,
      readonly: false,
      canDelegate: false,
      text: "Edited body.",
    } as never)) as { ok: boolean; change: string | null; revision: number | null };
    expect(saved).toMatchObject({ ok: true, revision: 1 });
    expect(saved.change).toBeString();

    const conflict = await plugin.rpc.saveRole!({
      slug: "developer",
      base: 0,
      description: "Stale",
      model: null,
      fallback: null,
      other: null,
      worktree: true,
      readonly: false,
      canDelegate: false,
      text: "",
    } as never);
    expect(conflict).toEqual({ ok: false, code: "conflict", field: null });

    const history = (await plugin.rpc.roleHistory!({ slug: "developer" } as never)) as {
      entries: { id: string; later: number }[];
      more: boolean;
    };
    expect(history.entries).toHaveLength(1);
    expect(history.entries[0]!.later).toBe(0);
    expect(await plugin.rpc.roleChange!({ id: history.entries[0]!.id } as never)).toMatchObject({
      after: { description: "Edited", model: "codex/gpt-6.3-astra/high", text: "Edited body." },
    });

    expect(await plugin.rpc.disableRole!({ slug: "developer" } as never)).toMatchObject({
      ok: true,
      revision: 2,
    });
    expect(await plugin.rpc.enableRole!({ slug: "developer" } as never)).toMatchObject({
      ok: true,
      revision: 3,
    });

    expect(
      await plugin.rpc.setRoleReview!({ schedule: "daily", mode: "apply" } as never),
    ).toMatchObject({ ok: true });
    expect(await plugin.rpc.rejectProposal!({ id: "prop_1" } as never)).toMatchObject({ ok: true });
    expect(await plugin.rpc.reopenProposal!({ id: "prop_1" } as never)).toMatchObject({ ok: true });
    expect(await plugin.rpc.applyProposal!({ id: "prop_1", base: 0 } as never)).toMatchObject({
      ok: true,
      revision: 1,
    });

    expect(await plugin.rpc.rollbackRole!({ id: saved.change!, base: 3 } as never)).toMatchObject({
      ok: true,
      revision: 4,
    });
    expect(
      await plugin.rpc.saveRole!({
        slug: "developer",
        base: 4,
        description: "Another edit",
        model: null,
        fallback: null,
        other: null,
        worktree: true,
        readonly: false,
        canDelegate: false,
        text: "",
      } as never),
    ).toMatchObject({ ok: true, revision: 5 });
    expect(await plugin.rpc.resetRole!({ slug: "developer", base: 5 } as never)).toMatchObject({
      ok: true,
      revision: 6,
    });

    const custom = (await plugin.rpc.saveRole!({
      slug: "custom-one",
      base: null,
      description: "Custom role",
      model: null,
      fallback: null,
      other: null,
      worktree: false,
      readonly: false,
      canDelegate: false,
      text: "",
    } as never)) as { ok: boolean; revision: number };
    expect(custom).toMatchObject({ ok: true, revision: 1 });
    expect(await plugin.rpc.removeRole!({ slug: "custom-one", base: 1 } as never)).toMatchObject({
      ok: true,
      revision: null,
    });

    expect(plugin.invalidated.some((tags) => tags.includes("roles"))).toBe(true);
  } finally {
    await stop();
    rmSync(root, { recursive: true });
  }
});
