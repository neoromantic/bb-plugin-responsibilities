import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { needContract, type Submission } from "./needs";
import { NEED_TABLES, needsStore } from "./need-store";

const account = { threadId: "thr_studio", projectId: "proj_home" };
const report: Submission = {
  kind: "result",
  title: "Макет",
  summary: "На узком экране две колонки не помещаются.",
  details: "Ширина 320",
  files: [{ label: "Сравнение", path: "review/report.md" }],
  choices: {
    mode: "many",
    options: [
      { id: "phone", label: "Исправить на телефоне" },
      { id: "wide", label: "Проверить на ноутбуке" },
    ],
  },
};
const client = { experimental_caller: { kind: "client" } };
const target = { id: "post:thr_studio:layout", version: 1 };
const decision = { ...target, choice: { action: "select" as const, ids: ["wide", "phone"] } };

function example() {
  const db = new Database(":memory:");
  for (const sql of NEED_TABLES) db.run(sql);
  const actor = {
    id: account.threadId,
    projectId: account.projectId,
    title: "Мастерская",
    visibility: "visible",
    archivedAt: null as number | null,
    deletedAt: null,
    hasPendingInteraction: false,
  };
  const delivered: { threadId: string; input: { text: string }[]; mode: string }[] = [];
  const reads: object[] = [];
  const remote = {
    text: "Проверил",
    delivery: "queued",
    interactions: [] as { id: string; [key: string]: unknown }[],
  };
  const answered: object[] = [];
  const bb = {
    sdk: {
      threads: {
        list: async ({ threadIds }: { threadIds: string[] }) =>
          threadIds.map((id) => ({ ...actor, id })),
        storageLocation: async () => ({ hostId: "mac", storageRootPath: "/storage/studio" }),
        send: async (input: (typeof delivered)[number]) => {
          delivered.push(input);
          if (remote.delivery === "lost") throw new Error("Lost acknowledgement");
          return {
            ok: true,
            delivery: remote.delivery,
            queuedMessage: { id: "msg_queue" },
            messageSequence: 17,
          };
        },
        interactions: {
          list: async () => remote.interactions,
          get: async ({ interactionId }: { interactionId: string }) =>
            remote.interactions.find((q) => q.id === interactionId),
          resolve: async (input: object) => {
            answered.push(input);
            return { status: "resolved" };
          },
          respond: async (input: object) => {
            answered.push(input);
            return { status: "resolved" };
          },
        },
      },
      files: {
        read: async (input: object) => {
          reads.push(input);
          return { sizeBytes: remote.text.length, contentEncoding: "utf8", content: remote.text };
        },
      },
    },
    rpc: { experimental_invalidate() {} },
    log: { warn() {} },
  } as unknown as BbPluginApi;
  const load = () =>
    needsStore(bb, db as unknown as ReturnType<BbPluginApi["storage"]["database"]>, () => true);
  const store = load();
  const put = (version = 1, post = report, ctx = account) =>
    store.cli(["put", "layout", String(version), JSON.stringify(post)], ctx);
  return { actor, db, store, put, remote, delivered, answered, reads, load, ...store.handlers };
}

test("a thread owns its revisions; repeating a delivery preserves read state and the original file, stale edits lose", async () => {
  const { put, remote, reads, needFile, moveNeed, needs, store } = example();
  await put();
  expect(reads).toEqual([
    { hostId: "mac", rootPath: "/storage/studio", path: "/storage/studio/review/report.md" },
  ]);
  moveNeed({ ...target, move: "read" });
  remote.text = "Исправил";
  expect(await put()).toMatchObject({ read: true, version: 1 });
  expect(needFile({ ...target, index: 0 })).toEqual({ type: "text", content: "Проверил" });
  expect(needFile({ ...target, index: -1 }).content).toBe("Ширина 320");
  expect(JSON.stringify(needs())).not.toContain("Ширина 320");
  expect(JSON.stringify(needs())).not.toContain("report.md");
  await expect(put(2)).rejects.toThrow("needs changed");
  await expect(put(1, { ...report, summary: "Новая правка" })).rejects.toThrow(
    "Expected version 2",
  );
  expect(await put(2, { ...report, changed: "Шире поле имени" })).toMatchObject({
    read: false,
    version: 2,
  });
  expect(() => needFile({ ...target, index: 0 })).toThrow("изменилась");
  expect(() => moveNeed({ ...target, move: "read" })).toThrow("изменилась");
  expect(needFile({ ...target, version: 2, index: 0 }).content).toBe("Исправил");
  await expect(put()).rejects.toThrow("Expected version 3");
  await put(1, report, { ...account, threadId: "thr_other" });
  expect(needContract.needs.output.parse(needs()).cards).toHaveLength(2);
  expect(await store.cli(["list"], account)).toHaveLength(1);
  await expect(store.cli(["withdraw", "layout", "1"], account)).rejects.toThrow("Stale");
  await store.cli(["withdraw", "layout", "2"], account);
  expect(needs().cards.map((c) => c.threadId)).toEqual(["thr_other"]);
});

test("only a client can submit a supported selection; concurrent devices deliver once and track the queued receipt", async () => {
  const { put, delivered, answerNeed, needs, store } = example();
  await put();
  expect(() => answerNeed(decision, { experimental_caller: { kind: "plugin" } })).toThrow();
  await expect(
    answerNeed({ ...decision, choice: { action: "select", ids: ["phone", "phone"] } }, client),
  ).rejects.toThrow("Проверь");
  await expect(
    answerNeed({ ...target, choice: { action: "undo", confirm: true } }, client),
  ).rejects.toThrow("не предусмотрен");
  await Promise.all([answerNeed(decision, client), answerNeed(decision, client)]);
  expect(needs().cards[0]!.answer?.status).toBe("queued");
  expect(delivered).toHaveLength(1);
  expect(delivered[0]).toMatchObject({ threadId: "thr_studio", mode: "queue-if-active" });
  const text = delivered[0]!.input[0]!.text;
  expect(text).toContain('Решение пользователя (JSON) {"action":"select","ids":["wide","phone"]}');
  expect(text).toContain('"id":"phone","label":"Исправить на телефоне"');
  expect(text).toContain('"id":"wide","label":"Проверить на ноутбуке"');
  expect(text).not.toContain("Ширина 320");
  store.settled("msg_queue", "sent");
  await expect(answerNeed({ ...target, choice: { action: "decline" } }, client)).rejects.toThrow(
    "уже",
  );
  expect((await answerNeed(decision, client)).status).toBe("sent");
  expect(delivered).toHaveLength(1);
  const fix = {
    ...target,
    choice: { action: "correct" as const, revision: 1, text: "Только на телефоне." },
  };
  await Promise.all([answerNeed(fix, client), answerNeed(fix, client)]);
  expect(delivered).toHaveLength(2);
  expect(delivered[1]!.input[0]!.text).toContain("исправление");
  expect(delivered[1]!.input[0]!.text).not.toContain("Проверить на ноутбуке");
  await expect(answerNeed(decision, client)).rejects.toThrow("уже");
  store.settled("msg_queue", "sent");
  await put(2, { ...report, changed: "Готово", choices: undefined });
  expect(needs().cards[0]).toMatchObject({ answer: null, previous: { status: "sent" } });
  await expect(answerNeed(decision, client)).rejects.toThrow("изменилась");
});

test("a lost acknowledgement survives a reload; neither a retry nor a queued cancellation sends a second message", async () => {
  for (const state of ["lost", "queued"]) {
    const { put, remote, answerNeed, delivered, load, store } = example();
    remote.delivery = state;
    await put();
    await answerNeed(decision, client);
    if (state === "queued") store.settled("msg_queue", "cancelled");
    const saved = load();
    const attempt = await saved.handlers.answerNeed(decision, client);
    expect(attempt.status).toBe(state === "queued" ? "cancelled" : "uncertain");
    expect(attempt.text).toContain("Проверить на ноутбуке");
    expect(delivered).toHaveLength(1);
  }
});

test("pending native confirmations and archived owners stay in BB, no permission or credential payload in the feed", async () => {
  const { actor, remote, put, answerNeed, needPrompts, delivered } = example();
  await put();
  actor.hasPendingInteraction = true;
  remote.interactions = [
    {
      status: "pending",
      id: "a",
      createdAt: 1,
      payload: { kind: "approval", command: "internal" },
    },
    {
      status: "pending",
      id: "b",
      createdAt: 2,
      origin: { kind: "plugin", pluginId: "secrets" },
      payload: { kind: "plugin", title: "internal", data: { value: "internal" } },
    },
    {
      status: "pending",
      id: "c",
      createdAt: 3,
      payload: {
        kind: "user_question",
        questions: [
          { id: "color", multiSelect: false, allowFreeText: true, prompt: "Какой цвет?" },
        ],
      },
    },
    {
      status: "resolved",
      id: "d",
      createdAt: 4,
      payload: { kind: "user_question", questions: [{ prompt: "Уже решено?" }] },
    },
  ];
  const forms = await needPrompts({ ids: [actor.id] });
  expect(forms.map((p) => p.title)).toEqual([
    "Нужно подтверждение",
    "Запрос секрета",
    "Какой цвет?",
  ]);
  expect(JSON.stringify(forms)).not.toContain("internal");
  await expect(answerNeed(decision, client)).rejects.toThrow("форма");
  actor.hasPendingInteraction = false;
  actor.archivedAt = 1;
  await expect(answerNeed(decision, client)).rejects.toThrow("архиве");
  expect(delivered).toHaveLength(0);
});

test("submission rejects path traversal, over-sized files and attempts to write for someone else before publishing", async () => {
  const { put, remote, reads, needs, store } = example();
  for (const path of [
    "../other/notes.md",
    "/elsewhere.txt",
    "reports\\..\\keys.md",
    "a/.env.txt",
    "page.html",
  ]) {
    await expect(put(1, { ...report, files: [{ label: "Файл", path }] })).rejects.toThrow();
  }
  await expect(put(1, report, { ...account, projectId: "proj_other" })).rejects.toThrow(
    "different project",
  );
  await expect(store.cli(["list"], {})).rejects.toThrow("owner thread");
  expect(reads).toHaveLength(0);
  remote.text = "x".repeat(1048577);
  await expect(put()).rejects.toThrow("exceeds");
  expect(needs().cards).toEqual([]);
});

test("the originating BB form receives selected values once, including Codex and grouped questions, never requests for permission or secrets", async () => {
  const { actor, remote, answered, delivered, needPrompts, answerPrompt } = example();
  actor.hasPendingInteraction = true;
  const common = { threadId: actor.id, createdAt: 1, status: "pending" };
  const topic = {
    id: "topic",
    prompt: "Какой раздел?",
    multiSelect: false,
    allowFreeText: true,
    options: [
      { value: "books", label: "Книги" },
      { value: "audio", label: "Подкасты" },
    ],
  };
  const plugin = (id: string, pluginId: string, rendererId: string, questions: object[]) => ({
    ...common,
    id,
    origin: { kind: "plugin", pluginId, rendererId },
    payload: { kind: "plugin", data: { questions } },
  });
  remote.interactions = [
    { ...common, id: "native", payload: { kind: "user_question", questions: [topic] } },
    plugin("async", "provider-codex", "async-question", [
      { title: topic.prompt, options: ["Книги", "Подкасты"] },
    ]),
    plugin("combined", "ask-user-question", "ask-user-question", [
      topic,
      { ...topic, id: "media", multiSelect: true },
    ]),
    plugin("protected", "provider-codex", "async-question", [
      { title: "Введи пароль для продолжения" },
    ]),
    plugin("unknown", "other", "async-question", [{ title: topic.prompt }]),
    { ...common, id: "command", payload: { kind: "approval", kindOfApproval: "command" } },
    {
      ...common,
      id: "expired",
      expiresAt: 100,
      payload: { kind: "user_question", questions: [topic] },
    },
    {
      ...common,
      id: "closed",
      status: "resolved",
      payload: { kind: "user_question", questions: [topic] },
    },
  ];
  const prompts = await needPrompts({ ids: [actor.id] });
  expect(prompts.filter((p) => p.questions).map((p) => p.id)).toEqual([
    "native",
    "async",
    "combined",
  ]);
  expect(JSON.stringify(prompts)).not.toContain("Введи пароль");
  const input = { id: "native", threadId: actor.id, version: 1, answers: [{ selected: [1] }] };
  for (const id of ["command", "protected", "unknown", "expired", "closed", "combined"])
    await expect(answerPrompt({ ...input, id }, client)).rejects.toThrow();
  for (const invalid of [
    { selected: [1, 0] },
    { selected: [0], freeText: "Иное" },
    { selected: [9] },
    { selected: [] },
  ])
    await expect(answerPrompt({ ...input, answers: [invalid] }, client)).rejects.toThrow();
  await expect(answerPrompt({ ...input, version: 2 }, client)).rejects.toThrow();
  await expect(answerPrompt(input, { experimental_caller: { kind: "plugin" } })).rejects.toThrow();
  expect(answered).toHaveLength(0);
  const race = await Promise.allSettled([answerPrompt(input, client), answerPrompt(input, client)]);
  expect(race.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  await answerPrompt({ ...input, id: "async" }, client);
  await answerPrompt(
    {
      ...input,
      id: "combined",
      answers: [
        { selected: [], freeText: "Кино" },
        { selected: [0, 1], freeText: "И журналы" },
      ],
    },
    client,
  );
  expect(answered).toEqual([
    {
      threadId: actor.id,
      interactionId: "native",
      resolution: { kind: "user_answer", answers: { topic: { selected: ["audio"] } } },
    },
    {
      threadId: actor.id,
      interactionId: "async",
      value: { answers: { "question-1": { selected: ["option-2"] } } },
    },
    {
      threadId: actor.id,
      interactionId: "combined",
      value: {
        answers: {
          topic: { selected: [], freeText: "Кино" },
          media: { selected: ["books", "audio"], freeText: "И журналы" },
        },
      },
    },
  ]);
  expect(delivered).toEqual([]);
});

test("undo needs a concrete applied change and confirmation, and cannot be requested after the owner archives", async () => {
  const { actor, put, answerNeed, delivered } = example();
  const undo = {
    action: "Вернуть поля",
    condition: "Копия не изменилась",
    proof: "Сохранён исходный макет",
  };
  await expect(put(1, { ...report, undo })).rejects.toThrow("applied");
  const answer = { ...target, choice: { action: "undo" as const, confirm: true as const } };
  expect(
    needContract.answerNeed.input.safeParse({ ...target, choice: { action: "undo" } }).success,
  ).toBe(false);
  await put(1, { ...report, undo, applied: "Поля уменьшены" });
  actor.archivedAt = 1;
  await expect(answerNeed(answer, client)).rejects.toThrow("архиве");
  actor.archivedAt = null;
  await answerNeed(answer, client);
  expect(delivered).toHaveLength(1);
  expect(delivered[0]!.input[0]!.text).toContain('"condition":"Копия не изменилась"');
  expect(delivered[0]!.input[0]!.text).not.toContain("Исправить на телефоне");
});
