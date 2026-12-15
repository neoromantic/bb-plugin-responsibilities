import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { Attention } from "./attention";
import { exportSchema, type Board } from "./board";
import {
  activity,
  activityWords,
  bucket,
  changedWords,
  chronology,
  exact,
  stamp,
  type NodeThread,
  type Threads,
} from "./duties";
import { Index, UI } from "./nodes";

const at = (day: number, hour = 12, minute = 0, month = 11, year = 2026) =>
  new Date(year, month, day, hour, minute).getTime();
const MONDAY = at(7, 5, 51);
const WEDNESDAY = at(9, 15);

const board: Board = {
  ...exportSchema.parse(
    JSON.parse(readFileSync(`${import.meta.dir}/fixtures/export.json`, "utf8")),
  ),
  subscriptionTitles: {},
  layout: {},
  owner: { id: "owner", name: "" },
  notes: { root: "/notes", obsidian: true },
  collector: true,
  looksOn: false,
  asking: [],
  automations: {},
  grid: {},
  looks: [],
  runs: [],
  observed: [],
};

const thread = (id: string, changes: Partial<NodeThread> = {}) =>
  ({
    id,
    parentThreadId: "thr_root",
    status: "idle",
    activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 0, planMode: 0 },
    hasPendingInteraction: false,
    queuedWork: "none",
    isUnread: false,
    lastReadAt: null,
    latestAttentionAt: at(1),
    indicator: "none",
    createdAt: at(1),
    ...changes,
  }) satisfies NodeThread;
const record = (threadId: string, changes: Partial<Attention> = {}) =>
  ({
    threadId,
    resultAt: null,
    quietAttentionAt: null,
    seenAt: null,
    recentHiddenAt: null,
    ...changes,
  }) satisfies Attention;
const known = (threads: NodeThread[], records: Attention[] = []) =>
  ({
    status: "ready",
    byId: new Map(threads.map((item) => [item.id, item])),
    attention: new Map(records.map((item) => [item.threadId, item])),
  }) satisfies Threads;
const node = (key: string) => board.nodes.find((item) => item.key === key)!;

test("a moment falls into one group by the local calendar; a Monday's yesterday is yesterday, not last week", () => {
  expect(bucket(at(7, 0, 0), MONDAY)).toBe("today");
  expect(bucket(at(6, 23, 59), MONDAY)).toBe("yesterday");
  expect(bucket(at(5, 23, 59), MONDAY)).toBe("earlier");
  expect(bucket(at(8, 23, 0), WEDNESDAY)).toBe("yesterday");
  expect(bucket(at(7, 0, 0), WEDNESDAY)).toBe("week");
  expect(bucket(at(6, 23, 59), WEDNESDAY)).toBe("earlier");
  expect(bucket(at(7, 9, 0), MONDAY)).toBe("today");
  expect(bucket(null, MONDAY)).toBe("none");
  const evening = at(7, 23, 58);
  expect(bucket(evening, at(7, 23, 59))).toBe("today");
  expect(bucket(evening, at(8, 0, 0))).toBe("yesterday");
});

test("a row shows the time today and the day with the time before; a group heading replaces the day it names", () => {
  expect(stamp(at(7, 4, 5), MONDAY)).toEqual({ day: null, time: "04:05" });
  expect(stamp(at(6, 22, 0), MONDAY)).toEqual({ day: "вчера", time: "22:00" });
  expect(stamp(at(6, 22, 0), MONDAY, true)).toEqual({ day: null, time: "22:00" });
  expect(stamp(at(7, 9, 30), WEDNESDAY)).toEqual({ day: "7 дек", time: "09:30" });
  expect(stamp(at(7, 9, 30), WEDNESDAY, true)).toEqual({ day: "пн", time: "09:30" });
  expect(stamp(at(28, 14, 32, 10), MONDAY, true)).toEqual({ day: "28 ноя", time: "14:32" });
  expect(stamp(at(5, 14, 32, 11, 2025), MONDAY)).toEqual({ day: "05.12.25", time: "14:32" });
  expect(exact(at(7, 4, 5), MONDAY)).toBe("сегодня в 04:05");
  expect(exact(at(6, 22, 0), MONDAY)).toBe("вчера в 22:00");
  expect(exact(at(28, 14, 32, 10), MONDAY)).toBe("28 ноября в 14:32");
  expect(exact(at(5, 14, 32, 11, 2025), MONDAY)).toBe("5 декабря 2025 г. в 14:32");
});

test("a thread's activity is its last answer, finished turn or failure; reading it and loading change nothing", () => {
  const parents = node("parents");
  const of = (changes: Partial<NodeThread>, attention: Partial<Attention> = {}) =>
    activity(parents, known([thread("thr_parents", changes)], [record("thr_parents", attention)]));
  expect(activity(node("site"), { status: "loading" })).toEqual({ state: "none" });
  expect(activity(parents, { status: "loading" })).toBeNull();
  expect(activity(parents, { status: "error" })).toBeNull();
  expect(activity(parents, known([]))).toEqual({ state: "unknown" });
  expect(of({})).toEqual({ state: "created", at: at(1), unread: false });
  expect(of({}, { resultAt: at(6, 22) })).toEqual({
    state: "answered",
    at: at(6, 22),
    unread: true,
  });
  expect(of({ lastReadAt: at(7, 1) }, { resultAt: at(6, 22), seenAt: at(6, 22) })).toEqual({
    state: "answered",
    at: at(6, 22),
    unread: false,
  });
  expect(of({ status: "error", latestAttentionAt: at(7, 3) }, { resultAt: at(6, 22) })).toEqual({
    state: "failed",
    at: at(7, 3),
    unread: true,
  });
  expect(
    of(
      { parentThreadId: null, latestAttentionAt: at(7, 2) },
      { resultAt: at(6, 22), quietAttentionAt: at(7, 2), seenAt: at(6, 22) },
    ),
  ).toEqual({ state: "silent", at: at(7, 2), unread: false });
  expect(of({ parentThreadId: null, latestAttentionAt: at(7, 2) })).toMatchObject({
    state: "silent",
    at: at(7, 2),
  });
  expect(of({ status: "active" }, { resultAt: at(6, 22) })).toEqual({
    state: "working",
    failed: false,
  });
  expect(of({ status: "active", hasPendingInteraction: true })).toEqual({ state: "waiting" });
  const agent = { workflows: 0, backgroundAgents: 1, backgroundCommands: 0, planMode: 0 };
  const broken = of({ status: "error", latestAttentionAt: at(7, 3), activity: agent });
  expect(broken).toEqual({ state: "working", failed: true });
  expect(activityWords(broken, MONDAY)).toBe(
    "Тред: последний ход завершился сбоем, фоновая работа ещё идёт",
  );
  expect(of({ activity: agent })).toEqual({ state: "working", failed: false });
  expect(of({ status: "error", activity: agent, hasPendingInteraction: true })).toEqual({
    state: "waiting",
  });
  for (const queuedWork of ["failed", "none"] as const) {
    const later = of({ latestAttentionAt: at(7, 2), queuedWork });
    expect(later).toEqual({ state: "last", at: at(7, 2), unread: false });
    expect(activityWords(later, MONDAY)).toBe("Тред: последняя активность сегодня в 02:00");
  }
  expect(of({ latestAttentionAt: at(7, 2) }, { resultAt: at(6, 22), seenAt: at(6, 22) })).toEqual({
    state: "last",
    at: at(7, 2),
    unread: false,
  });
  expect(of({ latestAttentionAt: at(6, 20) }, { resultAt: at(6, 22) })).toMatchObject({
    state: "answered",
    at: at(6, 22),
  });
  expect(activityWords(of({}, { resultAt: at(6, 22) }), MONDAY)).toBe(
    "Тред: последний ответ вчера в 22:00, не прочитано",
  );
  expect(activityWords(of({}), MONDAY)).toBe(
    "Тред: создан, ответов ещё не было, 1 декабря в 12:00",
  );
  expect(activityWords({ state: "none" }, MONDAY)).toBe("Треда нет");
  expect(changedWords({ ...parents, changedAt: at(7, 4, 5) }, MONDAY)).toBe(
    "Карточка изменена сегодня в 04:05",
  );
  expect(changedWords(parents, MONDAY)).toBe("Карточка: время изменения неизвестно");
});

test("the chronology lists every responsibility once, newest first in calendar groups, with no date for a node without one", () => {
  const threads = known(
    [
      thread("thr_root", { parentThreadId: null, latestAttentionAt: at(7, 1) }),
      thread("thr_life"),
      thread("thr_body", { status: "active" }),
      thread("thr_parents", { status: "active", hasPendingInteraction: true }),
      thread("thr_flat"),
      thread("thr_notes"),
      thread("thr_sauna", { status: "error", latestAttentionAt: at(6, 23, 59) }),
    ],
    [
      record("thr_life", { resultAt: at(7, 4) }),
      record("thr_flat", { resultAt: at(7, 4) }),
      record("thr_notes", { resultAt: at(2, 9) }),
    ],
  );
  const ix = new Index(board, MONDAY);
  const shape = (groups: ReturnType<typeof chronology>) =>
    groups.map((group) => [group.title, ...group.rows.map((row) => row.node.key)]);
  const byActivity = chronology(ix, UI, "activity", threads, MONDAY);
  expect(shape(byActivity)).toEqual([
    ["Сегодня", "parents", "fitness", "household", "flat", "everything"],
    ["Вчера", "sauna"],
    ["Раньше", "notes-app"],
    ["Без даты", "products", "site", "dinners"],
  ]);
  expect(byActivity[0]!.rows[0]).toMatchObject({ branch: ["Дом"], focus: true, at: MONDAY });
  expect(byActivity[2]!.rows[0]!.branch).toEqual(["Продукты"]);
  expect(byActivity.flatMap((group) => group.rows)).toHaveLength(10);

  const changed: Board = {
    ...board,
    nodes: board.nodes.map((item) => ({
      ...item,
      changedAt: { parents: at(7, 5), site: at(6, 8), flat: at(6, 8), sauna: at(3, 8) }[item.key],
    })),
  };
  const byChange = chronology(new Index(changed, WEDNESDAY), UI, "changed", threads, WEDNESDAY);
  expect(shape(byChange).slice(0, 2)).toEqual([
    ["На этой неделе", "parents"],
    ["Раньше", "flat", "site", "sauna"],
  ]);
  expect(byChange[2]!.title).toBe("Без даты");
  expect(byChange[2]!.rows).toHaveLength(6);

  const found = chronology(ix, { ...UI, query: "заме" }, "activity", threads, MONDAY);
  expect(shape(found)).toEqual([["Раньше", "notes-app"]]);
  const important = chronology(ix, { ...UI, important: true }, "activity", threads, MONDAY);
  expect(important.flatMap((group) => group.rows.map((row) => row.node.key))).toEqual([
    "parents",
    "dinners",
  ]);
});
