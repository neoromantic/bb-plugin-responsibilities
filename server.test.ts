import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import plugin from "./server";

type Page = object[];
type Rpc = Record<string, (input: never) => unknown>;

const OFF = {
  managersFile: "",
  nodes: false,
  dataFolder: "",
  notesFolder: "",
  ownerName: "",
  ownerId: "owner",
  collector: false,
  jevCli: "",
  senderProject: "",
};

function load(
  list: (args: { beforeSeq?: string }) => Promise<Page>,
  { dataDir = "/nonexistent", threads = [] as object[], settings = {} as Partial<typeof OFF> } = {},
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
  const logged = Promise.withResolvers<void>();
  plugin({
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
    server: { experimental_dataDir: dataDir, loopbackBaseUrl: "http://127.0.0.1:1" },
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
    log: { info: () => logged.resolve(), warn() {} },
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

test("the migration list keeps v0.4.0's statements byte for byte, then the layout, the sender slot and the Files folders", () => {
  expect(load(async () => []).migrations).toEqual([
    "CREATE TABLE attention (thread_id TEXT PRIMARY KEY, result_at INTEGER, quiet_attention_at INTEGER, seen_at INTEGER)",
    "CREATE TABLE migration (source TEXT PRIMARY KEY, scanned_version REAL)",
    "ALTER TABLE attention ADD COLUMN recent_hidden_at INTEGER",
    "CREATE TABLE layout (key TEXT PRIMARY KEY, x REAL NOT NULL, y REAL NOT NULL)",
    "CREATE TABLE signal_sender (slot INTEGER PRIMARY KEY CHECK (slot = 1), thread TEXT NOT NULL)",
    "CREATE TABLE files (source TEXT PRIMARY KEY, name TEXT NOT NULL, root TEXT, enabled INTEGER NOT NULL, types TEXT NOT NULL, changes TEXT NOT NULL, jev_context TEXT NOT NULL, removed_at INTEGER)",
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
