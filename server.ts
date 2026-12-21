import { accessSync, constants, mkdirSync, readFileSync, watch, type FSWatcher } from "node:fs";
import { constants as osConstants } from "node:os";
import { basename, dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { experimental_PluginRpcRefusal as Refusal, type BbPluginApi } from "@get-bb/plugin-sdk";
import {
  experimental_execHostFile as execHostFile,
  experimental_hostToolchain as toolchain,
  experimental_spawnHostProcess as spawnHostProcess,
} from "@get-bb/plugin-sdk/process";
import { z } from "zod";
import { runResult } from "./attention";
import { exportSchema, type Board } from "./board";
import {
  attentionRow,
  contract,
  NOTES,
  roleHistoryView,
  roleResult,
  roleSnapshotDiff,
  rolesView,
  type FilesView,
  type NodesView,
  type StatusView,
} from "./contract";
import {
  addFolder,
  FILES_TABLE,
  filesConfig,
  folders,
  parseTypes,
  refuseName,
  refuseRoot,
  removeFolder,
  saveFolder,
} from "./files";
import { RECENT_DEFAULTS } from "./filter";
import {
  activeEvolutionRun,
  dispatchedExecutors,
  listDispatchedIds,
  removeDispatched,
  threadContexts,
} from "./instructions";
import { CARD_USAGE, NEED_TABLES, needsStore } from "./need-store";
import { voiceHandlers } from "./need-voice-host";
import { MIGRATION_TABLE, importAttention, markScanned, scanCompletedTurns } from "./migrate";
import {
  expand,
  kind,
  launcher,
  plan,
  pluginRoot,
  runtimeEnv,
  TOOLS,
  writeAtomic,
  type Plan,
  type Switches,
  type Tools,
} from "./runtime";
import { LOOK_TABLES, looksRuntime } from "./looks";
import { SIGNAL_SENDER_TABLE, savedSignalSender, signalDelivery } from "./signal-delivery";

const SOURCE = "model-effort-badges";

const SELECT =
  "SELECT thread_id AS threadId, result_at AS resultAt, quiet_attention_at AS quietAttentionAt, seen_at AS seenAt, recent_hidden_at AS recentHiddenAt FROM attention";

const threadRefs = z.array(z.object({ threadId: z.string().nullable() }));
const managersFile = z.object({ managers: threadRefs, orientirs: threadRefs.default([]) });

const statusJson = z.object({
  retired: z.array(z.string()),
  files: z.object({
    watcher: z.enum(["built", "not-built"]),
    folders: z.array(
      z.object({
        source: z.string(),
        state: z.enum([
          "off",
          "folder-not-found",
          "contains-data-folder",
          "stopped",
          "watching",
          "waiting",
        ]),
      }),
    ),
  }),
});

const BOARD_REFRESH_MS = 15_000;
const AUTOMATIONS_FRESH_MS = 5 * 60_000;

const obsidian = (notes: string) => {
  for (let dir = notes; ; dir = dirname(dir)) {
    if (kind(join(dir, ".obsidian")) === "folder") return true;
    if (dirname(dir) === dir) return false;
  }
};
const TICK_TIMEOUT_MS = 240_000;
const OWNER_ID = /^[a-z][a-z0-9_-]{0,31}$/;

const absolutePath = (check: (path: string) => string | null) =>
  z.string().superRefine((value, ctx) => {
    if (!value) return;
    if (!value.startsWith("/") && !value.startsWith("~/")) {
      ctx.addIssue({ code: "custom", message: "Enter an absolute path" });
      return;
    }
    const message = check(expand(value));
    if (message) ctx.addIssue({ code: "custom", message });
  });

export default function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    compactTheme: {
      type: "boolean",
      label: "Compact warm theme",
      description:
        "Warm colors, compact thread rows, branch guides and more room for titles. Turn off to restore your BB theme.",
      default: false,
    },
    recentHours: {
      type: "number",
      label: "Recent window (hours)",
      description: "The Recent filter shows threads active within this many hours.",
      default: RECENT_DEFAULTS.hours,
      experimental_schema: z.number().positive(),
    },
    recentMinimum: {
      type: "number",
      label: "Recent minimum threads",
      description:
        "If fewer threads are that recent, Recent adds the latest older ones up to this number.",
      default: RECENT_DEFAULTS.minimum,
      experimental_schema: z.number().int().nonnegative(),
    },
    managersFile: {
      type: "string",
      label: "Managers file",
      description:
        'Absolute path to a JSON file that lists manager threads as { "managers": [{ "threadId": "…" }] }. Their rows get a bold, brighter title and the Managers filter shows them. Empty uses the node threads when Nodes is on, otherwise turns this off.',
      default: "",
    },
    nodes: {
      type: "boolean",
      label: "Nodes («Узлы»)",
      description:
        "A tree of responsibilities and values with a journal, shown on the «Узлы» screen. Agents get the `mgr` command and rules for their child threads.",
      default: false,
    },
    dataFolder: {
      type: "string",
      label: "Nodes data folder",
      description:
        "Folder for node state, the journal and your own rules. Absolute path or ~/…; created if missing.",
      default: "",
      experimental_schema: absolutePath((path) =>
        kind(path) === "file"
          ? "This is a file"
          : kind(path) === null && kind(dirname(path)) !== "folder"
            ? "Parent folder not found"
            : null,
      ),
    },
    notesFolder: {
      type: "string",
      label: "Nodes notes folder",
      description:
        "Folder with your Markdown notes, where node cards are kept. Absolute path or ~/…",
      default: "",
      experimental_schema: absolutePath((path) =>
        kind(path) === "file" ? "This is a file" : kind(path) === null ? "Folder not found" : null,
      ),
    },
    ownerName: {
      type: "string",
      label: "Nodes owner name",
      description: "Your name in the agents' rules and prompts. Empty: a neutral word.",
      default: "",
      experimental_schema: z.string().max(60),
    },
    ownerId: {
      type: "string",
      label: "Nodes owner ID",
      description: "Id recorded as the author of your own actions. Keep it once you have data.",
      default: "owner",
      experimental_schema: z
        .string()
        .regex(OWNER_ID, "Use lowercase letters, digits, - and _")
        .refine((id) => id !== "review" && id !== "data", "This ID is taken by the reviews"),
    },
    voiceModel: {
      type: "string",
      label: "Needs you · Local voice",
      description:
        "Path to a multilingual whisper.cpp model on this Mac (GGML). Needs whisper-cli and the Milena voice. No downloads. The microphone stays off until you start a session in «Нужен ты».",
      default: "",
      experimental_schema: absolutePath((path) =>
        kind(path) === "file" ? null : "Model file not found",
      ),
    },
    decisionSource: {
      type: "string",
      label: "Needs you · Gemini Decision 1",
      description:
        "Off when empty. Use env for the server’s GEMINI_API_KEY or give the absolute path of a .env file containing it. Sends short card facts and possible requests from recent unread replies to Google. Never paste a key.",
      default: "",
      experimental_schema: z.union([
        z.literal("env"),
        absolutePath((path) => (kind(path) === "file" ? null : "File not found")),
      ]),
    },
    collector: {
      type: "boolean",
      label: "Signals collector",
      description:
        "Checks the subscribed sources every minute and delivers matches to the subscribed threads. Needs Nodes.",
      default: false,
    },
    looks: {
      type: "boolean",
      label: "Looks",
      description:
        "Wake each responsibility by the rhythm chosen on its card, one at a time. Needs Nodes; works with the collector off.",
      default: false,
    },
    jevCli: {
      type: "string",
      label: "Signals Jev CLI",
      description:
        "Absolute path to a command that matches new items to subscriptions; signals/README.md describes its input and output. Empty: only --exact subscriptions match, and file changes wait.",
      default: "",
      experimental_schema: absolutePath((path) => {
        if (kind(path) !== "file") return "File not found";
        try {
          accessSync(path, constants.X_OK);
          return null;
        } catch {
          return "Not executable";
        }
      }),
    },
    senderProject: {
      type: "project",
      label: "Signals sender project",
      description:
        "Project for the «Сигналы» thread that delivers signals, used when the thread is created. Empty: your personal project.",
    },
  });

  const db = bb.storage.database();
  bb.storage.migrate(db, [
    "CREATE TABLE attention (thread_id TEXT PRIMARY KEY, result_at INTEGER, quiet_attention_at INTEGER, seen_at INTEGER)",
    MIGRATION_TABLE,
    "ALTER TABLE attention ADD COLUMN recent_hidden_at INTEGER",
    "CREATE TABLE layout (key TEXT PRIMARY KEY, x REAL NOT NULL, y REAL NOT NULL)",
    SIGNAL_SENDER_TABLE,
    FILES_TABLE,
    ...LOOK_TABLES,
    ...NEED_TABLES,
  ]);
  const places = () =>
    Object.fromEntries(
      (
        db.prepare("SELECT key, x, y FROM layout").all() as { key: string; x: number; y: number }[]
      ).map(({ key, x, y }) => [key, { x, y }]),
    );
  const legacy = join(bb.server.experimental_dataDir, "plugins", SOURCE, "data.db");
  const unscanned = importAttention(db, legacy, (message) => bb.log.warn(message));

  const changed = (threadIds: Iterable<string>) => {
    for (const threadId of threadIds)
      bb.realtime.publish("attention", db.prepare(`${SELECT} WHERE thread_id = ?`).get(threadId));
    bb.rpc.experimental_invalidate(["attention"]);
  };

  const pendingHides = new Set<Set<string>>();
  const backInRecent = (threadId: string) => {
    for (const activity of pendingHides) activity.add(threadId);
    return (
      db
        .prepare(
          "UPDATE attention SET recent_hidden_at = NULL WHERE thread_id = ? AND recent_hidden_at IS NOT NULL",
        )
        .run(threadId).changes > 0
    );
  };
  for (const event of ["thread.active", "thread.failed"] as const)
    bb.events.on(event, ({ thread }) => {
      needs.retire(thread.id);
      if (event === "thread.failed") {
        looks.revisit(thread.id);
        const home = ready();
        const activeRun = home ? activeEvolutionRun(home.home) : null;
        if (activeRun && activeRun.threadId === thread.id)
          void mgr(["roles", "finish", "--run", activeRun.runId, "--status", "failed"])
            .then(() => bb.rpc.experimental_invalidate(["roles"]))
            .catch((error: Error) => bb.log.warn(`roles finish: ${error.message}`));
      }
      if (backInRecent(thread.id)) changed([thread.id]);
    });

  bb.events.on("thread.idle", async ({ thread, lastAssistantText }) => {
    if (thread.originPluginId === bb.pluginId && thread.id === savedSignalSender(db)) {
      await bb.sdk.threads.stop({ threadId: thread.id });
      return;
    }
    const home = ready();
    const activeRun = home ? activeEvolutionRun(home.home) : null;
    if (activeRun && activeRun.threadId === thread.id) {
      await mgr(["roles", "finish", "--run", activeRun.runId, "--status", "done"]).catch(
        (error: Error) => bb.log.warn(`roles finish: ${error.message}`),
      );
      bb.rpc.experimental_invalidate(["roles"]);
    }
    await ran(thread.id).catch((error: Error) => bb.log.warn(`looks: ${error.message}`));
    const back = backInRecent(thread.id);
    let at: number | null | undefined;
    let beforeSeq: string | undefined;
    do {
      const page = await bb.sdk.threads.events.list({
        threadId: thread.id,
        types: ["client/turn/requested", "item/completed", "system/manager/user_message"],
        order: "desc",
        limit: "100",
        beforeSeq,
      });
      at = runResult(page, thread.updatedAt);
      if (page.length < 100) at ??= null;
      beforeSeq = page.at(-1)?.seq.toString();
    } while (at === undefined);
    if (at !== null) {
      db.prepare(
        "INSERT INTO attention (thread_id, result_at) VALUES (?, ?) ON CONFLICT DO UPDATE SET result_at = max(coalesce(result_at, 0), excluded.result_at)",
      ).run(thread.id, at);
      if (lastAssistantText) needs.consider(thread, at, lastAssistantText);
    } else if (thread.parentThreadId === null) {
      db.prepare(
        "INSERT INTO attention (thread_id, quiet_attention_at) VALUES (?, ?) ON CONFLICT DO UPDATE SET quiet_attention_at = max(coalesce(quiet_attention_at, 0), excluded.quiet_attention_at)",
      ).run(thread.id, thread.latestAttentionAt);
    } else if (!back) return;
    changed([thread.id]);
  });

  const root = pluginRoot();
  const bbCli = process.env.BB_CLI ?? null;
  let tools: Tools = Object.fromEntries(TOOLS.map((tool) => [tool, null])) as Tools;
  let switches: Switches | undefined;
  let current: Plan = plan(
    {
      nodes: false,
      dataFolder: "",
      notesFolder: "",
      ownerId: "owner",
      ownerName: "",
      collector: false,
      looks: false,
      jevCli: "",
      decisionSource: "",
      managersFile: "",
    },
    tools,
  );
  const loaded = Promise.withResolvers<void>();
  let childRules: string | null = null;
  let contexts: ReturnType<typeof threadContexts> | null = null;
  let executors: ReturnType<typeof dispatchedExecutors> | null = null;
  const ready = () => (current.nodes.on && current.nodes.ready ? current.nodes : null);
  const needs = needsStore(
    bb,
    db,
    () => !!ready(),
    async () => {
      await refreshBoard();
      if (!board || boardError)
        throw new Refusal({ code: "invalid", message: "Не удалось проверить владельцев узлов" });
      return {
        reviews: board.reviews,
        root: board.nodes.find((node) => node.key === board!.roots.values)?.threadId ?? null,
        owners: await listThreads(board.nodes.flatMap((n) => n.threadId ?? [])),
      };
    },
  );
  for (const event of ["thread.archived", "thread.deleted"] as const)
    bb.events.on(event, ({ thread }) => {
      needs.archived(thread.id);
      const home = ready();
      if (home) removeDispatched(home.home, [thread.id]);
    });
  bb.events.on("message.dispatched", ({ entry }) => needs.settled(entry.id, "sent"));
  bb.events.on("message.cancelled", ({ entry }) => needs.settled(entry.id, "cancelled"));
  const collecting = () => current.collector.on && current.collector.ready;

  const findTools = async () => {
    await toolchain.refresh();
    tools = Object.fromEntries(TOOLS.map((tool) => [tool, toolchain.resolve(tool)])) as Tools;
  };

  const env = () => {
    const home = ready();
    if (!home || !switches) throw new Refusal({ code: "invalid", message: "Nodes is not ready" });
    return {
      ...toolchain.environment(),
      BB_SERVER_URL: bb.server.loopbackBaseUrl,
      ...runtimeEnv(home, switches, bbCli),
      ...(switches.jevCli ? { JEV_CLI: expand(switches.jevCli) } : {}),
    };
  };

  const mgr = async (args: string[], input = "") => {
    const run = execHostFile(join(root, "mgr", "bin", "mgr"), args, {
      encoding: "utf8",
      env: env(),
      cwd: ready()!.home,
      timeout: 90_000,
      maxBuffer: 64 * 1024 * 1024,
    });
    run.child.stdin?.end(input);
    try {
      return (await run).stdout;
    } catch (error) {
      const stderr = (error as { stderr?: string }).stderr?.trim().replace(/^mgr: /, "");
      throw new Refusal({ code: "invalid", message: stderr || (error as Error).message });
    }
  };

  const signalsCli = async (args: string[]) => {
    try {
      return (
        await execHostFile(tools.python3!, ["-B", join(root, "signals", "watch.py"), ...args], {
          encoding: "utf8",
          env: env(),
          cwd: ready()!.home,
          timeout: 90_000,
          maxBuffer: 64 * 1024 * 1024,
        })
      ).stdout;
    } catch (error) {
      const stderr = (error as { stderr?: string }).stderr?.trim().split("\n").at(-1);
      throw new Refusal({ code: "invalid", message: stderr || (error as Error).message });
    }
  };

  let signals: { at: number; value: z.infer<typeof statusJson> } | null = null;
  const watchStatus = async () => {
    if (!signals || Date.now() - signals.at > 10_000)
      signals = {
        at: Date.now(),
        value: statusJson.parse(JSON.parse(await signalsCli(["status"]))),
      };
    return signals.value;
  };

  const listThreads = async (ids: string[]) => {
    const found = [];
    for (let i = 0; i < ids.length; i += 200)
      found.push(
        ...(await bb.sdk.threads.list({
          threadIds: ids.slice(i, i + 200),
          includeHidden: true,
          limit: 200,
        })),
      );
    return found;
  };

  let automations = { at: 0, ids: "", states: {} as Board["automations"] };
  const automationStates = async (nodes: Board["nodes"]) => {
    const ids = nodes
      .flatMap((node) => node.rhythmAutomation ?? [])
      .toSorted()
      .join(" ");
    if (!ids) return {};
    if (ids !== automations.ids || Date.now() - automations.at > AUTOMATIONS_FRESH_MS)
      automations = {
        at: Date.now(),
        ids,
        states: await mgr(["rhythm", "automations"]).then(
          (text) =>
            z.record(z.string(), z.enum(["on", "paused", "unavailable"])).parse(JSON.parse(text)),
          () => ({}),
        ),
      };
    return automations.states;
  };

  let board: Board | null = null;
  let boardError: string | null = null;
  let boardText = "";
  const view = () => {
    const result: NodesView = !current.nodes.on
      ? { state: "off" }
      : !current.nodes.ready
        ? { state: "setup", reason: current.nodes.reason }
        : boardError
          ? { state: "failed", reason: boardError }
          : board
            ? { state: "ready", board }
            : { state: "setup", reason: "Reading the nodes…" };
    return result;
  };
  const readBoard = async () => {
    if (!ready() || !switches) {
      board = null;
      boardError = null;
      return;
    }
    const home = ready()!;
    let next: Board;
    try {
      const read = exportSchema.parse(JSON.parse(await mgr(["export", "--json"])));
      const ids = [
        ...new Set([
          ...read.nodes.flatMap((node) => node.threadId ?? []),
          ...read.subscriptions.map((sub) => sub.thread),
          ...read.monitors
            .map((source) => source.owner)
            .filter((owner) => owner.startsWith("thr_")),
        ]),
      ];
      const titles: Record<string, string> = {};
      const asking: string[] = [];
      for (const thread of await listThreads(ids)) {
        titles[thread.id] = thread.title || "Тред без названия";
        if (thread.hasPendingInteraction) asking.push(thread.id);
      }
      next = {
        ...read,
        subscriptionTitles: titles,
        layout: places(),
        owner: { id: switches.ownerId, name: switches.ownerName },
        notes: { root: home.notes, obsidian: obsidian(home.notes) },
        collector: collecting(),
        looksOn: looking(),
        asking,
        automations: await automationStates(read.nodes),
        ...looks.view(read.nodes, Date.now()),
      };
      boardError = null;
    } catch (error) {
      const message = (error as Error).message.split("\n")[0]!;
      if (message !== boardError) bb.log.warn(`board: ${message}`);
      boardError = message;
      bb.rpc.experimental_invalidate(["board", "status"]);
      return;
    }
    const text = JSON.stringify(next);
    if (text === boardText) return;
    board = next;
    boardText = text;
    bb.rpc.experimental_invalidate(["board", "status"]);
  };

  let reading: Promise<void> = Promise.resolve();
  const refreshBoard = () => (reading = reading.then(readBoard, readBoard));

  const act = (args: string[], input = "") =>
    looks.apart(async () => {
      await mgr(args, input);
      await refreshBoard();
      return view();
    });

  const effectiveManagers = () =>
    switches?.managersFile
      ? expand(switches.managersFile)
      : ready()
        ? join(ready()!.home, "registry.json")
        : "";
  const managers = () => {
    const path = effectiveManagers();
    if (!path || (!switches?.managersFile && kind(path) !== "file")) return [];
    const file = managersFile.parse(JSON.parse(readFileSync(path, "utf8")));
    return [...file.managers, ...file.orientirs].flatMap((node) => node.threadId ?? []);
  };

  let watcher: FSWatcher | undefined;
  let watched = "";
  const rewatch = () => {
    const path = effectiveManagers();
    if (path === watched) return;
    watched = path;
    watcher?.close();
    watcher =
      path && kind(dirname(path)) === "folder"
        ? watch(
            dirname(path),
            (_, name) => name === basename(path) && bb.rpc.experimental_invalidate(["managers"]),
          )
        : undefined;
    bb.rpc.experimental_invalidate(["managers"]);
  };

  let lastTick: { at: number; error: string | null } | null = null;
  let ticking = false;
  let recorder: { state: "off" | "building" | "running" | "failed"; error: string | null } = {
    state: "off",
    error: null,
  };
  let generation = 0;
  const wake = new EventTarget();
  const recorderWanted = () => {
    const home = ready();
    return Boolean(
      home &&
      collecting() &&
      process.platform === "darwin" &&
      tools.clang &&
      folders(db, switches!.notesFolder).some(
        (folder) => folder.enabled && kind(folder.root) === "folder",
      ),
    );
  };

  const pruneStaleDispatched = async (homeDir: string) => {
    const ids = listDispatchedIds(homeDir);
    if (!ids.length) return;
    const live = new Set<string>();
    for (let i = 0; i < ids.length; i += 200) {
      const found = await bb.sdk.threads.list({
        threadIds: ids.slice(i, i + 200),
        archived: false,
        includeHidden: true,
        limit: 200,
      });
      for (const thread of found)
        if (thread.archivedAt === null && thread.deletedAt === null) live.add(thread.id);
    }
    const dead = ids.filter((id) => !live.has(id));
    if (dead.length) removeDispatched(homeDir, dead);
  };

  const apply = async (next: Switches) => {
    switches = next;
    current = plan(next, tools);
    const home = ready();
    if (current.setup) bb.status.needsConfiguration(current.setup);
    if (home) {
      if (kind(home.home) === null) mkdirSync(home.home);
      const nodeEnv = {
        ...runtimeEnv(home, next, bbCli),
        ...(next.jevCli ? { JEV_CLI: expand(next.jevCli) } : {}),
      };
      for (const name of ["mgr", "vault-note"])
        writeAtomic(
          join(home.home, "bin", name),
          launcher(join(root, "mgr", "bin", name), nodeEnv, tools),
          0o755,
        );
      writeAtomic(
        join(home.home, "state", "signals", "files.json"),
        filesConfig(db, next.notesFolder),
      );
      contexts = threadContexts(home.home);
      executors = dispatchedExecutors(home.home);
      childRules = readFileSync(join(root, "mgr", "rules", "children.md"), "utf8").replaceAll(
        "{{mgr}}",
        join(home.home, "bin", "mgr"),
      );
    } else {
      childRules = null;
      contexts = null;
      executors = null;
      board = null;
      boardError = null;
      boardText = "";
    }
    signals = null;
    needs.configure(home ? next.decisionSource : "");
    rewatch();
    generation++;
    wake.dispatchEvent(new Event("change"));
    bb.rpc.experimental_invalidate(["board", "status", "files", "roles"]);
    if (home) {
      await pruneStaleDispatched(home.home).catch((error: Error) =>
        bb.log.warn(`dispatched prune: ${error.message}`),
      );
      await refreshBoard();
    }
  };

  const switchesOf = (values: Awaited<ReturnType<typeof settings.get>>) => ({
    decisionSource: values.decisionSource,
    nodes: values.nodes,
    dataFolder: values.dataFolder,
    notesFolder: values.notesFolder,
    ownerId: values.ownerId,
    ownerName: values.ownerName,
    collector: values.collector,
    looks: values.looks,
    jevCli: values.jevCli,
    managersFile: values.managersFile,
  });

  settings.onChange((next) => void apply(switchesOf(next)));

  bb.background.service("nodes", {
    async start(signal) {
      await findTools();
      await apply(switchesOf(await settings.get()));
      loaded.resolve();
      while (!signal.aborted) {
        await sleep(BOARD_REFRESH_MS, undefined, { signal }).catch(() => {});
        if (!signal.aborted) {
          needs.resume();
          await refreshBoard();
        }
      }
      watcher?.close();
      needs.configure("");
    },
  });

  const looking = () => !!switches?.looks && !!ready();
  const looks = looksRuntime({
    db,
    pluginId: bb.pluginId,
    on: looking,
    nodes: () => board?.nodes ?? [],
    refresh: async () => {
      await refreshBoard();
      return boardError === null;
    },
    threads: listThreads,
    events: (args) => bb.sdk.threads.events.list(args),
    queued: (threadId) => bb.sdk.threads.queuedMessages.list({ threadId }),
    asking: async (threadId) =>
      (await bb.sdk.threads.interactions.list({ threadId })).filter(
        (interaction) => interaction.status === "pending",
      ),
    outputAt: (threadId) =>
      (
        db.prepare("SELECT result_at FROM attention WHERE thread_id = ?").get(threadId) as
          { result_at: number | null } | undefined
      )?.result_at ?? null,
    sender: () => savedSignalSender(db),
    send: (threadId, text) => delivery.send(threadId, text),
    journal: async (key, line, due) => {
      await mgr(["journal", "look", key, String(due)], line);
    },
    warn: (message) => bb.log.warn(message),
  });
  bb.events.on("interaction.pending", ({ thread }) => {
    bb.rpc.experimental_invalidate(["needPrompts"]);
    looks.revisit(thread.id);
  });
  const ran = async (threadId: string) => {
    if (!ready() || !board?.nodes.some((node) => node.threadId === threadId)) return;
    const [last] = await bb.sdk.threads.events.list({
      threadId,
      types: ["turn/completed"],
      order: "desc",
      limit: "1",
    });
    if (last?.scope.kind === "turn") looks.ran(threadId, last.scope.turnId, last.createdAt);
  };

  const collect = async () => {
    if (!collecting() || ticking) return;
    ticking = true;
    bb.rpc.experimental_invalidate(["status"]);
    const started = performance.now();
    try {
      await execHostFile(tools.python3!, ["-B", join(root, "signals", "watch.py"), "tick"], {
        encoding: "utf8",
        env: env(),
        cwd: ready()!.home,
        timeout: TICK_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
      });
      lastTick = { at: Date.now(), error: null };
    } catch (error) {
      const durationMs = Math.round(performance.now() - started);
      const { code, signal, killed, stderr, message } = (error ?? {}) as Record<string, unknown>;
      lastTick = {
        at: Date.now(),
        error:
          (typeof stderr === "string" && stderr.trim().split("\n").at(-1)) ||
          (typeof message === "string" && message.split("\n")[0]) ||
          "Command failed",
      };
      const fields = [`durationMs=${durationMs}`, `limitMs=${TICK_TIMEOUT_MS}`];
      if (
        Number.isSafeInteger(code) ||
        (typeof code === "string" &&
          (Object.hasOwn(osConstants.errno, code) || code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER"))
      )
        fields.push(`code=${code}`);
      if (typeof signal === "string" && Object.hasOwn(osConstants.signals, signal))
        fields.push(`signal=${signal}`);
      if (typeof killed === "boolean") fields.push(`killed=${killed}`);
      bb.log.warn(`signals tick: failed ${fields.join(" ")}`);
    } finally {
      ticking = false;
      signals = null;
      bb.rpc.experimental_invalidate(["status", "files"]);
    }
  };

  let lastEvolutionCheck = 0;
  const EVOLUTION_CHECK_MS = 15 * 60_000;

  bb.background.schedule("signals-tick", "* * * * *", async () => {
    await collect();
    const now = Date.now();
    if (ready() && board)
      await looks.pass(now).catch((error: Error) => bb.log.warn(`looks: ${error.message}`));
    if (ready() && now - lastEvolutionCheck >= EVOLUTION_CHECK_MS) {
      lastEvolutionCheck = now;
      await (async () => {
        const { due } = z
          .object({ due: z.boolean() })
          .parse(JSON.parse(await mgr(["roles", "due", "--json"])));
        if (due) {
          await mgr(["roles", "evolve", "--trigger", "scheduled", "--json"]);
          bb.rpc.experimental_invalidate(["roles"]);
        }
      })().catch((error: Error) => bb.log.warn(`roles evolution: ${error.message}`));
    }
  });

  bb.background.service("files-recorder", {
    async start(signal) {
      const changedOrAborted = () =>
        new Promise<void>((resolve) => {
          const done = () => {
            wake.removeEventListener("change", done);
            signal.removeEventListener("abort", done);
            resolve();
          };
          wake.addEventListener("change", done);
          signal.addEventListener("abort", done);
        });
      const status = (next: typeof recorder) => {
        recorder = next;
        bb.rpc.experimental_invalidate(["status", "files"]);
      };
      while (!signal.aborted) {
        if (!recorderWanted()) {
          if (recorder.state !== "off") status({ state: "off", error: null });
          await changedOrAborted();
          continue;
        }
        const mine = generation;
        status({ state: "building", error: null });
        try {
          await execHostFile(tools.python3!, ["-B", join(root, "signals", "files", "build.py")], {
            encoding: "utf8",
            env: env(),
            timeout: 120_000,
          });
        } catch (error) {
          const stderr = (error as { stderr?: string }).stderr?.trim().split("\n").at(-1);
          status({
            state: "failed",
            error: `Could not build the watcher: ${stderr || (error as Error).message.split("\n")[0]!}`,
          });
          await changedOrAborted();
          continue;
        }
        if (mine !== generation || signal.aborted) continue;
        const child = spawnHostProcess(
          tools.python3!,
          ["-B", join(root, "signals", "files", "files.py"), "watch"],
          { env: env(), stdio: ["pipe", "ignore", "pipe"] },
        );
        let stderr = "";
        child.stderr?.on(
          "data",
          (chunk: Buffer) => (stderr = (stderr + chunk.toString()).slice(-2000)),
        );
        const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));
        status({ state: "running", error: null });
        const ended = await Promise.race([
          exited.then(() => "exit" as const),
          changedOrAborted().then(() => "change" as const),
        ]);
        if (ended === "change") {
          child.kill("SIGTERM");
          await exited;
          continue;
        }
        status({
          state: "failed",
          error: `The watcher stopped${stderr.trim() ? `: ${stderr.trim().split("\n").at(-1)}` : ""}`,
        });
        await Promise.race([
          sleep(30_000, undefined, { signal }).catch(() => {}),
          changedOrAborted(),
        ]);
      }
      if (recorder.state !== "off") recorder = { state: "off", error: null };
    },
  });

  const personalProject = async () => {
    const personal = (await bb.sdk.projects.list({ includePersonal: true })).find(
      (project) => project.kind === "personal",
    );
    if (!personal)
      throw new Refusal({ code: "invalid", message: "BB has no personal project yet" });
    return personal.id;
  };

  const delivery = signalDelivery(
    bb,
    db,
    (ticket) => signalsCli(["redeem", ticket]),
    async () => {
      const project = (await settings.get()).senderProject;
      return project
        ? { projectId: project, environment: { type: "project-default" } }
        : {
            projectId: await personalProject(),
            environment: { type: "host", workspace: { type: "personal" } },
          };
    },
    (thread) => looks.join(thread, Date.now()),
  );
  const addUsage =
    "bb signals add NAME --scope TEXT [--source ID …] [--object ID|PREFIX* …] [--include-outgoing] [--tier immediate|digest|pull]";
  const updateUsage =
    "bb signals update NAME [--scope TEXT] [--source ID … | --all-sources] [--object ID|PREFIX* … | --all-objects] [--include-outgoing | --no-include-outgoing] [--tier immediate|digest|pull] [--if-revision N]";
  const filterHelp =
    "--object filters non-file sources only. For files, put Paths: [[folder/file.md]] on a separate line in --scope. Use --all-objects on update to clear saved object filters.";
  const historyUsage = "bb signals history NAME";
  const reportSummary =
    "This thread’s activity and automatic closures over 7 days, plus all unread matches now";
  bb.cli.register({
    name: "signals",
    summary: "Подписки текущего BB-треда",
    commands: [
      {
        name: "card",
        summary: "Post or update a result or a decision for «Нужен ты» in this thread",
        usage: CARD_USAGE,
      },
      { name: "add", summary: "Register an interest", usage: `${addUsage} — ${filterHelp}` },
      {
        name: "update",
        summary: "Update an interest in this thread",
        usage: `${updateUsage} — ${filterHelp}`,
      },
      {
        name: "history",
        summary: "Read the revisions of an interest in this thread",
        usage: historyUsage,
      },
      { name: "read", summary: "Read this thread’s signals", usage: "bb signals read [ID…]" },
      {
        name: "dispatch",
        summary: "Deliver a claimed scheduler wake",
        usage: "bb signals dispatch TICKET",
      },
      {
        name: "looks",
        summary:
          "Who gets the next look by rhythm and what keeps the others, as JSON; sends nothing",
        usage: "bb signals looks",
      },
      {
        name: "noise",
        summary: "Mark delivered signals as not what the interest is for",
        usage: "bb signals noise ID…",
      },
      {
        name: "report",
        summary: reportSummary,
        usage: "bb signals report",
      },
      ...["list", "ack", "remove", "sources"].map((name) => ({
        name,
        summary: name,
        usage: `bb signals ${name}`,
      })),
    ],
    async run(argv, ctx) {
      if (!argv.length || argv.includes("--help") || argv.includes("-h")) {
        return {
          exitCode: 0,
          stdout: [
            CARD_USAGE,
            addUsage,
            updateUsage,
            filterHelp,
            historyUsage,
            `bb signals report — ${reportSummary}`,
            "bb signals list | read [ID…] | ack ID… | noise ID… | remove NAME | sources",
          ].join("\n"),
        };
      }
      await loaded.promise;
      if (!ready())
        return {
          exitCode: 1,
          stderr: "Signals need Nodes: turn it on in Responsibilities settings",
        };
      const off = (stdout: string) =>
        collecting() ? stdout : `${stdout.replace(/\n?$/, "\n")}collector: off\n`;
      if (argv[0] === "card") {
        try {
          return { exitCode: 0, stdout: JSON.stringify(await needs.cli(argv.slice(1), ctx)) };
        } catch (error) {
          return { exitCode: 1, stderr: (error as Error).message };
        }
      }
      if (argv[0] === "dispatch") {
        const result = await delivery.dispatch(argv.slice(1), ctx.threadId);
        return { exitCode: result.ok ? 0 : 1, stdout: JSON.stringify(result) };
      }
      if (argv[0] === "looks") {
        if (!board) return { exitCode: 1, stderr: "The nodes are not read yet" };
        return {
          exitCode: 0,
          stdout: JSON.stringify(await looks.due(Date.now(), board.automations)),
        };
      }
      if (argv[0] === "sources" && argv.length === 1) {
        const status = JSON.parse(await signalsCli(["status"]));
        return { exitCode: 0, stdout: off(JSON.stringify(status.sources)) };
      }
      const [verb, ...args] = argv;
      if (
        !ctx.threadId ||
        !verb ||
        !["add", "update", "history", "remove", "list", "read", "ack", "noise", "report"].includes(
          verb,
        )
      ) {
        return {
          exitCode: 1,
          stderr:
            "Call bb signals from a thread: add, update, history, remove, list, read, ack, noise, report or sources.",
        };
      }
      const ownerOverride = args.some((arg) => {
        const option = arg.split("=", 1)[0]!;
        return (
          option.startsWith("--") &&
          option.length > 2 &&
          ("--thread".startsWith(option) || (verb === "report" && "--all".startsWith(option)))
        );
      });
      if (ownerOverride) return { exitCode: 1, stderr: "The subscriber is the invoking thread" };
      try {
        const stdout = await signalsCli([verb, "--thread", ctx.threadId, ...args]);
        return { exitCode: 0, stdout: verb === "add" || verb === "list" ? off(stdout) : stdout };
      } catch (error) {
        return { exitCode: 1, stderr: (error as Error).message };
      }
    },
  });

  bb.agents.contributeInstructions(({ threadId }) => {
    if (!childRules || !contexts) return null;
    const card = contexts(threadId);
    if (card) return `${card}\n\n${childRules}`;
    const exec = executors?.(threadId);
    if (exec && !exec.canDelegate) return null;
    return childRules;
  });

  const ago = (at: number) => {
    const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
    return seconds < 90 ? `${seconds} s ago` : `${Math.round(seconds / 60)} min ago`;
  };

  const folderState = async () => {
    await loaded.promise;
    const home = ready();
    const list = switches ? folders(db, switches.notesFolder) : [];
    const live = home && collecting() ? await watchStatus().catch(() => null) : null;
    const notice = !home
      ? "Nodes is off — folders are not watched."
      : !collecting()
        ? "The collector is off — folders are not watched."
        : process.platform !== "darwin"
          ? "Files need macOS."
          : !tools.clang
            ? "clang not found — install the Xcode Command Line Tools."
            : null;
    return {
      notice,
      folders: list.map((folder) => {
        const found = live?.files.folders.find((item) => item.source === folder.source);
        const [state, tone] = !folder.enabled
          ? ["Off", "muted"]
          : kind(folder.root) !== "folder"
            ? ["Folder not found", "warning"]
            : found?.state === "stopped"
              ? ["Stopped: change history was lost", "destructive"]
              : found?.state === "contains-data-folder"
                ? ["Contains the Nodes data folder", "warning"]
                : recorder.state === "running" && found?.state === "watching"
                  ? ["Watching", "normal"]
                  : ["Waiting", "muted"];
        return { ...folder, builtIn: folder.source === NOTES, state, tone };
      }),
    } as FilesView;
  };

  const status = async () => {
    await loaded.promise;
    const home = ready();
    const managersPath = effectiveManagers();
    const managersRow = (() => {
      if (!managersPath) return { text: "Off", tone: "muted" as const };
      if (kind(managersPath) !== "file")
        return switches?.managersFile
          ? { text: "File not found", tone: "warning" as const }
          : { text: "0 threads", tone: "muted" as const };
      try {
        const count = managers().length;
        return { text: `${count} ${count === 1 ? "thread" : "threads"}`, tone: "normal" as const };
      } catch {
        return { text: "Not a managers file", tone: "warning" as const };
      }
    })();
    const nodesRow = !current.nodes.on
      ? { text: "Off", tone: "muted" as const }
      : !current.nodes.ready
        ? { text: current.nodes.reason, tone: "warning" as const }
        : boardError
          ? { text: `Not responding: ${boardError}`, tone: "destructive" as const }
          : board && board.nodes.length
            ? {
                text: `Ready · ${board.nodes.length} ${board.nodes.length === 1 ? "node" : "nodes"}`,
                tone: "normal" as const,
              }
            : { text: "Ready · no nodes yet", tone: "normal" as const };
    const collectorRow = !current.collector.on
      ? { text: ticking ? "Stopping after the current run" : "Off", tone: "muted" as const }
      : !current.collector.ready
        ? { text: current.collector.reason, tone: "warning" as const }
        : lastTick?.error
          ? { text: `Last run failed: ${lastTick.error}`, tone: "destructive" as const }
          : {
              text: lastTick ? `Running · last run ${ago(lastTick.at)}` : "Running",
              tone: "normal" as const,
            };
    const jevRow = (() => {
      const path = switches?.jevCli ? expand(switches.jevCli) : "";
      if (!path)
        return collecting()
          ? { text: "Not set · only --exact subscriptions match", tone: "warning" as const }
          : { text: "Not set", tone: "muted" as const };
      if (kind(path) !== "file") return { text: "File not found", tone: "warning" as const };
      try {
        accessSync(path, constants.X_OK);
        return { text: "Ready", tone: "normal" as const };
      } catch {
        return { text: "Not executable", tone: "warning" as const };
      }
    })();
    const sender = savedSignalSender(db) ?? null;
    const watching = switches
      ? folders(db, switches.notesFolder).filter((folder) => folder.enabled)
      : [];
    const filesRow = !collecting()
      ? { text: home ? "Waiting for the collector" : "Off", tone: "muted" as const }
      : !watching.length
        ? { text: "Off", tone: "muted" as const }
        : process.platform !== "darwin"
          ? { text: "Needs macOS", tone: "warning" as const }
          : !tools.clang
            ? { text: "clang not found", tone: "warning" as const }
            : recorder.state === "failed"
              ? {
                  text: recorder.error!,
                  tone: "destructive" as const,
                }
              : (() => {
                  const attention = watching.filter(
                    (folder) => kind(folder.root) !== "folder",
                  ).length;
                  return attention
                    ? {
                        text: `${attention} ${attention === 1 ? "folder needs" : "folders need"} attention`,
                        tone: "warning" as const,
                      }
                    : {
                        text: `Watching ${watching.length} ${watching.length === 1 ? "folder" : "folders"}`,
                        tone: "normal" as const,
                      };
                })();
    const row = (
      id: StatusView["rows"][number]["id"],
      label: string,
      value: { text: string; tone: StatusView["rows"][number]["tone"] },
      thread: string | null = null,
    ) => ({
      id,
      label,
      ...value,
      thread,
    });
    return {
      rows: [
        row("managers", "Managers", managersRow),
        row("nodes", "Nodes", nodesRow),
        row("collector", "Signals collector", collectorRow),
        row("jev", "Jev", jevRow),
        row(
          "sender",
          "Sender thread",
          sender
            ? { text: "«Сигналы»", tone: "normal" }
            : { text: "Created on first delivery", tone: "muted" },
          sender,
        ),
        row("files", "Files", filesRow),
      ],
      tools: TOOLS.map((name) => ({ name, found: Boolean(tools[name]) })),
    };
  };

  const filesChanged = async () => {
    const home = ready();
    if (home && switches)
      writeAtomic(
        join(home.home, "state", "signals", "files.json"),
        filesConfig(db, switches.notesFolder),
      );
    generation++;
    wake.dispatchEvent(new Event("change"));
    bb.rpc.experimental_invalidate(["files", "status"]);
  };

  const otherFolders = (source: string | null) =>
    switches ? folders(db, switches.notesFolder).filter((folder) => folder.source !== source) : [];

  const rolesAction = async (args: string[], input = "") => {
    await loaded.promise;
    const result = roleResult.parse(JSON.parse(await mgr(["roles", ...args], input)));
    bb.rpc.experimental_invalidate(["roles"]);
    return result;
  };

  bb.rpc.register(contract, {
    ...needs.handlers,
    ...voiceHandlers(async () => (ready() ? (await settings.get()).voiceModel : "")),
    list: () => db.prepare(SELECT).all() as z.infer<typeof attentionRow>[],
    seen: ({ threadId, resultAt }) => {
      db.prepare(
        "INSERT INTO attention (thread_id, seen_at) VALUES (?, ?) ON CONFLICT DO UPDATE SET seen_at = max(coalesce(seen_at, 0), excluded.seen_at)",
      ).run(threadId, resultAt);
      changed([threadId]);
      return null;
    },
    hideRecent: async ({ threadId }) => {
      const activity = new Set<string>();
      pendingHides.add(activity);
      try {
        const [below, above] = await Promise.all([
          bb.sdk.threads.experimental_listDescendants({
            threadIds: [threadId],
            includeHidden: true,
            includeArchived: true,
          }),
          bb.sdk.threads.experimental_listAncestors({ threadIds: [threadId] }),
        ]);
        const branch = below.threads[0];
        if (!branch) return null;
        const ids = [threadId, ...branch.descendantIds, ...(above.threads[0]?.ancestorIds ?? [])];
        const pages = [];
        for (let i = 0; i < ids.length; i += 200) {
          const threadIds = ids.slice(i, i + 200);
          pages.push(
            ...(await Promise.all(
              [false, true].map((archived) =>
                bb.sdk.threads.list({ threadIds, archived, includeHidden: true, limit: 200 }),
              ),
            )),
          );
        }
        const byId = new Map(pages.flat().map((thread) => [thread.id, thread]));
        const pinned = new Set(
          [...byId.values()]
            .filter((thread) => thread.pinnedAt !== null)
            .map((thread) => thread.id),
        );
        const protect = (id: string) => {
          for (let at = byId.get(id); at; at = byId.get(at.parentThreadId ?? "")) {
            if (pinned.has(at.id)) return true;
          }
          return false;
        };
        if (
          !byId.has(threadId) ||
          (above.threads[0]?.ancestorIds ?? []).some((id) => pinned.has(id))
        )
          return null;
        const write = db.prepare(
          "INSERT INTO attention (thread_id, recent_hidden_at) VALUES (?, ?) ON CONFLICT DO UPDATE SET recent_hidden_at = excluded.recent_hidden_at WHERE recent_hidden_at IS NULL",
        );
        const read = db.prepare(`${SELECT} WHERE thread_id = ?`);
        const at = Date.now();
        const rows = db.transaction(() =>
          [threadId, ...branch.descendantIds].flatMap((id) =>
            byId.has(id) && !activity.has(id) && !protect(id) && write.run(id, at).changes
              ? [read.get(id)]
              : [],
          ),
        )();
        if (rows.length) {
          bb.realtime.publish("attentionBatch", rows);
          bb.rpc.experimental_invalidate(["attention"]);
        }
        return null;
      } finally {
        pendingHides.delete(activity);
      }
    },
    managers,
    board: async () => {
      await loaded.promise;
      if (ready() && !board && !boardError) await refreshBoard();
      return view();
    },
    subscriptionHistory: async ({ thread, name }) => {
      const raw = await signalsCli(["history", "--thread", thread, "--", name]);
      const rows = z
        .array(
          z.object({
            revision: z.number(),
            at: z.number(),
            scope: z.string(),
            sources: z.string(),
            tier: z.enum(["immediate", "digest", "pull"]),
            exact: z.union([z.literal(0), z.literal(1)]),
          }),
        )
        .parse(JSON.parse(raw));
      return rows.map((row) => ({
        ...row,
        sources: JSON.parse(row.sources),
        exact: Boolean(row.exact),
      }));
    },
    createRoot: async ({ title }) =>
      act(["init", "--project", await personalProject(), "--title", title]),
    setLevel: ({ key, level }) => act(["card", "set", key, "level", level]),
    setRhythm: ({ key, rhythm }) => act(["card", "set", key, "rhythm", String(rhythm ?? "")]),
    keepSprout: ({ key }) => act(["sprout", "keep", key]),
    removeSprout: ({ key }) => act(["sprout", "rm", key]),
    undo: ({ id, words }) => act(["journal", "undo", id, ...(words ? ["--", words] : [])]),
    thread: async ({ key }) => {
      const threadId = (await mgr(["thread", key])).trim();
      await refreshBoard();
      return { threadId };
    },
    assess: ({ key, s }) =>
      act(["value", "assess", key, `--state=${s}`, "--by", switches!.ownerId]),
    setStrength: ({ id, strength }) => act(["influence", "set", id, `--strength=${strength}`]),
    keepTitle: ({ key }) => act(["value", "keep-title", key]),
    reopenDispute: ({ id }) => act(["dispute", "reopen", id]),
    focus: ({ key, on }) =>
      act(on ? ["focus", "add", key, "--till", "week"] : ["focus", "drop", key]),
    review: ({ focus, states }) =>
      act([
        "review",
        "answer",
        "day",
        ...(focus.length ? ["--focus", focus.join(",")] : []),
        ...(states.length ? ["--state", states.map(([key, s]) => `${key}=${s}`).join(",")] : []),
      ]),
    reviewUndo: () => act(["review", "undo", "day"]),
    place: ({ key, x, y }) => {
      db.prepare(
        "INSERT INTO layout (key, x, y) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET x = excluded.x, y = excluded.y",
      ).run(key, Math.round(x), Math.round(y));
      if (board) {
        board = { ...board, layout: places() };
        boardText = JSON.stringify(board);
        bb.rpc.experimental_invalidate(["board"]);
      }
      return view();
    },
    guide: async (scope) => {
      const rootKey = board?.nodes.find(
        (node) => node.kind === "value" && node.parentKey === null,
      )?.key;
      const args =
        "review" in scope
          ? ["--review", scope.review]
          : [...(scope.key === rootKey ? [] : [scope.key]), ...(scope.split ? ["--split"] : [])];
      const started = z
        .object({ threadId: z.string() })
        .parse(JSON.parse(await mgr(["guide", ...args, "--json"])));
      return { threadId: started.threadId };
    },
    status,
    checkTools: async () => {
      await loaded.promise;
      await findTools();
      if (switches) await apply(switches);
      return status();
    },
    files: folderState,
    addFolder: async ({ name, root: folder }) => {
      await loaded.promise;
      const archived = ready() ? (await watchStatus()).retired : [];
      const refused =
        refuseName(name, db, archived) ??
        refuseRoot(folder, otherFolders(null), ready()?.home ?? null);
      if (refused) return { ok: false as const, ...refused };
      addFolder(db, name, folder);
      await filesChanged();
      return { ok: true as const };
    },
    updateFolder: async ({ source, enabled, root: folder, types, changes, jevContext }) => {
      await loaded.promise;
      const found = otherFolders(null).find((item) => item.source === source);
      if (!found) throw new Refusal({ code: "invalid", message: "No such folder" });
      if (folder !== undefined && source !== NOTES) {
        const refused = refuseRoot(folder, otherFolders(source), ready()?.home ?? null);
        if (refused) return { ok: false as const, ...refused };
      }
      const parsed = types !== undefined && source !== NOTES ? parseTypes(types) : undefined;
      if (parsed === null)
        return {
          ok: false as const,
          field: "types" as const,
          message: "Use extensions such as pdf docx",
        };
      if (changes && !changes.length)
        return {
          ok: false as const,
          field: "changes" as const,
          message: "Choose at least one change",
        };
      saveFolder(db, {
        ...found,
        enabled: enabled ?? found.enabled,
        root: folder !== undefined && source !== NOTES ? expand(folder) : found.root,
        types: parsed ?? found.types,
        changes: changes ?? found.changes,
        jevContext: jevContext ?? found.jevContext,
      });
      await filesChanged();
      return { ok: true as const };
    },
    removeFolder: async ({ source }) => {
      await loaded.promise;
      if (source === NOTES || !otherFolders(null).some((folder) => folder.source === source))
        throw new Refusal({ code: "invalid", message: "No such folder" });
      if (!ready() || !tools.python3)
        return {
          ok: false as const,
          field: "root" as const,
          message: "Turn on Nodes to remove a folder",
        };
      await signalsCli(["files-remove", source]);
      removeFolder(db, source);
      await filesChanged();
      return { ok: true as const };
    },
    roles: async () => {
      await loaded.promise;
      const currentRoles = rolesView.parse(JSON.parse(await mgr(["roles", "list", "--json"])));
      const ids = [
        ...new Set(
          currentRoles.proposals.flatMap((proposal) => proposal.threads.map((item) => item.id)),
        ),
      ];
      if (!ids.length) return currentRoles;
      const titles = new Map<string, string | null>();
      for (const thread of await listThreads(ids).catch(() => [])) {
        titles.set(thread.id, thread.title || thread.titleFallback || null);
      }
      return {
        ...currentRoles,
        proposals: currentRoles.proposals.map((proposal) => ({
          ...proposal,
          threads: proposal.threads.map((item) => ({
            id: item.id,
            title: titles.get(item.id) ?? item.title,
          })),
        })),
      };
    },
    roleHistory: async ({ slug, before }) => {
      await loaded.promise;
      const args = [
        "roles",
        "history",
        ...(slug ? ["--slug", slug] : []),
        ...(before !== undefined ? ["--before", String(before)] : []),
        "--json",
      ];
      return roleHistoryView.parse(JSON.parse(await mgr(args)));
    },
    roleChange: async ({ id }) => {
      await loaded.promise;
      return roleSnapshotDiff.parse(JSON.parse(await mgr(["roles", "change", id, "--json"])));
    },
    saveRole: (input) => rolesAction(["save", "--json"], JSON.stringify(input)),
    resetRole: ({ slug, base }) => rolesAction(["reset", slug, "--base", String(base), "--json"]),
    disableRole: ({ slug }) => rolesAction(["disable", slug, "--json"]),
    enableRole: ({ slug }) => rolesAction(["enable", slug, "--json"]),
    removeRole: ({ slug, base }) => rolesAction(["remove", slug, "--base", String(base), "--json"]),
    setRoleReview: ({ schedule, mode }) =>
      rolesAction([
        "config",
        ...(schedule ? ["--schedule", schedule] : []),
        ...(mode ? ["--mode", mode] : []),
        "--json",
      ]),
    startRoleReview: async ({ focus }) => {
      await loaded.promise;
      const started = z
        .object({ threadId: z.string(), already: z.boolean() })
        .parse(
          JSON.parse(
            await mgr([
              "roles",
              "evolve",
              "--trigger",
              "manual",
              ...(focus ? ["--focus", focus] : []),
              "--json",
            ]),
          ),
        );
      bb.rpc.experimental_invalidate(["roles"]);
      return started;
    },
    applyProposal: ({ id, base }) => rolesAction(["apply", id, "--base", String(base), "--json"]),
    rejectProposal: ({ id }) => rolesAction(["reject", id, "--json"]),
    reopenProposal: ({ id }) => rolesAction(["reopen", id, "--json"]),
    rollbackRole: ({ id, base }) => rolesAction(["rollback", id, "--base", String(base), "--json"]),
  });

  if (unscanned !== null) {
    bb.background.service("takeover-scan", {
      async start(signal) {
        await scanCompletedTurns(
          bb.sdk,
          (results) => {
            const write = db.prepare(
              "INSERT INTO attention (thread_id, result_at) VALUES (?, ?) ON CONFLICT DO UPDATE SET result_at = max(coalesce(result_at, 0), excluded.result_at)",
            );
            db.transaction(() =>
              results.forEach((resultAt, threadId) => write.run(threadId, resultAt)),
            )();
            changed(results.keys());
          },
          signal,
        );
        markScanned(db, legacy, unscanned);
        bb.log.info(`takeover from ${SOURCE}: scan of completed turns done`);
        await new Promise((resolve) => signal.addEventListener("abort", resolve));
      },
    });
  }
}
