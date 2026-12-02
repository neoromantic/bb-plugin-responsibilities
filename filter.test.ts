import { expect, test } from "bun:test";
import { isWorking } from "./attention";
import type { Attention } from "./attention";
import { FILTERS, groupsWith, needsYou, visibleThreads } from "./filter";

type Thread = Parameters<typeof visibleThreads>[1][number];
const idle = { workflows: 0, backgroundAgents: 0, backgroundCommands: 0, planMode: 0, goals: 0 };
const thread = (id: string, parentThreadId: string | null, more: Partial<Thread> = {}) =>
  ({
    id,
    parentThreadId,
    sectionId: "sec",
    projectId: "proj",
    isHidden: false,
    isPinned: false,
    createdAt: 1,
    status: "idle",
    activity: idle,
    hasPendingInteraction: false,
    queuedWork: "none",
    isUnread: false,
    lastReadAt: 10,
    latestAttentionAt: 5,
    indicator: "none",
    ...more,
  }) satisfies Thread;

test("working means a running turn or live work, never a thread waiting for the user", () => {
  expect(isWorking(thread("a", null, { status: "active" }))).toBe(true);
  expect(isWorking(thread("a", null, { activity: { ...idle, backgroundAgents: 1 } }))).toBe(true);
  expect(isWorking(thread("a", null, { activity: { ...idle, goals: 1, planMode: 1 } }))).toBe(
    false,
  );
  expect(isWorking(thread("a", null, { status: "active", hasPendingInteraction: true }))).toBe(
    false,
  );
});

test("needs you: a question, a failure, a failed queued message or an unread result", () => {
  expect(needsYou(thread("a", null, { hasPendingInteraction: true }), undefined)).toBe(true);
  expect(needsYou(thread("a", null, { status: "error" }), undefined)).toBe(true);
  expect(needsYou(thread("a", null, { queuedWork: "failed" }), undefined)).toBe(true);
  expect(
    needsYou(thread("a", "p"), {
      threadId: "a",
      resultAt: 20,
      quietAttentionAt: null,
      seenAt: null,
      recentHiddenAt: null,
    }),
  ).toBe(true);
  expect(
    needsYou(thread("a", "p"), {
      threadId: "a",
      resultAt: 20,
      quietAttentionAt: null,
      seenAt: 20,
      recentHiddenAt: null,
    }),
  ).toBe(false);
});

const HOUR = 3_600_000;
const recent = { now: 100 * HOUR, hours: 48, minimum: 14 };

const tree = [
  thread("root", null),
  thread("mgr", "root"),
  thread("worker", "mgr", { status: "active" }),
  thread("done", "mgr"),
  thread("other", null, { sectionId: "later", projectId: "proj2" }),
];

test("REPRO: a match keeps its ancestors and drops its siblings", () => {
  expect(visibleThreads("working", tree, new Map(), new Set(), null, recent)).toEqual(
    new Set(["worker", "mgr", "root"]),
  );
});

test("the open thread stays visible with its ancestors", () => {
  expect(visibleThreads("working", tree, new Map(), new Set(), "other", recent)).toEqual(
    new Set(["worker", "mgr", "root", "other"]),
  );
});

test("quiet is neither working nor needing you; managers come from the managers list", () => {
  expect(visibleThreads("quiet", tree, new Map(), new Set(), null, recent)).toEqual(
    new Set(["root", "mgr", "done", "other"]),
  );
  expect(visibleThreads("managers", tree, new Map(), new Set(["mgr"]), null, recent)).toEqual(
    new Set(["mgr", "root"]),
  );
});

test("all keeps everything; hidden helper threads never match", () => {
  expect(visibleThreads("all", tree, new Map(), new Set(), null, recent)).toBeNull();
  expect(
    visibleThreads(
      "working",
      [thread("h", null, { isHidden: true, status: "active" })],
      new Map(),
      new Set(),
      null,
      recent,
    ),
  ).toEqual(new Set());
});

test("REPRO: a collapsed section or project without a kept thread is told by data, not by its rows", () => {
  const visible = new Set(["worker", "mgr", "root"]);
  expect(groupsWith(visible, tree, "sectionId")).toEqual(new Set(["sec"]));
  expect(groupsWith(visible, tree, "projectId")).toEqual(new Set(["proj"]));
});

const aged = (hoursAgo: number[]) =>
  hoursAgo.map((ago, index) =>
    thread(`t${index}`, null, { latestAttentionAt: recent.now - ago * HOUR }),
  );

test("recent keeps every thread active within the window, beyond the minimum", () => {
  const threads = aged([1, 2, 3, 47, 60]);
  expect(
    visibleThreads("recent", threads, new Map(), new Set(), null, { ...recent, minimum: 2 }),
  ).toEqual(new Set(["t0", "t1", "t2", "t3"]));
});

test("recent tops a short window up with the latest older threads, or shows all there are", () => {
  const threads = aged([90, 1, 70, 50, 80]);
  expect(
    visibleThreads("recent", threads, new Map(), new Set(), null, { ...recent, minimum: 3 }),
  ).toEqual(new Set(["t1", "t3", "t2"]));
  expect(
    visibleThreads("recent", aged([90, 70, 50]), new Map(), new Set(), null, {
      ...recent,
      minimum: 2,
    }),
  ).toEqual(new Set(["t2", "t1"]));
  expect(visibleThreads("recent", threads, new Map(), new Set(), null, recent)?.size).toBe(5);
});

test("a running thread is recent however old its last attention; ancestors and the open thread stay", () => {
  const threads = [
    ...aged([60, 70]),
    thread("run", "t1", { status: "active", latestAttentionAt: 0 }),
  ];
  expect(
    visibleThreads("recent", threads, new Map(), new Set(), "t0", { ...recent, minimum: 0 }),
  ).toEqual(new Set(["run", "t1", "t0"]));
});

test("REPRO: no filter hides, matches or counts a pinned thread or its descendants", () => {
  const threads = [
    thread("pin", null, { isPinned: true, status: "active", latestAttentionAt: recent.now }),
    thread("pinChild", "pin", { hasPendingInteraction: true, latestAttentionAt: recent.now }),
    ...aged([90, 80]),
  ];
  for (const { id } of FILTERS.slice(1)) {
    const visible = visibleThreads(id, threads, new Map(), new Set(["pin"]), "pinChild", recent);
    expect([visible?.has("pin"), visible?.has("pinChild")]).toEqual([false, false]);
  }
  expect(
    visibleThreads("recent", threads, new Map(), new Set(), null, { ...recent, minimum: 1 }),
  ).toEqual(new Set(["t1"]));
});

const record = (threadId: string, more: Partial<Attention>) =>
  [
    threadId,
    {
      threadId,
      resultAt: null,
      quietAttentionAt: null,
      seenAt: null,
      recentHiddenAt: null,
      ...more,
    },
  ] as const;

test("REPRO: a thread hidden from Recent leaves it, open or not, and its place goes to the next one", () => {
  const threads = aged([1, 2, 70, 80]);
  const attention = new Map([record("t0", { recentHiddenAt: recent.now })]);
  const minimum = { ...recent, minimum: 2 };
  expect(visibleThreads("recent", threads, attention, new Set(), "t0", minimum)).toEqual(
    new Set(["t1", "t2"]),
  );
  expect(visibleThreads("working", threads, attention, new Set(), "t0", minimum)).toEqual(
    new Set(["t0"]),
  );
});

test("Recent returns an active descendant and its context while keeping the rest of the hidden branch out", () => {
  const branch = [
    thread("root", null, { latestAttentionAt: recent.now }),
    thread("child", "root", { latestAttentionAt: recent.now }),
    thread("grand", "child", { latestAttentionAt: recent.now }),
    thread("sibling", "root", { latestAttentionAt: recent.now }),
  ];
  const attention = new Map(branch.map(({ id }) => record(id, { recentHiddenAt: recent.now })));
  const settings = { ...recent, minimum: 0 };
  expect(visibleThreads("recent", branch, attention, new Set(), "grand", settings)).toEqual(
    new Set(),
  );
  attention.delete("grand");
  expect(visibleThreads("recent", branch, attention, new Set(), null, settings)).toEqual(
    new Set(["root", "child", "grand"]),
  );
  branch.push(thread("new", "root", { latestAttentionAt: recent.now }));
  expect(visibleThreads("recent", branch, attention, new Set(), null, settings)).toEqual(
    new Set(["root", "child", "grand", "new"]),
  );
});

test("a subthread's latest result counts as activity for Recent", () => {
  const threads = [...aged([90, 80]), thread("sub", "t0", { latestAttentionAt: 0 })];
  const attention = new Map([record("sub", { resultAt: recent.now - HOUR })]);
  expect(
    visibleThreads("recent", threads, attention, new Set(), null, { ...recent, minimum: 0 }),
  ).toEqual(new Set(["sub", "t0"]));
});
