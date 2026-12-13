import { expect, test } from "bun:test";
import { DAY } from "./board";
import { needQueue } from "./need-queue";
import type { Card, Feed, Prompt } from "./needs";

const now = Date.parse("2026-09-17T07:00:00Z");
const thread = {
  id: "thr_books",
  displayTitle: "Библиотека",
  status: "idle",
  runtimeStatus: "idle",
  hasPendingInteraction: false,
  isArchived: false,
  isHidden: false,
  queuedWork: "none",
  latestAttentionAt: now - DAY,
} as const;
const card: Card = {
  id: "post:thr_books:books",
  threadId: thread.id,
  source: thread.displayTitle,
  kind: "result",
  title: "Книги для читального зала",
  summary: "На полках осталось три места.",
  lead: "summary",
  priority: 1,
  at: now - DAY,
  version: 1,
  files: [],
  details: false,
  automatic: false,
  answer: null,
  previous: null,
  assessed: false,
};
const reviews = { today: { done: false, focusCandidates: [], toAssess: [] }, due: [], rhythms: [] };
const form: Prompt = {
  id: "int_visit",
  threadId: thread.id,
  title: "Открыть зал?",
  text: "",
  at: now - 1000,
  expires: now + 120_000,
  questions: null,
};

test("a live form and a blocked decision stay above the daily review, optional results and a hundred high-scoring old posts", () => {
  const backlog = Array.from({ length: 100 }, (_, i) => ({
    ...card,
    id: `old-${i}`,
    kind: "question" as const,
    backlog: true,
    priority: 3,
    at: now,
  }));
  const feed: Feed = {
    cards: [
      ...backlog,
      card,
      { ...card, id: "urgent", priority: 2.95, assessed: true },
      { ...card, id: "wait", kind: "question", threadId: "thr_desk", priority: 2.2 },
    ],
    marks: [],
    issue: null,
  };
  const live = [
    { ...thread, hasPendingInteraction: true },
    { ...thread, id: "thr_desk" },
  ];
  const list = needQueue(reviews, live, [form], feed, now);
  expect(list.open).toHaveLength(105);
  expect(list.open.slice(0, 5).map((i) => i.id)).toEqual([
    "bb:int_visit",
    "wait",
    "review:day",
    "urgent",
    card.id,
  ]);
  expect(list.count).toBe(3);
  expect(list.open[3]).toMatchObject({ kind: "post", available: false });
  const later = needQueue(
    reviews,
    live,
    [form],
    { ...feed, marks: [{ id: "bb:int_visit", version: form.at, read: false, until: now + 1000 }] },
    now,
  );
  expect(later.open[0]!.id).toBe("wait");
  expect(later.count).toBe(2);
  expect(later.later.map((i) => i.id)).toEqual(["bb:int_visit"]);
  expect(needQueue(null, [thread], [form], feed, now).open.some((i) => i.kind === "prompt")).toBe(
    false,
  );
  expect(
    needQueue(null, live, [form], feed, now + 120_001).open.some((i) => i.kind === "prompt"),
  ).toBe(false);
});

test("snooze and read apply to just one version; an archived owner keeps a snapshot, never an action or a stale inferred ask", () => {
  const feed: Feed = {
    cards: [
      card,
      { ...card, id: "auto", automatic: true, kind: "question" },
      { ...card, id: "closed", expiresAt: now },
    ],
    marks: [
      { id: card.id, read: false, version: 1, until: now + 1000 },
      { id: "auto", read: true, version: 1, until: null },
    ],
    issue: null,
  };
  const live = needQueue(null, [thread], [], feed, now);
  expect(live.open).toHaveLength(0);
  expect(live.later.map((i) => i.id)).toEqual([card.id]);
  expect(live.done.map((i) => i.id)).toEqual(["auto"]);
  expect(needQueue(null, [thread], [], feed, now + 1000).open[0]?.id).toBe(card.id);
  const updated = needQueue(
    null,
    [thread],
    [],
    { ...feed, cards: feed.cards.map((c) => ({ ...c, version: 2 })) },
    now,
  );
  expect(updated.open.map((i) => i.id)).toEqual(["auto", card.id]);
  expect(updated.open.map((i) => i.title)).toEqual([card.summary, card.title]);
  const archived = needQueue(null, [{ ...thread, isArchived: true }], [], feed, now + 1001);
  expect(archived.done).toHaveLength(0);
  expect(archived.open).toHaveLength(1);
  expect(archived.open[0]).toMatchObject({ available: false, id: card.id });
});

test("show a persistent failed turn or queue and a disconnected host while a recent retry, hidden helper and old error stay out", () => {
  const failed = { ...thread, status: "error" as const };
  const list = needQueue(
    null,
    [
      failed,
      { ...thread, id: "queue", queuedWork: "failed" },
      { ...thread, id: "offline", runtimeStatus: "waiting-for-host", queuedWork: "waiting" },
      { ...failed, id: "hidden", isHidden: true },
      { ...failed, id: "recovering", latestAttentionAt: now - 60_000 },
      { ...failed, id: "retry", queuedWork: "waiting" },
      { ...failed, id: "old", latestAttentionAt: now - 8 * DAY },
    ],
    [],
    { cards: [], marks: [], issue: null },
    now,
  );
  expect(list.open.map((i) => i.id).sort()).toEqual([
    "stalled:offline",
    "stalled:queue",
    "stalled:thr_books",
  ]);
});
