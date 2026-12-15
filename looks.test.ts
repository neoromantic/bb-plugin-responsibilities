import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { DAY } from "./board";
import {
  dueOf,
  gridAfter,
  HOLD_MS,
  LOOK_TABLES,
  type LookDeps,
  type LookNode,
  looksRuntime,
  lookText,
  QUIET_MS,
} from "./looks";
import { Undelivered } from "./signal-delivery";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const SENDER = "thr_sender";
const PLUGIN = "responsibilities";
const START = Date.UTC(2026, 0, 5);

const node = (key: string, over: Partial<LookNode> = {}) => {
  const made: LookNode = {
    key,
    kind: "responsibility",
    title: `Узел ${key}`,
    level: "сам",
    threadId: `thr_${key}`,
    sprout: null,
    now: "",
    sections: {},
    rhythm: "день",
    rhythmAutomation: null,
    ...over,
  };
  return made;
};

type Thread = {
  id: string;
  status: "idle" | "active" | "error";
  queuedWork: "none" | "waiting";
  hasPendingInteraction: boolean;
  archivedAt: number | null;
  latestAttentionAt: number;
};

function world(nodes: LookNode[], { on = true } = {}) {
  const db = new Database(":memory:");
  for (const sql of LOOK_TABLES) db.run(sql);
  const state = {
    now: START,
    on,
    refuse: false,
    reject: false,
    broken: "",
    lose: false,
    asks: null as Awaited<ReturnType<LookDeps["asking"]>>[number] | null,
    unreadable: false,
    onDisk: null as (() => void) | null,
  };
  let seq = 0;
  let made = 0;
  const threads = new Map<string, Thread>();
  const events = new Map<string, Record<string, unknown>[]>();
  const queues = new Map<string, { id: string; text: string; from: string | null }[]>();
  const turns = new Map<string, string>();
  const outputs = new Map<string, number>();
  const sent: { thread: string; text: string; at: number }[] = [];
  const journal: { key: string; line: string }[] = [];
  const calls = { threads: 0, events: 0, sends: 0 };
  const thread = (id: string) => {
    if (!threads.has(id))
      threads.set(id, {
        id,
        status: "idle",
        queuedWork: "none",
        hasPendingInteraction: false,
        archivedAt: null,
        latestAttentionAt: START,
      });
    return threads.get(id)!;
  };
  const log = (id: string, type: string, data: object, turn?: string) => {
    const event = {
      seq: ++seq,
      type,
      createdAt: state.now,
      scope: turn ? { kind: "turn", turnId: turn } : { kind: "thread" },
      data,
    };
    events.set(id, [...(events.get(id) ?? []), event]);
    return event;
  };
  const begin = (id: string, text: string, from: string | null, retryOfRequestId?: string) => {
    const requestId = `creq_${++made}`;
    const request = log(id, "client/turn/requested", {
      requestId,
      retryOfRequestId,
      senderThreadId: from,
      originPluginId: from ? PLUGIN : undefined,
      input: [{ type: "text", text: from ? `[bb message from thread:${from}]\n\n${text}` : text }],
      target: { kind: "new-turn" },
    });
    if (state.reject) {
      log(id, "client/turn/rejected", {
        requestId,
        reason: "command_failed",
        message: "JSON-RPC request timed out: thread/resume",
      });
      thread(id).status = "error";
      thread(id).latestAttentionAt = state.now;
      return request.seq;
    }
    const turn = `turn_${made}`;
    turns.set(id, turn);
    thread(id).status = "active";
    log(id, "turn/input/accepted", { clientRequestId: requestId }, turn);
    return request.seq;
  };
  const tell = (id: string, text: string, from: string | null) => {
    if (thread(id).status !== "active" && thread(id).queuedWork === "none")
      return {
        ok: true as const,
        delivery: "sent" as const,
        messageSequence: begin(id, text, from),
      };
    const message = { id: `qmsg_${++made}`, text, from };
    queues.set(id, [...(queues.get(id) ?? []), message]);
    thread(id).queuedWork = "waiting";
    return { ok: true as const, delivery: "queued" as const, queuedMessage: { id: message.id } };
  };
  const finish = (id: string, status: "completed" | "failed" | "interrupted" = "completed") => {
    log(id, "turn/completed", { status }, turns.get(id));
    thread(id).status = status === "failed" ? "error" : "idle";
    thread(id).latestAttentionAt = state.now;
    outputs.set(id, state.now);
    const [next, ...rest] = queues.get(id) ?? [];
    queues.set(id, rest);
    thread(id).queuedWork = rest.length ? "waiting" : "none";
    if (next) begin(id, next.text, next.from);
  };
  const deps: LookDeps = {
    db: db as unknown as LookDeps["db"],
    pluginId: PLUGIN,
    on: () => state.on,
    nodes: () => nodes,
    refresh: async () => {
      if (state.unreadable) return false;
      state.onDisk?.();
      state.onDisk = null;
      return true;
    },
    threads: async (ids) => {
      calls.threads++;
      return ids.flatMap((id) =>
        threads.has(id) || nodes.some((n) => n.threadId === id) ? [thread(id)] : [],
      ) as never;
    },
    events: async ({ threadId, types, limit, beforeSeq, afterSeq }) => {
      calls.events++;
      if (threadId === state.broken) throw new Error("history unavailable");
      return (events.get(threadId) ?? [])
        .filter((event) => (types as readonly string[]).includes(event.type as string))
        .filter((event) => !beforeSeq || (event.seq as number) < Number(beforeSeq))
        .filter((event) => !afterSeq || (event.seq as number) > Number(afterSeq))
        .toReversed()
        .slice(0, Number(limit)) as never;
    },
    queued: async (id) =>
      (queues.get(id) ?? []).map((message) => ({
        id: message.id,
        senderThreadId: message.from,
        originPluginId: message.from ? PLUGIN : null,
        content: [{ type: "text", text: message.text }],
      })) as never,
    asking: async (id) =>
      thread(id).hasPendingInteraction
        ? [state.asks ?? { turnId: turns.get(id)!, createdAt: state.now, origin: undefined }]
        : [],
    outputAt: (id) => outputs.get(id) ?? null,
    sender: () => SENDER,
    send: async (id, text) => {
      calls.sends++;
      if (state.refuse) throw new Undelivered("the sender is unavailable");
      sent.push({ thread: id, text, at: state.now });
      const receipt = tell(id, text, SENDER);
      if (state.lose) throw new Error("no receipt");
      return receipt;
    },
    journal: async (key, line) => void journal.push({ key, line }),
    warn() {},
  };
  let looks = looksRuntime(deps);
  const later: { at: number; run(): void }[] = [];
  const run = async (until: number, each?: (now: number) => void, step = MINUTE) => {
    while (state.now < until) {
      state.now += step;
      for (const planned of later.filter((item) => item.at <= state.now)) {
        later.splice(later.indexOf(planned), 1);
        planned.run();
      }
      each?.(state.now);
      await looks.pass(state.now);
    }
  };
  const rows = () =>
    db
      .query(
        "SELECT key, due, seq, queued, turn, started_at, ended_at, result FROM looks ORDER BY sent_at",
      )
      .all() as {
      key: string;
      due: number;
      seq: number | null;
      queued: string | null;
      turn: string | null;
      started_at: number | null;
      ended_at: number | null;
      result: string | null;
    }[];
  return {
    db,
    state,
    thread,
    begin,
    tell,
    finish,
    sent,
    journal,
    calls,
    queues,
    run,
    rows,
    looks: () => looks,
    restart: () => (looks = looksRuntime(deps)),
    after: (delay: number, work: () => void) => later.push({ at: state.now + delay, run: work }),
    answering(delay: number, work?: (thread: string) => void, leave: string[] = []) {
      const seen = new Set<number>();
      return () => {
        sent.forEach((message, index) => {
          if (seen.has(index) || leave.includes(message.thread)) return;
          seen.add(index);
          later.push({
            at: message.at + delay,
            run: () => {
              work?.(message.thread);
              finish(message.thread);
            },
          });
        });
      };
    },
  };
}

test("the grid gives each node its own dues one period apart, and a late look skips the due that follows too soon", () => {
  const first = gridAfter("site", DAY, START);
  expect(first).toBeGreaterThan(START);
  expect(first - START).toBeLessThanOrEqual(DAY);
  expect(gridAfter("site", DAY, first)).toBe(first + DAY);
  expect(gridAfter("site", DAY, START)).not.toBe(gridAfter("blog", DAY, START));
  expect(dueOf("site", DAY, START, null)).toBe(first);
  expect(dueOf("site", DAY, START, first + MINUTE)).toBe(first + DAY);
  expect(dueOf("site", DAY, START, first + 0.4 * DAY)).toBe(first + DAY);
  expect(dueOf("site", DAY, START, first + 0.6 * DAY)).toBe(first + 2 * DAY);
  expect(dueOf("site", DAY, START, first + 5.2 * DAY)).toBe(first + 6 * DAY);
});

test("the look carries the agreed check word for word and the line of the node's level", () => {
  const agreed = "Раз в неделю: что изменилось у пользователей.\n- и вторая строка";
  const own = lookText(node("site", { rhythm: "неделя", sections: { "По ритму": agreed } }), null);
  expect(own).toContain(`«По ритму» — ${agreed}`);
  expect(own).toContain("Плановый взгляд по ритму «неделя». Прошлый: не было.");
  expect(own).toContain("«Можно без вопроса»");
  expect(own).toContain("mgr ctx один раз");
  expect(own).toContain("Сбор фактов даже для выбора шага — уже работа исполнителя");
  expect(own).toContain("mgr dispatch [--as ROLE] --prompt-file -");
  expect(own).toContain("По уведомлению BB");
  expect(own).toContain("mgr close");
  const asks = lookText(node("site", { rhythm: 14, level: "советуется" }), START);
  expect(asks).toStartWith("Плановый взгляд по ритму «2 недели». Прошлый: 5 января.");
  expect(asks).toContain("но не выполняй");
  expect(asks).toContain("один вопрос формой здесь");
  expect(asks).toContain("закончи молча");
  expect(asks).not.toContain("«По ритму»");
});

test("with looks off nothing is sent and nobody is on a grid; turned on, a node gets its first look at its next due", async () => {
  const w = world([node("root")], { on: false });
  await w.run(START + 2 * DAY);
  expect(w.sent).toHaveLength(0);
  expect(w.db.query("SELECT count(*) AS n FROM grid").get()).toEqual({ n: 0 });
  expect(w.calls.threads).toBe(0);
  w.state.on = true;
  const due = gridAfter("root", DAY, w.state.now + MINUTE);
  await w.run(due - MINUTE);
  expect(w.sent).toHaveLength(0);
  await w.run(due + MINUTE);
  expect(w.sent.map((message) => message.thread)).toEqual(["thr_root"]);
  expect(w.rows()[0]).toMatchObject({ key: "root", due });
});

test("a due node with a free thread gets one message, and its finished turn one journal line by the card", async () => {
  const root = node("root", { now: "Было" });
  const w = world([root]);
  const due = gridAfter("root", DAY, START + MINUTE);
  await w.run(
    due + HOUR,
    w.answering(3 * MINUTE, () => {
      root.now = "Стало";
      root.changedAt = w.state.now;
    }),
  );
  expect(w.sent).toHaveLength(1);
  expect(w.journal).toEqual([
    { key: "root", line: "Узел root: посмотрел по ритму «день» — обновил «Сейчас»." },
  ]);
  expect(w.rows()[0]).toMatchObject({ result: "now", turn: "turn_1" });
  await w.run(due + DAY + HOUR, w.answering(3 * MINUTE));
  expect(w.journal[1]).toEqual({
    key: "root",
    line: "Узел root: посмотрел по ритму «день» — за этот ход «Сейчас» не изменилось.",
  });
  expect(w.sent).toHaveLength(2);
});

test("a look waits while the thread is busy, has a queue, asks the owner or wrote less than 30 minutes ago", async () => {
  for (const hold of ["busy", "queue", "asking", "wrote"] as const) {
    const w = world([node("root")]);
    const due = gridAfter("root", DAY, START + MINUTE);
    await w.run(due - 10 * MINUTE);
    const thread = w.thread("thr_root");
    if (hold === "busy") w.tell("thr_root", "от владельца", null);
    if (hold === "queue") thread.queuedWork = "waiting";
    if (hold === "asking") thread.hasPendingInteraction = true;
    if (hold === "wrote") {
      w.tell("thr_root", "от владельца", null);
      w.finish("thr_root");
    }
    await w.run(due + 15 * MINUTE);
    expect([hold, w.sent.length]).toEqual([hold, 0]);
    if (hold === "busy") w.finish("thr_root");
    if (hold === "queue") thread.queuedWork = "none";
    if (hold === "asking") thread.hasPendingInteraction = false;
    await w.run(due + 15 * MINUTE + QUIET_MS + 2 * MINUTE);
    expect([hold, w.sent.length]).toEqual([hold, 1]);
    expect(w.rows()[0]!.due).toBe(due);
  }
});

test("sixty days bring no look to a sleeping node, one woken by events, one without a rhythm, an unkept sprout or one whose rhythm a BB schedule carries", async () => {
  const quiet = [
    node("asleep", { level: "спит" }),
    node("unset", { level: null }),
    node("events", { rhythm: "события" }),
    node("none", { rhythm: null }),
    node("sprout", { sprout: { by: "root", at: "2026-01-01" } }),
    node("bound", { rhythm: "неделя", rhythmAutomation: "auto_1" }),
    node("label", { rhythm: "дважды в день", rhythmAutomation: "auto_2" }),
    node("threadless", { threadId: null }),
    node("value", { kind: "value" }),
  ];
  const w = world([...quiet, node("weekly", { rhythm: "неделя" })]);
  await w.run(START + 60 * DAY, w.answering(10 * MINUTE), 10 * MINUTE);
  expect(new Set(w.sent.map((message) => message.thread))).toEqual(new Set(["thr_weekly"]));
  expect(w.sent.length).toBeGreaterThanOrEqual(8);
  expect(w.sent.length).toBeLessThanOrEqual(9);
});

const tree = () => Array.from({ length: 72 }, (_, index) => node(`n${index}`));

test("72 daily nodes each get one look for every due, never two at once, and their dues are spread over the day", async () => {
  const nodes = tree();
  const dues = new Map(nodes.map((each) => [each.key, gridAfter(each.key, DAY, START + MINUTE)]));
  const hours = Map.groupBy(dues.values(), (due) => Math.floor((due - START) / HOUR));
  expect(Math.max(...[...hours.values()].map((hour) => hour.length))).toBeLessThanOrEqual(10);

  const w = world(nodes);
  let most = 0;
  const answer = w.answering(3 * MINUTE);
  await w.run(START + 3 * DAY, () => {
    answer();
    most = Math.max(
      most,
      nodes.filter((each) => w.thread(each.threadId!).status === "active").length,
    );
  });
  expect(most).toBe(1);
  const rows = Map.groupBy(w.rows(), (row) => row.key);
  for (const each of nodes) {
    const first = dues.get(each.key)!;
    const mine = rows.get(each.key)!.map((row) => row.due);
    expect(mine.slice(0, 2)).toEqual([first, first + DAY]);
    expect(mine.length).toBeLessThanOrEqual(3);
  }
  const lateness = w.sent.map((message, index) => message.at - w.rows()[index]!.due);
  expect(Math.max(...lateness)).toBeLessThan(HOUR);
});

test("after two days without the plugin every node gets one look, one at a time, and then is back on its own grid", async () => {
  const nodes = tree();
  const w = world(nodes);
  const answer = w.answering(3 * MINUTE);
  await w.run(START + DAY + 2 * HOUR, answer);
  const before = w.sent.length;
  w.state.now += 2 * DAY;
  const back = w.state.now;
  let most = 0;
  await w.run(back + 8 * HOUR, () => {
    answer();
    most = Math.max(
      most,
      nodes.filter((each) => w.thread(each.threadId!).status === "active").length,
    );
  });
  expect(most).toBe(1);
  const caught = w.rows().slice(before);
  const afterBreak = Map.groupBy(
    caught.filter((row) => row.due <= back),
    (row) => row.key,
  );
  expect(afterBreak.size).toBe(72);
  expect([...afterBreak.values()].every((mine) => mine.length === 1)).toBe(true);
  const settled = w.sent.length;
  await w.run(back + 3 * DAY, answer);
  const again = w.rows().slice(settled);
  expect(new Set(again.map((row) => row.key)).size).toBe(72);
  w.sent.slice(settled).forEach((message, index) => {
    expect(message.at - again[index]!.due).toBeLessThan(HOUR);
  });
});

test("ten older nodes that wait for an answer do not keep a free one from its look", async () => {
  const nodes = Array.from({ length: 11 }, (_, index) => node(`n${index}`));
  const w = world(nodes);
  const dues = nodes.map((each) => ({ each, due: gridAfter(each.key, DAY, START + MINUTE) }));
  const free = dues.toSorted((a, b) => a.due - b.due).at(-1)!.each;
  for (const each of nodes)
    if (each !== free) w.thread(each.threadId!).hasPendingInteraction = true;
  await w.run(START + DAY + HOUR);
  expect(w.sent.map((message) => message.thread)).toEqual([free.threadId!]);
  expect(w.calls.threads).toBeLessThan(2 * 25 * 60);
});

test("a failed thread becomes free after the quiet interval, unless it is waiting for its owner", async () => {
  const w = world([node("root")]);
  const due = gridAfter("root", DAY, START + MINUTE);
  await w.run(due - MINUTE);
  const t = w.thread("thr_root");
  t.status = "error";
  t.latestAttentionAt = w.state.now;
  await w.run(due + 10 * MINUTE);
  expect(w.sent).toHaveLength(0);
  t.hasPendingInteraction = true;
  await w.run(due + HOUR);
  expect(await w.looks().join(t.id, w.state.now)).toBeNull();
  expect(w.sent).toHaveLength(0);
  t.hasPendingInteraction = false;
  await w.run(w.state.now + MINUTE);
  expect(w.rows()[0]).toMatchObject({ due, seq: 1 });
});

test("a refusal before send yields to the next node, then retries only once across a restart", async () => {
  const w = world([node("a"), node("b")]);
  await w.run(START + MINUTE);
  w.state.now += DAY;
  w.state.refuse = true;
  await w.run(w.state.now + 5 * MINUTE);
  expect(w.calls.sends).toBe(2);
  w.restart();
  await w.run(w.state.now + HOUR);
  expect(w.calls.sends).toBe(4);
  expect(w.sent).toHaveLength(0);
});

test("a message that never reached BB can be sent later; another turn's end is not its result", async () => {
  const w = world([node("root")]);
  const due = gridAfter("root", DAY, START + MINUTE);
  w.state.refuse = true;
  await w.run(due + 2 * MINUTE);
  expect(w.calls.sends).toBe(1);
  w.tell("thr_root", "от владельца", null);
  w.finish("thr_root");
  await w.run(due + 10 * MINUTE);
  expect(w.sent).toHaveLength(0);
  expect(w.journal).toEqual([]);
  w.state.refuse = false;
  await w.run(due + QUIET_MS + 15 * MINUTE, w.answering(3 * MINUTE));
  expect(w.sent).toHaveLength(1);
  expect(w.rows()[0]).toMatchObject({ due, result: "same" });
});

test("a rejected resume gets one fresh attempt, never an unbounded loop", async () => {
  for (const again of [false, true]) {
    const root = node("root");
    const w = world([root]);
    const due = gridAfter("root", DAY, START + MINUTE);
    w.state.reject = true;
    await w.run(due + 5 * MINUTE);
    expect(w.sent).toHaveLength(1);
    expect((await w.looks().due(w.state.now, {})).nodes[0]!.why).toBe("пауза перед повтором");
    w.restart();
    root.sections["По ритму"] = "Новый шаг";
    w.state.reject = again;
    await w.run(due + 2 * HOUR);
    expect(w.sent).toHaveLength(2);
    expect(w.sent[1]!.text).toContain("Новый шаг");
    expect(w.sent[1]!.at - w.sent[0]!.at).toBeGreaterThanOrEqual(QUIET_MS);
    expect(w.rows()).toHaveLength(1);
    if (!again) w.finish("thr_root");
    await w.run(w.state.now + MINUTE);
    expect(w.rows()[0]).toMatchObject({ due, result: again ? "unfinished" : "same" });
  }
});

test("a new request during the resume delay cancels the resend, only a linked retry can finish the look", async () => {
  for (const linked of [true, false]) {
    const w = world([node("root")]);
    const due = gridAfter("root", DAY, START + MINUTE);
    w.state.reject = true;
    await w.run(due + 5 * MINUTE);
    w.state.reject = false;
    w.begin("thr_root", "другой ход", null, linked ? "creq_1" : undefined);
    w.finish("thr_root");
    w.state.now += QUIET_MS;
    expect(await w.looks().join("thr_root", w.state.now)).toBeNull();
    await w.run(w.state.now + HOUR);
    expect(w.sent).toHaveLength(1);
    expect(w.rows()[0]).toMatchObject({ seq: 1, result: linked ? "same" : "unfinished" });
  }
});

test("a late BB retry belongs to the original request, never to a different look or an unrelated turn", async () => {
  for (const linked of [true, false]) {
    const root = node("root", { rhythm: "неделя" });
    const w = world([root]);
    const due = gridAfter("root", 7 * DAY, START + MINUTE);
    await w.run(due + MINUTE);
    w.finish("thr_root", "failed");
    await w.run(due + 21 * HOUR);
    expect(w.sent).toHaveLength(1);
    const original = w.rows()[0];
    expect(w.rows()[0]).toMatchObject({ result: "unfinished" });
    w.begin("thr_root", "Please continue.", null, "creq_1");
    w.finish("thr_root", "failed");
    w.begin("thr_root", "Please continue.", null, linked ? "creq_1" : "creq_other");
    w.finish("thr_root");
    w.looks().ran("thr_root", "turn_3", w.state.now);
    root.now = "Позднее изменение";
    root.changedAt = w.state.now + 1;
    await w.run(w.state.now + MINUTE);
    w.restart();
    await w.run(w.state.now + HOUR);
    expect(w.rows()).toHaveLength(1);
    expect(w.rows()[0]).toMatchObject({ seq: 1, result: linked ? "same" : "unfinished" });
    if (linked) expect(w.journal.at(-1)!.line).toContain("повтор BB для взгляда от");
    else expect(w.rows()[0]).toEqual(original!);
    expect(w.looks().view([node("root")], w.state.now).runs).toHaveLength(linked ? 0 : 1);
    expect(w.calls.events).toBeLessThan(10);
  }
});

test("one unreadable history never stops another due or loses the late result", async () => {
  const w = world([node("a"), node("b")]);
  await w.run(START + MINUTE);
  w.state.now += DAY;
  await w.run(w.state.now + MINUTE);
  const first = w.sent[0]!.thread;
  w.finish(first);
  w.state.broken = first;
  await w.run(w.state.now + HOLD_MS + MINUTE);
  expect(w.sent.map((message) => message.thread).toSorted()).toEqual(["thr_a", "thr_b"]);
  w.finish(w.sent[1]!.thread);
  await w.run(w.state.now + MINUTE);
  expect(w.rows()[1]!.result).toBe("same");
  w.state.broken = "";
  await w.run(w.state.now + MINUTE);
  expect(w.rows()[0]!.result).toBe("same");
});

test("a send with no receipt is never repeated: the look is found in BB's log, or closed without a result when BB has no trace of it", async () => {
  const delivered = world([node("root")]);
  const due = gridAfter("root", DAY, START + MINUTE);
  delivered.state.lose = true;
  await delivered.run(due + 2 * MINUTE);
  expect(delivered.sent).toHaveLength(1);
  expect(delivered.rows()[0]).toMatchObject({ turn: "turn_1", ended_at: null });
  delivered.finish("thr_root");
  await delivered.run(due + 12 * HOUR);
  expect(delivered.sent).toHaveLength(1);
  expect(delivered.rows()[0]).toMatchObject({ result: "same" });

  const lost = world([node("root")]);
  await lost.run(due - MINUTE);
  lost.db
    .query(
      "INSERT INTO looks (key, due, thread, sent_at, now) VALUES ('root', ?, 'thr_root', ?, '')",
    )
    .run(due, due);
  await lost.run(due + 12 * HOUR);
  expect(lost.sent).toHaveLength(0);
  expect(lost.rows()).toEqual([
    expect.objectContaining({ due, seq: null, started_at: null, result: null }),
  ]);
  expect(lost.rows()[0]!.ended_at).not.toBeNull();
  expect(lost.journal).toEqual([]);
});

test("a look queued behind the owner's turn is the deferred one: that turn's end is not its result, its own turn's end is", async () => {
  const root = node("root");
  const w = world([root]);
  const due = gridAfter("root", DAY, START + MINUTE);
  await w.run(due - MINUTE);
  w.tell("thr_root", "от владельца", null);
  w.state.now = due;
  const look = (await w.looks().join("thr_root", due))!;
  look.receipt(w.tell("thr_root", look.text, SENDER));
  expect(w.rows()[0]).toMatchObject({ seq: null, queued: "qmsg_2" });
  await w.run(due + 20 * MINUTE);
  expect(w.rows()[0]).toMatchObject({ started_at: null, ended_at: null });
  w.finish("thr_root");
  await w.run(due + 25 * MINUTE);
  expect(w.rows()[0]).toMatchObject({ turn: "turn_3", ended_at: null });
  expect(w.rows()[0]!.started_at).not.toBeNull();
  expect(w.journal).toEqual([]);
  root.now = "Стало";
  root.changedAt = w.state.now;
  w.finish("thr_root");
  await w.run(due + 30 * MINUTE);
  expect(w.rows()[0]).toMatchObject({ result: "now" });
  expect(w.sent).toHaveLength(0);
  expect(w.journal).toHaveLength(1);
});

test("a queued look that the owner removes from the queue ends without a result", async () => {
  const w = world([node("root")]);
  const due = gridAfter("root", DAY, START + MINUTE);
  await w.run(due - MINUTE);
  w.tell("thr_root", "от владельца", null);
  w.state.now = due;
  const look = (await w.looks().join("thr_root", due))!;
  look.receipt(w.tell("thr_root", look.text, SENDER));
  w.queues.set("thr_root", []);
  w.thread("thr_root").queuedWork = "none";
  await w.run(due + 5 * MINUTE);
  expect(w.rows()[0]).toMatchObject({ started_at: null, result: null });
  expect(w.rows()[0]!.ended_at).not.toBeNull();
  expect(w.journal).toEqual([]);
});

test("a restart in the middle of a look sends nothing again; a live turn is not called unfinished and its late end is recorded", async () => {
  const w = world([node("root")]);
  const due = gridAfter("root", DAY, START + MINUTE);
  await w.run(due + 2 * MINUTE);
  expect(w.sent).toHaveLength(1);
  w.restart();
  await w.run(due + 3 * HOUR);
  expect(w.sent).toHaveLength(1);
  expect(w.rows()[0]).toMatchObject({ ended_at: null, result: null });
  expect(w.journal).toEqual([]);
  w.finish("thr_root");
  await w.run(due + 3 * HOUR + 2 * MINUTE);
  expect(w.rows()[0]).toMatchObject({ result: "same" });
  expect(w.journal).toHaveLength(1);
});

test("«ход не завершился» is written only by fact: the turn failed, was stopped, or the thread is gone", async () => {
  for (const fact of ["failed", "interrupted", "archived", "silent"] as const) {
    const w = world([node("root")]);
    const due = gridAfter("root", DAY, START + MINUTE);
    await w.run(due + 2 * MINUTE);
    if (fact === "failed" || fact === "interrupted") w.finish("thr_root", fact);
    if (fact === "archived") w.thread("thr_root").archivedAt = w.state.now;
    if (fact === "silent") w.thread("thr_root").status = "idle";
    await w.run(due + 5 * MINUTE);
    expect([fact, w.rows()[0]!.result]).toEqual([fact, "unfinished"]);
    expect(w.journal).toEqual([
      { key: "root", line: "Узел root: взгляд по ритму «день» — ход не завершился." },
    ]);
  }
});

test("a turn that never ends holds the next look no longer than 30 minutes", async () => {
  const w = world([node("a"), node("b")]);
  await w.run(START + 2 * MINUTE);
  w.state.now = START + DAY + HOUR;
  await w.run(w.state.now + MINUTE);
  expect(w.sent).toHaveLength(1);
  await w.run(w.sent[0]!.at + HOLD_MS - MINUTE);
  expect(w.sent).toHaveLength(1);
  await w.run(w.sent[0]!.at + HOLD_MS + MINUTE);
  expect(new Set(w.sent.map((message) => message.thread))).toEqual(new Set(["thr_a", "thr_b"]));
  expect(w.rows().every((row) => row.ended_at === null)).toBe(true);
});

test("a node that asked the owner gets no looks until the answer; the others keep theirs", async () => {
  const w = world([node("asker", { level: "советуется" }), node("other")]);
  const answer = w.answering(3 * MINUTE, undefined, ["thr_asker"]);
  const due = gridAfter("asker", DAY, START + MINUTE);
  const mine = (thread: string) => w.sent.filter((message) => message.thread === thread).length;
  await w.run(due + 2 * MINUTE, answer);
  expect(mine("thr_asker")).toBe(1);
  w.thread("thr_asker").hasPendingInteraction = true;
  await w.run(due + 3 * DAY + HOUR, answer);
  expect(mine("thr_asker")).toBe(1);
  expect(mine("thr_other")).toBeGreaterThanOrEqual(3);
  expect(w.journal.filter((entry) => entry.key === "asker")).toEqual([
    { key: "asker", line: "Узел asker: посмотрел по ритму «день» — спросил тебя." },
  ]);
  w.thread("thr_asker").hasPendingInteraction = false;
  w.finish("thr_asker");
  await w.run(w.state.now + QUIET_MS + 3 * MINUTE, answer);
  expect(mine("thr_asker")).toBe(2);
  expect(w.journal.filter((entry) => entry.key === "asker")).toHaveLength(1);
});

test("when a signal goes to a thread whose look is due, the look joins it once and waits for its turn like any other", async () => {
  const w = world([node("root")]);
  const due = gridAfter("root", DAY, START + MINUTE);
  await w.run(due - MINUTE);
  expect(await w.looks().join("thr_root", w.state.now)).toBeNull();
  w.state.now = due;
  const look = (await w.looks().join("thr_root", due))!;
  look.receipt(w.tell("thr_root", `${look.text}\n\nСигнал #1`, SENDER));
  expect(await w.looks().join("thr_root", due)).toBeNull();
  expect(await w.looks().join("thr_other", due)).toBeNull();
  await w.run(due + 10 * MINUTE);
  expect(w.sent).toHaveLength(0);
  expect(w.rows()[0]).toMatchObject({ due, turn: "turn_1", ended_at: null });
  w.finish("thr_root");
  await w.run(due + 12 * MINUTE);
  expect(w.rows()[0]).toMatchObject({ result: "same" });
});

test("the screen gets each grid from the moment the node joined it, the look with its start and end, other turns apart and the watched time", async () => {
  const nodes = [node("root"), node("events", { rhythm: "события" })];
  const w = world(nodes);
  const due = gridAfter("root", DAY, START + MINUTE);
  await w.run(due + 2 * MINUTE);
  w.finish("thr_root");
  const ended = w.state.now;
  w.looks().ran("thr_root", "turn_1", ended);
  w.looks().ran("thr_events", "turn_x", ended);
  await w.run(due + 5 * MINUTE);
  const paused = w.state.now;
  w.state.now += 2 * DAY;
  await w.run(w.state.now + 2 * MINUTE);
  const view = w.looks().view(nodes, w.state.now);
  const caught = gridAfter("root", DAY, w.state.now) - DAY;
  expect(view.grid).toEqual({ root: { since: START + MINUTE, due: caught + DAY } });
  expect(view.looks).toEqual([
    expect.objectContaining({ key: "root", due, result: "same", startedAt: w.sent[0]!.at }),
    expect.objectContaining({ key: "root", due: caught, result: null, endedAt: null }),
  ]);
  expect(view.runs).toEqual([{ key: "events", at: ended }]);
  expect(view.observed).toEqual([
    { from: START + MINUTE, to: paused },
    { from: paused + 2 * DAY + MINUTE, to: null },
  ]);
});

test("a node that leaves the grid and comes back starts from its next due; a changed period starts a new grid", async () => {
  const root = node("root");
  const w = world([root]);
  const due = gridAfter("root", DAY, START + MINUTE);
  await w.run(due - HOUR);
  root.level = "спит";
  await w.run(due + 3 * DAY);
  expect(w.sent).toHaveLength(0);
  root.level = "сам";
  await w.run(w.state.now + 2 * MINUTE);
  expect(w.sent).toHaveLength(0);
  const next = gridAfter("root", DAY, w.state.now);
  await w.run(next + MINUTE, w.answering(3 * MINUTE));
  expect(w.rows().map((row) => row.due)).toEqual([next]);
  root.rhythm = "неделя";
  await w.run(next + 2 * DAY, w.answering(3 * MINUTE));
  expect(w.sent).toHaveLength(1);
  const weekly = gridAfter("root", 7 * DAY, next + 3.5 * DAY);
  await w.run(weekly + MINUTE, w.answering(3 * MINUTE));
  expect(w.rows().map((row) => row.due)).toEqual([next, weekly]);
});

test("`bb looks due` names who is next and what keeps the others, and sends nothing", async () => {
  const nodes = [
    node("a"),
    node("b"),
    node("asleep", { level: "спит" }),
    node("bound", { rhythmAutomation: "auto_1" }),
  ];
  const off = world(nodes, { on: false });
  await off.run(START + 5 * MINUTE);
  const preview = await off.looks().due(off.state.now, {});
  expect(preview).toMatchObject({ on: false, next: null, holding: null, perDay: 2 });
  expect(preview.nodes.find((each) => each.key === "a")!.due).toBe(
    gridAfter("a", DAY, off.state.now),
  );

  const w = world(nodes);
  await w.run(START + 2 * MINUTE);
  w.state.now = START + DAY + HOUR;
  const before = await w.looks().due(w.state.now, { auto_1: "paused" });
  expect(w.sent).toHaveLength(0);
  expect(before.nodes.find((each) => each.key === "asleep")).toMatchObject({
    due: null,
    why: "спит",
  });
  expect(before.nodes.find((each) => each.key === "bound")).toMatchObject({
    due: null,
    why: "своё расписание на паузе",
  });
  await w.run(w.state.now + MINUTE);
  expect(w.sent.map((message) => message.thread)).toEqual([`thr_${before.next}`]);
  const during = await w.looks().due(w.state.now, {});
  const other = before.next === "a" ? "b" : "a";
  expect(during).toMatchObject({ holding: before.next, next: null });
  expect(during.nodes.find((each) => each.key === other)!.why).toBe(
    `ждёт конца взгляда ${before.next}`,
  );
  expect(during.nodes.find((each) => each.key === before.next)!.why).toBe("взгляд идёт");
  expect(w.sent).toHaveLength(1);
});

test("only an async question opened during this look counts without a turn id", async () => {
  for (const when of ["during", "after"] as const) {
    const w = world([node("root", { level: "советуется" })]);
    const due = gridAfter("root", DAY, START + MINUTE);
    await w.run(due + 2 * MINUTE);
    w.finish("thr_root");
    w.state.asks = {
      turnId: null,
      createdAt: w.state.now + (when === "during" ? -1 : 1),
      origin: { kind: "plugin", pluginId: "provider-codex", rendererId: "async-question" },
    };
    w.thread("thr_root").hasPendingInteraction = true;
    await w.run(due + DAY + HOUR);
    expect(w.rows()).toHaveLength(1);
    expect(w.rows()[0]!.result).toBe(when === "during" ? "asked" : "same");
    w.thread("thr_root").hasPendingInteraction = false;
    await w.run(w.state.now + MINUTE);
    expect(w.sent).toHaveLength(2);
  }
});

test("a question from another turn of the thread is not the look's: the look ends by its own turn", async () => {
  const w = world([node("root")]);
  const due = gridAfter("root", DAY, START + MINUTE);
  await w.run(due + 2 * MINUTE);
  w.state.asks = { turnId: "turn_of_the_owner", createdAt: w.state.now, origin: undefined };
  w.thread("thr_root").hasPendingInteraction = true;
  await w.run(due + 5 * MINUTE);
  expect(w.rows()[0]).toMatchObject({ turn: "turn_1", ended_at: null });
  w.finish("thr_root");
  await w.run(due + 7 * MINUTE);
  expect(w.rows()[0]).toMatchObject({ result: "same" });
});

test("a node put to sleep gets no look by cards that were read before: the cards are read again, and unread cards send nothing", async () => {
  const root = node("root");
  const w = world([root]);
  const due = gridAfter("root", DAY, START + MINUTE);
  await w.run(due - MINUTE);
  w.state.onDisk = () => (root.level = "спит");
  await w.run(due + 5 * MINUTE);
  expect(w.sent).toHaveLength(0);
  expect(w.rows()).toEqual([]);

  const kept = node("kept");
  const other = world([kept]);
  const keptDue = gridAfter("kept", DAY, START + MINUTE);
  await other.run(keptDue - MINUTE);
  other.state.unreadable = true;
  await other.run(keptDue + 5 * MINUTE);
  expect(other.sent).toHaveLength(0);
  expect(await other.looks().join("thr_kept", other.state.now)).toBeNull();
  other.state.unreadable = false;
  other.state.onDisk = () => (kept.sections = { "По ритму": "Свежая формулировка." });
  await other.run(keptDue + 7 * MINUTE);
  expect(other.sent).toHaveLength(1);
  expect(other.sent[0]!.text).toContain("«По ритму» — Свежая формулировка.");
});

test("a signal that only quotes a look is not the look: while the look's own message waits in BB's queue it has not begun", async () => {
  const w = world([node("root")]);
  const due = gridAfter("root", DAY, START + MINUTE);
  await w.run(due - MINUTE);
  w.state.now = due;
  w.tell("thr_root", "ход владельца", null);
  w.tell(
    "thr_root",
    "Сигнал #1\n\n    В документации пример: Плановый взгляд по ритму «день».",
    SENDER,
  );
  const look = (await w.looks().join("thr_root", due))!;
  look.receipt(w.tell("thr_root", look.text, SENDER));
  await w.run(due + 2 * MINUTE);
  w.finish("thr_root");
  await w.run(due + 4 * MINUTE);
  expect(w.queues.get("thr_root")!.map((message) => message.id)).toEqual(["qmsg_3"]);
  expect(w.rows()[0]).toMatchObject({ queued: "qmsg_3", turn: null, started_at: null });
  w.finish("thr_root");
  await w.run(due + 6 * MINUTE);
  expect(w.rows()[0]).toMatchObject({ turn: "turn_5", ended_at: null });
  w.finish("thr_root");
  await w.run(due + 8 * MINUTE);
  expect(w.rows()[0]).toMatchObject({ turn: "turn_5", result: "same" });
  expect(w.journal).toHaveLength(1);
});

test("signals that reach two overdue nodes at once take one look along, not two: one look at a time holds for joined looks too", async () => {
  const w = world([node("aa"), node("bb")]);
  await w.run(START + 2 * MINUTE);
  w.state.now = START + 3 * DAY;
  const joined = [];
  for (const id of ["thr_aa", "thr_bb"]) {
    const look = await w.looks().join(id, w.state.now);
    if (look) look.receipt(w.tell(id, `${look.text}\n\nСигнал #1`, SENDER));
    joined.push(!!look);
  }
  expect(joined).toEqual([true, false]);
  w.finish("thr_aa");
  await w.looks().pass(w.state.now + 1000);
  expect(w.rows().map((row) => row.key)).toEqual(["aa"]);
  await w.run(w.state.now + 3 * MINUTE);
  expect(w.rows().map((row) => row.key)).toEqual(["aa", "bb"]);
  expect(w.sent.map((message) => message.thread)).toEqual(["thr_bb"]);
});

test("looks switched off while the cards are being reread send nothing", async () => {
  const w = world([node("root")]);
  const due = gridAfter("root", DAY, START + MINUTE);
  await w.run(due - MINUTE);
  w.state.onDisk = () => (w.state.on = false);
  await w.run(due + 3 * MINUTE);
  expect(w.sent).toHaveLength(0);
  expect(w.rows()).toEqual([]);

  const joined = world([node("root")]);
  await joined.run(due - MINUTE);
  joined.state.now = due;
  joined.state.onDisk = () => (joined.state.on = false);
  expect(await joined.looks().join("thr_root", due)).toBeNull();
  expect(joined.rows()).toEqual([]);
});

test("a rhythm found changed when the cards are reread starts its own grid: no look goes for a due of the old one", async () => {
  const root = node("root");
  const w = world([root]);
  await w.run(START + 2 * MINUTE);
  w.state.now = START + 9 * DAY;
  w.state.onDisk = () => (root.rhythm = "неделя");
  await w.run(w.state.now + 2 * MINUTE);
  expect(w.sent).toHaveLength(0);
  expect(w.rows()).toEqual([]);
  const first = gridAfter("root", 7 * DAY, START + 9 * DAY + MINUTE);
  expect(w.looks().view([root], w.state.now).grid).toEqual({
    root: { since: START + 9 * DAY + MINUTE, due: first },
  });
  await w.run(first + MINUTE);
  expect(w.rows().map((row) => row.due)).toEqual([first]);
});
