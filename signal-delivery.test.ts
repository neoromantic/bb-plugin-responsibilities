import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { SIGNAL_SENDER_TABLE, savedSignalSender, signalDelivery } from "./signal-delivery";

const sender = {
  id: "thr_sender",
  title: "Сигналы",
  originPluginId: "responsibilities",
  deletedAt: null as number | null,
  archivedAt: null as number | null,
};
const ticket = "a".repeat(64);

function fixture() {
  const db = new Database(":memory:");
  db.run(SIGNAL_SENDER_TABLE);
  const seen = new Set<string>();
  const calls: { send: Record<string, unknown>[]; spawn: Record<string, unknown>[] } = {
    send: [],
    spawn: [],
  };
  const state = {
    sender: { ...sender },
    target: "thr_owner",
    receipt: { ok: true, delivery: "sent", messageSequence: 4 } as object,
    metadata: { purpose: "signal-delivery" },
    review: null as string | null,
  };
  const api = {
    pluginId: "responsibilities",
    sdk: {
      threads: {
        get: async () => state.sender,
        getPluginMetadata: async () => state.metadata,
        spawn: async (args: object) => {
          calls.spawn.push({ ...args });
          return sender;
        },
        send: async (args: object) => {
          calls.send.push({ ...args });
          return state.receipt;
        },
      },
    },
  } as unknown as BbPluginApi;
  const redeem = async (token: string) => {
    if (seen.has(token)) throw new Error("No live claim");
    seen.add(token);
    if (state.review) return JSON.stringify({ thread: state.target, review: state.review });
    return JSON.stringify({
      thread: state.target,
      signals: [
        {
          ids: [17],
          source: "mail",
          ref: "message/17",
          time: "06.12 14:02",
          interests: ["tickets"],
          quote: "Новый рейс\r\n```\n# строка источника",
        },
        {
          ids: [18, 19],
          source: "telegram",
          ref: "chat/18 chat/19",
          time: "06.12 14:02–14:09",
          interests: ["tickets", "route"],
          quote: "Ещё одно сообщение",
        },
      ],
    });
  };
  const home = async () => ({
    projectId: "proj_signals",
    environment: { type: "project-default" as const },
  });
  const load = () =>
    signalDelivery(
      api,
      db as unknown as ReturnType<BbPluginApi["storage"]["database"]>,
      redeem,
      home,
    );
  return { calls, state, load, dispatch: load(), seen, db };
}

test("only a single-use runner ticket can dispatch, never a caller's target or body", async () => {
  const { dispatch, calls, seen } = fixture();
  for (const result of [
    await dispatch([ticket], "thr_owner"),
    await dispatch(["thr_other", "body"]),
    await dispatch(["not-a-ticket"]),
  ]) {
    expect(result).toMatchObject({ ok: false, dispatched: false });
  }
  expect(seen.size).toBe(0);
  expect(calls.send).toHaveLength(0);
  expect(calls.spawn).toHaveLength(0);
});

test("concurrent claims create one hidden sender in the configured project and return core receipts", async () => {
  const { dispatch, calls, state, load } = fixture();
  const result = await Promise.all([dispatch([ticket]), dispatch(["b".repeat(64)])]);
  expect(calls.spawn).toHaveLength(1);
  expect(calls.spawn[0]).toMatchObject({
    title: "Сигналы",
    projectId: "proj_signals",
    environment: { type: "project-default" },
    visibility: "hidden",
    pluginMetadata: { purpose: "signal-delivery" },
  });
  expect(calls.spawn[0]).not.toHaveProperty("parentThreadId");
  expect(result[0]).toEqual({
    ok: true,
    delivery: "sent",
    messageSequence: 4,
    senderThreadId: sender.id,
    originPluginId: "responsibilities",
  });
  const message = calls.send[0]!;
  expect(message).toMatchObject({
    threadId: "thr_owner",
    senderThreadId: sender.id,
    mode: "queue-if-active",
  });
  const [{ text }] = message.input as [{ text: string }];
  expect(text).toContain("Сигнал #17\n\n    Новый рейс\n    ```\n    # строка источника");
  expect(text).toContain("Сигнал #18 #19\n\n    Ещё одно сообщение");
  expect(text).toContain("    Источник: telegram · 06.12 14:02–14:09");
  expect(text).toContain(
    "После обработки: bb signals ack 17 18 19\nЧто оказалось не по твоему интересу, отметь вместо этого: bb signals noise ID …",
  );
  expect(text).toContain("    Подписки: tickets, route");
  expect(text).toContain("    Ссылка или ID: chat/18 chat/19");
  state.receipt = {
    ok: true,
    delivery: "queued",
    queuedMessage: { id: "q_1", content: ["private"] },
  };
  expect(await load()(["c".repeat(64)])).toEqual({
    ok: true,
    delivery: "queued",
    queuedMessage: { id: "q_1" },
    senderThreadId: sender.id,
    originPluginId: "responsibilities",
  });
  expect(calls.spawn).toHaveLength(1);
});

test("a weekly review reaches the thread as the collector wrote it", async () => {
  const { calls, state, dispatch } = fixture();
  state.review =
    "Недельный обзор твоих подписок\n\ntickets · сразу · mail\n  проверено 12, совпало 3";
  expect(await dispatch([ticket])).toMatchObject({ ok: true, delivery: "sent" });
  const [{ text }] = calls.send[0]!.input as [{ text: string }];
  expect(text).toBe(state.review);
});

test("an existing registered sender is reused as is and never replaced or revived", async () => {
  const { db, load, calls, state } = fixture();
  db.run("INSERT INTO signal_sender (slot,thread) VALUES (1,'thr_existing')");
  state.sender = { ...sender, id: "thr_existing" };
  expect(await load()([ticket])).toMatchObject({ ok: true, senderThreadId: "thr_existing" });
  state.sender.archivedAt = 1;
  expect(await load()(["b".repeat(64)])).toMatchObject({
    ok: false,
    dispatched: false,
    redeemed: true,
  });
  expect(calls.spawn).toHaveLength(0);
  expect(calls.send).toHaveLength(1);
  expect(savedSignalSender(db as never)).toBe("thr_existing");
});

test("uncertain redemption and lost receipts never authorize a retry; self and foreign identities reject before sending", async () => {
  const { dispatch, calls, state } = fixture();
  state.receipt = { ok: true, delivery: "sent" };
  expect(await dispatch([ticket])).toMatchObject({ ok: false, uncertain: true });
  expect(await dispatch([ticket])).toMatchObject({ ok: false, uncertain: true });
  state.target = sender.id;
  expect(await dispatch(["b".repeat(64)])).toMatchObject({
    ok: false,
    dispatched: false,
    redeemed: true,
  });
  state.target = "thr_owner";
  state.sender.originPluginId = "other";
  expect(await dispatch(["c".repeat(64)])).toMatchObject({
    ok: false,
    dispatched: false,
    redeemed: true,
  });
  expect(calls.send).toHaveLength(1);
});
