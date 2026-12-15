import { expect, test } from "bun:test";
import { DAY } from "./board";
import { instruction, needQueue, readButton, searchNeeds } from "./need-queue";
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
    receipts: [],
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
  expect(list.open.slice(0, 4).map((entry) => readButton(entry, false))).toEqual([
    null,
    null,
    null,
    "primary",
  ]);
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

test("private batches put an available choice and an applied result before reports, incomplete checks and bookmarks without asking for attention", () => {
  const saved = { ...card, private: true, backlog: true };
  const feed: Feed = {
    receipts: [],
    cards: [
      {
        ...saved,
        id: "reference",
        kind: "bookmark",
        links: [{ label: "List", url: "https://example.org" }],
        at: now,
      },
      {
        ...saved,
        id: "incomplete",
        kind: "notice",
        remaining: "Delivery was not tested.",
        at: now - 1,
      },
      { ...saved, id: "later-report", at: now - 2 },
      { ...saved, id: "earlier-report", at: now - 3 },
      {
        ...saved,
        id: "applied",
        applied: "Added a shelf.",
        remaining: "Labels still need a check.",
        at: now - 4,
      },
      {
        ...saved,
        id: "optional",
        kind: "initiative",
        choices: { mode: "one", options: [{ id: "draft", label: "Prepare a draft" }] },
        at: now - 5,
      },
      { ...card, id: "ranked", assessed: true, backlog: true, priority: 1.2 },
      { ...card, id: "low", kind: "notice", assessed: true, backlog: true, priority: 0.9 },
      { ...card, id: "question", kind: "question" },
    ],
    marks: [],
    issue: null,
  };
  const queue = needQueue(null, [thread], [], feed, now);
  expect(queue.open.map((item) => item.id)).toEqual([
    "question",
    "ranked",
    "optional",
    "applied",
    "later-report",
    "earlier-report",
    "incomplete",
    "low",
    "reference",
  ]);
  expect(queue.count).toBe(1);
  expect(queue.open.filter((item) => item.band === "waits").map((item) => item.id)).toEqual([
    "question",
  ]);
  const archived = needQueue(null, [{ ...thread, isArchived: true }], [], feed, now);
  expect(
    archived.open
      .filter((item) => item.id === "optional" || item.id === "applied")
      .map((item) => item.id),
  ).toEqual(["applied", "optional"]);
  expect(archived.count).toBe(0);
});

test("snooze and read apply to just one version; an archived owner keeps a snapshot, never an action or a stale inferred ask", () => {
  const feed: Feed = {
    receipts: [
      { id: card.id, version: 1, recipient: thread.id, revision: 0, status: "sent", at: now },
    ],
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
  const message = instruction(live.later[0]!, thread.id, "Проверь график.");
  expect(message.choice).toMatchObject({ action: "instruct", revision: 1 });
  expect(JSON.parse(JSON.stringify(message))).toStrictEqual(message);
  expect(Object.keys(message.choice)).not.toContain("source");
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
  expect(updated.open[1]?.receipt).toBeUndefined();
  const archived = needQueue(null, [{ ...thread, isArchived: true }], [], feed, now + 1001);
  expect(archived.done).toHaveLength(0);
  expect(archived.open).toHaveLength(1);
  expect(archived.open[0]).toMatchObject({ available: false, id: card.id });
  const answer = { at: now, revision: 0, text: "Проверить места." };
  const replies: Feed = {
    ...feed,
    cards: [
      { ...card, answer: { ...answer, status: "uncertain" } },
      { ...card, id: "sent", answer: { ...answer, status: "sent" } },
    ],
    marks: [{ id: card.id, read: true, version: 1, until: null }],
  };
  expect(needQueue(null, [thread], [], replies, now).done).toHaveLength(2);
  const restored = needQueue(null, [thread], [], { ...replies, marks: [] }, now);
  expect(restored.done.map((i) => i.id)).toEqual(["sent"]);
  expect(readButton(restored.open[0]!, false)).toBe("secondary");
  expect(readButton(restored.done[0]!, false)).toBeNull();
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
    { cards: [], marks: [], receipts: [], issue: null },
    now,
  );
  expect(list.open.map((i) => i.id).sort()).toEqual([
    "stalled:offline",
    "stalled:queue",
    "stalled:thr_books",
  ]);
});

test("search finds the live version by the source caption, handle and post ID across all sections without moving it", () => {
  const post = {
    ...card,
    version: 2,
    links: [
      { label: "Обзор", url: "https://example.org/view?item=7" },
      { label: "Пост Лёвы Снежного", url: "https://x.com/snow_lab/status/123456789?s=12" },
    ],
  };
  const twin = {
    ...card,
    id: "shelf",
    links: [{ label: "Соседняя библиотека", url: "https://example.org/view?item=8" }],
  };
  const open = {
    ...card,
    id: "plan",
    title: "Новая полка",
    links: [{ label: "Полка", url: "https://example.org/plan" }],
  };
  const feed: Feed = {
    cards: [post, twin, open],
    marks: [
      { id: post.id, version: 2, read: true, until: null },
      { id: twin.id, version: 1, read: false, until: now + 10000 },
    ],
    receipts: [],
    issue: null,
  };
  const queue = needQueue(null, [thread], [], feed, now);
  const before = JSON.stringify(queue);
  const hits = (query: string) => searchNeeds(queue, query, now);
  for (const query of [
    "СНЕЖ",
    "левы читального",
    "@snow_lab",
    "https://mobile.twitter.com/other/status/123456789?s=34&t=abc",
    "x.com/i/web/status/123456789",
    "https://x.com/snow_lab/status/123456789/photo/1",
  ]) {
    expect(hits(query)).toMatchObject([{ item: { id: post.id, section: "done", version: 2 } }]);
  }
  expect(hits("снеж")[0]?.link).toEqual(post.links[1]);
  expect(hits("зал").map((h) => h.item.section)).toEqual(["later", "done"]);
  expect(hits("новая").map((h) => h.item.section)).toEqual(["open"]);
  expect(hits("https://example.org/view?item=8").map((h) => h.item.id)).toEqual(["shelf"]);
  for (const query of [
    "https://x.com.example.org/a/status/123456789",
    "https://x.com/u/status/12345678",
    "https://example.org/view?item=9",
    "https://example.org/view",
    "https://",
    "неизвестный",
    "л",
    "",
  ])
    expect(hits(query)).toHaveLength(0);
  expect(JSON.stringify(queue)).toBe(before);
  const empty = needQueue(null, [thread], [], { ...feed, cards: [post, twin] }, now);
  expect(empty.open).toHaveLength(0);
  expect(searchNeeds(empty, "СНЕЖН", now)[0]?.item.section).toBe("done");
  const newer = needQueue(
    null,
    [thread],
    [],
    { ...feed, cards: [{ ...post, version: 3, changed: "Уточнение" }] },
    now,
  );
  expect(searchNeeds(newer, "снеж", now)[0]?.item).toMatchObject({ version: 3, section: "open" });
});

test("search drops revoked, inaccessible and expired sources and never searches protected BB form values", () => {
  const feed: Feed = {
    cards: [{ ...card, expiresAt: now + 10, private: true }],
    marks: [],
    receipts: [],
    issue: null,
  };
  const query = "читальн";
  const live = needQueue(null, [thread], [], feed, now);
  expect(searchNeeds(live, query, now)).toHaveLength(1);
  expect(searchNeeds(live, query, now + 10)).toHaveLength(0);
  for (const list of [
    [],
    [{ ...thread, isHidden: true }],
    [{ ...thread, isArchived: true }],
    [{ ...thread, hasPendingInteraction: true }],
  ]) {
    const unavailable = needQueue(null, list, [{ ...form, text: "Приватное значение" }], feed, now);
    expect(searchNeeds(unavailable, query, now)).toHaveLength(0);
    expect(searchNeeds(unavailable, "приватное", now)).toHaveLength(0);
  }
  expect(
    searchNeeds(needQueue(null, [thread], [], { ...feed, cards: [] }, now), query, now),
  ).toHaveLength(0);
});
