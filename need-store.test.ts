import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { candidate } from "./need-model";
import { needContract, type Instruction, type Submission } from "./needs";
import { startOfDay } from "./nodes";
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
  db.run("CREATE TABLE attention (thread_id TEXT, result_at INTEGER, seen_at INTEGER)");
  const actor = {
    id: account.threadId,
    projectId: account.projectId,
    title: "Мастерская",
    visibility: "visible" as const,
    titleFallback: "Мастерская",
    archivedAt: null as number | null,
    deletedAt: null,
    hasPendingInteraction: false,
    status: "idle",
    runtime: { displayStatus: "idle" },
    queuedWork: "none",
    latestAttentionAt: Date.now() - 3_600_000,
  };
  const delivered: { threadId: string; input: { text: string }[]; mode: string }[] = [];
  const reads: object[] = [];
  const remote = {
    text: "Проверил",
    output: "",
    requests: 0,
    delivery: "queued",
    interactions: [] as { id: string; [key: string]: unknown }[],
  };
  const answered: object[] = [];
  const bb = {
    sdk: {
      threads: {
        list: async ({ threadIds }: { threadIds: string[] }) =>
          threadIds.map((id) => ({ ...actor, id })),
        output: async () => {
          remote.requests++;
          return { output: remote.output };
        },
        storageLocation: async () => ({ hostId: "mac", storageRootPath: "/storage/studio" }),
        send: async (input: (typeof delivered)[number]) => {
          delivered.push(input);
          if (remote.delivery === "lost") throw new Error("Lost acknowledgement");
          return {
            ok: true,
            delivery: remote.delivery,
            queuedMessage: { id: "msg_" + delivered.length },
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
  const book = {
    root: "thr_life",
    owners: [
      { ...actor, id: "thr_life", title: "Жизнь целиком" },
      { ...actor, id: "thr_old", archivedAt: 1 },
    ],
    reviews: {
      today: { done: true, focusCandidates: [], toAssess: [] },
      due: [{ id: "week" as const, about: "Обзор недели" }],
      rhythms: [{ id: "week", about: "Обзор недели", next: "2026-11-02", last: null }],
    },
  };
  const load = () =>
    needsStore(
      bb,
      db as unknown as ReturnType<BbPluginApi["storage"]["database"]>,
      () => true,
      async () => book,
    );
  const store = load();
  const put = (version = 1, post = report, ctx = account) =>
    store.cli(["put", "layout", String(version), JSON.stringify(post)], ctx);
  return {
    actor,
    book,
    db,
    store,
    put,
    remote,
    delivered,
    answered,
    reads,
    load,
    ...store.handlers,
  };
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
  expect(JSON.stringify(await needs())).not.toContain("Ширина 320");
  expect(JSON.stringify(await needs())).not.toContain("report.md");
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
  expect(needContract.needs.output.parse(await needs()).cards).toHaveLength(2);
  expect(await store.cli(["list"], account)).toHaveLength(1);
  await expect(store.cli(["withdraw", "layout", "1"], account)).rejects.toThrow("Stale");
  await store.cli(["withdraw", "layout", "2"], account);
  expect((await needs()).cards.map((c) => c.threadId)).toEqual(["thr_other"]);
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
  expect((await needs()).cards[0]!.answer?.status).toBe("queued");
  expect(delivered).toHaveLength(1);
  expect(delivered[0]).toMatchObject({ threadId: "thr_studio", mode: "queue-if-active" });
  const text = delivered[0]!.input[0]!.text;
  expect(text).toContain('Решение пользователя (JSON) {"action":"select","ids":["wide","phone"]}');
  expect(text).toContain('"id":"phone","label":"Исправить на телефоне"');
  expect(text).toContain('"id":"wide","label":"Проверить на ноутбуке"');
  expect(text).not.toContain("Ширина 320");
  store.settled("another", "sent");
  await expect(answerNeed({ ...target, choice: { action: "decline" } }, client)).rejects.toThrow(
    "уже",
  );
  expect((await answerNeed(decision, client)).status).toBe("queued");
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
  store.settled("msg_1", "sent");
  store.settled("msg_1", "sent");
  store.settled("msg_1", "cancelled");
  expect((await needs()).cards[0]!.answer).toMatchObject({
    text: fix.choice.text,
    revision: 1,
    status: "queued",
  });
  await put(2, { ...report, changed: "Готово", choices: undefined });
  store.settled("msg_2", "sent");
  expect((await needs()).cards[0]).toMatchObject({ answer: null, previous: { status: "sent" } });
  await expect(answerNeed(decision, client)).rejects.toThrow("изменилась");
  await answerNeed({ ...target, version: 2, choice: { action: "reply", text: "Спасибо" } }, client);
  await store.cli(["withdraw", "layout", "2"], account);
  store.settled("msg_3", "sent");
  expect((await needs()).cards).toHaveLength(0);
  await put(3, { ...report, changed: "Истёк срок", expiresAt: Date.now() - 1 });
  await expect(answerNeed({ ...decision, version: 3 }, client)).rejects.toThrow("истёк");
  expect(delivered).toHaveLength(3);
});

test("a lost acknowledgement survives a reload; neither a retry nor a queued cancellation sends a second message", async () => {
  for (const state of ["lost", "queued"]) {
    const { put, remote, answerNeed, delivered, load, store } = example();
    remote.delivery = state;
    await put();
    await answerNeed(decision, client);
    if (state === "queued") {
      store.settled("msg_1", "cancelled");
      store.settled("msg_1", "sent");
    }
    const saved = load();
    const attempt = await saved.handlers.answerNeed(decision, client);
    expect(attempt.status).toBe(state === "queued" ? "cancelled" : "uncertain");
    expect(attempt.text).toContain("Проверить на ноутбуке");
    expect(delivered).toHaveLength(1);
    const request = { ...target, choice: note };
    await saved.handlers.answerNeed(request, client);
    const again = { ...target, choice: { ...note, revision: 1 } };
    if (state === "lost") {
      expect((await load().handlers.answerNeed(again, client)).status).toBe("uncertain");
      const choice = { ...again.choice, text: "Уточни размеры." };
      await expect(saved.handlers.answerNeed({ ...target, choice }, client)).rejects.toThrow("уже");
      expect(delivered).toHaveLength(2);
      remote.delivery = "sent";
      await saved.handlers.answerNeed({ ...target, choice: { ...choice, checked: true } }, client);
    } else {
      saved.settled("msg_2", "cancelled");
      await saved.handlers.answerNeed(again, client);
      saved.settled("msg_2", "sent");
      expect((await saved.handlers.needs()).receipts[0]?.status).toBe("queued");
    }
    expect(delivered).toHaveLength(3);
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

const note: Instruction = {
  action: "instruct",
  recipient: account.threadId,
  redirected: false,
  revision: 0,
  text: "Проверь на планшете.",
};

test("an instruction is separate from the decision, seen and snooze, even on a bookmark and before the first receipt settles", async () => {
  const bookmark: Submission = {
    kind: "bookmark",
    title: "Личная ссылка",
    summary: "Сохранить",
    links: [{ url: "https://example.org/", label: "Открыть" }],
  };
  for (const post of [
    bookmark,
    report,
    { ...report, kind: "notice" as const, choices: undefined },
  ]) {
    const { put, delivered, needAddress, answerNeed, needs, moveNeed, store } = example();
    await put(1, post);
    moveNeed({ ...target, move: post.kind === "bookmark" ? "read" : Date.now() + 120000 });
    const marks = (await needs()).marks;
    const request = { ...target, choice: note };
    expect(() => needAddress(target, { experimental_caller: { kind: "plugin" } })).toThrow();
    expect((await needAddress(target, client)).direct?.id).toBe(account.threadId);
    await expect(
      answerNeed({ ...target, choice: { ...note, recipient: "thr_wrong" } }, client),
    ).rejects.toThrow("Адресат");
    await Promise.all([answerNeed(request, client), answerNeed(request, client)]);
    await answerNeed({ ...target, choice: { ...note, revision: 1 } }, client);
    expect(delivered).toHaveLength(1);
    const text = delivered[0]!.input[0]!.text;
    expect(text).toContain(note.text);
    expect(text).not.toContain(post.title);
    expect(text).not.toMatch(/https:|select|undo|Проверить на ноутбуке|отклоняю/i);
    const fix = { ...target, choice: { ...note, revision: 1, text: "Только размеры" } };
    await answerNeed(fix, client);
    store.settled("msg_1", "sent");
    expect((await needs()).receipts).toMatchObject([
      { id: target.id, revision: 1, status: "queued" },
    ]);
    expect((await needs()).marks).toEqual(marks);
    expect((await needs()).cards[0]!.answer).toBeNull();
    await put(2, { ...post, changed: "Новая версия" });
    store.settled("msg_2", "sent");
    await expect(answerNeed(fix, client)).rejects.toThrow("изменилась");
    expect(delivered).toHaveLength(2);
    expect((await needs()).cards[0]!.answer).toBeNull();
  }
});

test("a closed owner requires an explicit live node and reveals none of the old card to it", async () => {
  const { actor, book, put, delivered, needAddress, answerNeed } = example();
  await put();
  actor.archivedAt = 1;
  const address = await needAddress(target, client);
  expect(address.direct).toBeNull();
  expect(address.owners.map((t) => t.id)).toEqual(["thr_life"]);
  const change = { ...note, redirected: true, recipient: "thr_life" };
  for (const choice of [
    note,
    { ...change, recipient: "thr_old" },
    { ...change, redirected: false },
  ])
    await expect(answerNeed({ ...target, choice }, client)).rejects.toThrow("Адресат");
  book.owners[0]!.archivedAt = 2;
  await expect(answerNeed({ ...target, choice: change }, client)).rejects.toThrow("Адресат");
  book.owners[0]!.archivedAt = null;
  await answerNeed({ ...target, choice: change }, client);
  expect(delivered).toHaveLength(1);
  expect(delivered[0]!.threadId).toBe("thr_life");
  const text = delivered[0]!.input[0]!.text;
  expect(text).toContain(note.text);
  expect(text).not.toMatch(/Макет|thr_studio|layout|Проверить на ноутбуке/);
});

test("a separate message to a live BB question or approval never calls the form or includes its contents", async () => {
  const { actor, remote, delivered, answered, needAddress, answerNeed } = example();
  actor.hasPendingInteraction = true;
  for (const [i, payload] of [
    { kind: "user_question", questions: [{ prompt: "private question" }] },
    { kind: "approval", command: "private command" },
    { kind: "plugin", data: { value: "private secret" } },
  ].entries()) {
    const id = "int_" + i;
    const form = { id, threadId: actor.id, createdAt: 123, status: "pending", payload };
    remote.interactions = [form];
    const ref = { id: "bb:" + id, version: 123, source: actor.id };
    const request = { id: ref.id, version: ref.version, choice: { ...note, source: actor.id } };
    expect((await needAddress(ref, client)).direct?.waiting).toBe(true);
    await expect(
      answerNeed({ ...request, choice: { ...request.choice, text: "123 456" } }, client),
    ).rejects.toThrow("Секреты");
    form.status = "resolved";
    await expect(answerNeed(request, client)).rejects.toThrow("закрыт");
    form.status = "pending";
    const receipt = await answerNeed(request, client);
    expect(receipt.status).toBe("queued");
    expect(delivered[i]).toMatchObject({ threadId: actor.id, mode: "queue-if-active" });
    expect(delivered[i]!.input[0]!.text).not.toContain("private");
    expect(form.status).toBe("pending");
  }
  expect(answered).toHaveLength(0);
});

test("daily and due reviews address the root of values; a resumed pause cannot be marked read or receive stale instructions", async () => {
  const { actor, book, answerNeed, needAddress, moveNeed, delivered, needs } = example();
  const rev = { id: "review:week", version: Date.parse("2026-11-02") };
  const choice = { ...note, recipient: "thr_life" };
  for (const ref of [rev, { id: "review:day", version: startOfDay(Date.now()) }]) {
    expect((await needAddress(ref, client)).direct?.title).toBe("Жизнь целиком");
    await answerNeed({ ...ref, choice }, client);
  }
  book.reviews.due = [];
  await expect(needAddress(rev, client)).rejects.toThrow("изменился");
  expect((await needs()).marks).toHaveLength(0);
  expect(delivered.map((d) => d.threadId)).toEqual(["thr_life", "thr_life"]);
  const pause = { id: "stalled:" + actor.id, version: actor.latestAttentionAt };
  actor.status = "error";
  expect((await needAddress(pause, client)).direct?.id).toBe(actor.id);
  await moveNeed({ ...pause, move: "read" });
  expect((await needs()).marks).toEqual([{ ...pause, read: true, until: null }]);
  await moveNeed({ ...pause, move: "restore" });
  actor.status = "idle";
  await expect(moveNeed({ ...pause, move: "read" })).rejects.toThrow("изменилось");
  expect((await needs()).marks[0]!.read).toBe(false);
  await expect(answerNeed({ ...pause, choice: note }, client)).rejects.toThrow("изменилось");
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
  expect((await needs()).cards).toEqual([]);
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
      { title: "Что добавить?", options: null },
    ]),
    plugin("combined", "ask-user-question", "ask-user-question", [
      topic,
      { ...topic, id: "media", multiSelect: true },
    ]),
    plugin("protected", "provider-codex", "async-question", [
      { title: "Введи пароль для продолжения" },
    ]),
    {
      ...common,
      id: "sensitive-label",
      payload: { kind: "user_question", questions: [{ ...topic, shortLabel: "Код доступа" }] },
    },
    plugin("grant", "ask-user-question", "ask-user-question", [
      { ...topic, prompt: "Разрешить доступ к записям?" },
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
  for (const id of [
    "command",
    "protected",
    "grant",
    "sensitive-label",
    "unknown",
    "expired",
    "closed",
    "combined",
  ])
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
  await answerPrompt(
    { ...input, id: "async", answers: [{ selected: [1] }, { selected: [], freeText: "Рецензии" }] },
    client,
  );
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
      value: {
        answers: {
          "question-1": { selected: ["option-2"] },
          "question-2": { selected: [], freeText: "Рецензии" },
        },
      },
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

test("reading an assessed question restores just its original answer without writing, reordering or reassessing it", async () => {
  const { db, store, actor, needs, remote, delivered } = example();
  const at = Date.now() - 60000;
  const id = `auto:${actor.id}`;
  const old = {
    kind: "question",
    title: actor.title,
    summary: "Продлить смену?",
    context: "Нужно от тебя:",
    remaining: "Предлагаю нет.",
    expiresAt: at + 120000,
  };
  remote.output =
    "1. Продлить смену? Предлагаю **нет**. Касса закрыта.\n2. Перенести встречу? Предлагаю да. Зал свободен.";
  db.run("INSERT INTO attention VALUES (?,?,?)", [actor.id, at, at]);
  db.run(
    "INSERT INTO need_cards (id,version,thread,source,at,body,automatic,assessed,priority,lead) VALUES (?,?,?,?,?,?,1,1,2.4,'remaining')",
    [id, at, actor.id, actor.title, at, JSON.stringify(old)],
  );
  db.run("INSERT INTO need_marks VALUES (?,?,1,NULL)", [id, at]);
  const writes = () => db.query("SELECT total_changes() AS n").get();
  const before = writes();
  store.configure("env");
  const result = needContract.needs.output.parse(await needs());
  expect(result.cards[0]).toMatchObject({
    id,
    version: at,
    priority: 2.4,
    assessed: true,
    summary: "1. Продлить смену?",
    context: "Предлагаю нет. Касса закрыта.",
  });
  expect(Object.keys(result.cards[0]!)).not.toContain("remaining");
  expect(result.cards[0]!.choices?.options.map((o) => o.label)).toEqual(["Да", "Нет"]);
  expect(result.marks).toEqual([{ id, version: at, read: true, until: null }]);
  expect((await needs()).cards).toEqual(result.cards);
  expect(remote.requests).toBe(1);
  expect(writes()).toEqual(before);
  store.retire(actor.id);
  store.consider({ ...actor, status: "idle" }, at, remote.output);
  expect((await needs()).cards).toEqual([]);
  expect(delivered).toEqual([]);
});

test("an unavailable or changed source cannot replace an old question or turn advice into unfinished work", async () => {
  const { db, actor, store, remote, needs } = example();
  const at = Date.now() - 60000;
  const old = {
    kind: "question",
    title: actor.title,
    summary: "Продлить смену?",
    context: "Нужно от тебя:",
    remaining: "Предлагаю нет.",
    expiresAt: at + 120000,
  };
  db.run("INSERT INTO attention VALUES (?,?,?)", [actor.id, at, at]);
  db.run(
    "INSERT INTO need_cards (id,version,thread,source,at,body,automatic,assessed) VALUES (?,?,?,?,?,?,1,1)",
    [`auto:${actor.id}`, at, actor.id, actor.title, at, JSON.stringify(old)],
  );
  remote.output = "2. Открыть кассу? Предлагаю да.";
  store.configure("env");
  const card = (await needs()).cards[0]!;
  expect(card.summary).toBe(old.summary);
  expect(card.context).toBe("Предлагаю нет.");
  expect(card.remaining).toBeUndefined();
  expect(card.choices).toBeUndefined();
  store.configure("");
  expect((await needs()).cards).toEqual([]);
});

test("an inferred selection is bound to the original question, its terms, thread and version", async () => {
  const { db, actor, store, remote, needs, answerNeed, delivered } = example();
  const at = Date.now() - 3000;
  const id = `auto:${actor.id}`;
  const summary = "Открыть вечернюю смену?";
  const condition = "Только если найдётся второй оператор.";
  const body = {
    kind: "question",
    title: actor.title,
    summary,
    remaining: "Предлагаю да.",
    expiresAt: at + 120000,
  };
  remote.output = `1. ${summary} Предлагаю **да**. Заказов стало больше. ${condition}\n2. Купить билеты? Предлагаю да. Только с возвратом.`;
  db.run("INSERT INTO attention VALUES (?,?,?)", [actor.id, at, at]);
  db.run(
    "INSERT INTO need_cards (id,version,thread,source,at,body,automatic,assessed) VALUES (?,?,?,?,?,?,1,1)",
    [id, at, actor.id, actor.title, at, JSON.stringify(body)],
  );
  store.configure("env");
  const card = needContract.needs.output.parse(await needs()).cards[0]!;
  expect(card.choices?.options.map((o) => o.label)).toEqual(["Да", "Нет"]);
  const pick = (option: string) =>
    needContract.answerNeed.input.parse({
      id,
      version: at,
      choice: { action: "select", ids: [option] },
    });
  const yes = pick(card.choices!.options[0]!.id);
  const other = (question: string, recipient = id, version = at) =>
    pick(candidate(remote.output, question, { id: recipient, version })!.choices!.options[0]!.id);
  for (const mismatch of [
    other("2. Купить билеты?"),
    other(summary, "auto:thr_other"),
    other(summary, id, at - 1),
  ])
    await expect(answerNeed(mismatch, client)).rejects.toThrow();
  await expect(answerNeed({ ...yes, version: at - 1 }, client)).rejects.toThrow();
  await expect(answerNeed({ ...yes, id: "auto:thr_other" }, client)).rejects.toThrow();
  actor.hasPendingInteraction = true;
  await expect(answerNeed(yes, client)).rejects.toThrow();
  actor.hasPendingInteraction = false;
  db.run("UPDATE attention SET result_at=result_at+1");
  await expect(answerNeed(yes, client)).rejects.toThrow();
  db.run("UPDATE attention SET result_at=result_at-1");
  expect(delivered).toHaveLength(0);
  remote.delivery = "sent";
  const answers = await Promise.all([answerNeed(yes, client), answerNeed(yes, client)]);
  expect(answers[0].text).toBe("Да");
  expect(delivered).toHaveLength(1);
  expect(delivered[0]!.threadId).toBe(actor.id);
  const text = delivered[0]!.input[0]!.text;
  expect(text).toContain(`версия ${at}`);
  expect(text).toContain(`1. ${summary}`);
  expect(text).toContain(condition);
  expect(text).toContain('"label":"Да"');
  expect(text).not.toMatch(/билеты|возвратом|Отклоняю|Выбираю только следующие действия/);
  expect((await needs()).cards[0]!.answer?.status).toBe("sent");
  store.retire(actor.id);
  remote.output = "Готово.";
  const receipt = needContract.needs.output.parse(await needs()).cards[0]!;
  expect(receipt).toMatchObject({
    id,
    version: at,
    summary: `1. ${summary}`,
    context: expect.stringContaining(condition),
    retired: true,
    answer: { status: "sent", text: "Да" },
  });
  expect(receipt.choices).toBeUndefined();
  await expect(answerNeed(yes, client)).rejects.toThrow();
  expect(delivered).toHaveLength(1);
});

test("retaining a number does not duplicate the author's unnumbered question", async () => {
  const { actor, db, put, store } = example();
  await put(1, {
    kind: "question",
    title: "Добавить смену?",
    summary: "Свободен один оператор.",
    private: true,
  });
  store.configure("env");
  store.consider({ ...actor, status: "idle" }, Date.now(), "1. Добавить смену? Предлагаю да.");
  expect(db.query("SELECT automatic FROM need_cards").all()).toEqual([{ automatic: 0 }]);
});

test("the card help examples bind quoted roles to this version and report execution only against a delivered choice", async () => {
  const { store, put, needs, needFile, answerNeed, delivered, load } = example();
  const { decision: question, followUp } = (await store.cli(["help"], {})) as {
    decision: Submission;
    followUp: Submission;
  };
  const choices = question.choices!;
  const [today, monday] = choices.options;
  await expect(put(1, { ...question, details: "Release: Replaced the report." })).rejects.toThrow(
    "verbatim",
  );
  await expect(put(1, { ...question, choices: { ...choices, mode: "many" } })).rejects.toThrow(
    "single-choice",
  );
  await expect(
    put(1, {
      ...question,
      choices: { ...choices, options: [{ ...today!, basis: undefined }, monday!] },
    }),
  ).rejects.toThrow("disagreement");
  await put(1, question);
  const shown = needContract.needs.output.parse(await needs()).cards[0]!;
  expect(shown.choices).toEqual(choices);
  expect(shown.answer).toBeNull();
  expect(needFile({ ...target, index: -1 }).content).toContain(monday!.basis![0]!.quote);
  const select = { ...target, choice: { action: "select" as const, ids: ["monday"] } };
  const attempt = await answerNeed(select, client);
  expect(attempt).toMatchObject({ status: "queued", selected: "monday" });
  expect(delivered).toHaveLength(1);
  const message = delivered[0]!.input[0]!.text;
  expect(message).toContain(monday!.effect!);
  expect(message).not.toContain(today!.condition!);
  expect(message).not.toContain(monday!.basis![0]!.quote);
  await expect(put(2, followUp)).rejects.toThrow("delivered");
  store.settled("msg_1", "sent");
  const sent = (await load().handlers.needs()).cards[0]!;
  expect(sent.answer).toMatchObject({ status: "sent", selected: "monday" });
  expect(sent.outcome).toBeUndefined();
  for (const change of [{ proof: "Unknown" }, { version: 2 }, { option: "today" }]) {
    await expect(
      put(2, { ...followUp, outcome: { ...followUp.outcome!, ...change } }),
    ).rejects.toThrow();
  }
  await put(2, followUp);
  const result = (await needs()).cards[0]!;
  expect(result.outcome).toEqual(followUp.outcome);
  expect(result.previous?.selected).toBe("monday");
  expect(() => needFile({ ...target, index: -1 })).toThrow("изменилась");
  await expect(answerNeed(select, client)).rejects.toThrow("изменилась");
});

test("conditional agreement needs no opponent and sends every binding condition only with the confirmed option", async () => {
  const { store, put, needs, delivered, answerNeed, remote } = example();
  const { decision: post } = (await store.cli(["help"], {})) as { decision: Submission };
  const choices = post.choices!;
  const [today, monday] = choices.options;
  const first = {
    ...today!,
    basis: [
      ...today!.basis!,
      {
        by: "Release",
        reason: "Standby support is required",
        quote: "Only with support on standby.",
      },
    ],
  };
  const common = "Only in the test workspace.";
  const question = {
    ...post,
    details: post.details + "\nRelease: Only with support on standby.",
    choices: {
      ...choices,
      split: undefined,
      condition: common,
      options: [first, { ...monday!, basis: undefined }],
    },
  };
  await expect(
    put(1, { ...question, choices: { ...question.choices, condition: first.condition } }),
  ).rejects.toThrow("shared condition");
  await put(1, question);
  expect((await needs()).cards[0]?.choices?.split).toBeUndefined();
  remote.delivery = "sent";
  await answerNeed({ ...target, choice: note }, client);
  expect(delivered[0]!.input[0]!.text).not.toContain(common);
  expect((await needs()).cards[0]?.answer).toBeNull();
  const select = { ...target, choice: { action: "select" as const, ids: ["today"] } };
  const reply = await answerNeed(select, client);
  const sent = delivered[1]!.input[0]!.text;
  for (const condition of [common, first.condition!]) {
    expect(reply.text).toContain(condition);
    expect(sent).toContain(condition);
  }
  expect(sent).not.toContain(monday!.effect!);
  expect(sent).toContain("Условия выбора обязательны");
  expect((await answerNeed(select, client)).selected).toBe("today");
  expect(delivered).toHaveLength(2);
  await answerNeed(
    { ...target, choice: { action: "correct", revision: 1, text: "Please wait." } },
    client,
  );
  expect((await needs()).cards[0]?.answer?.selected).toBeUndefined();
  await expect(
    put(2, {
      kind: "result",
      title: "Complete",
      changed: "Sent",
      applied: "Sent",
      summary: "Sent",
      outcome: { version: 1, option: "today", proof: "Proof" },
      links: [{ label: "Proof", url: "https://example.org/proof" }],
    }),
  ).rejects.toThrow("delivered");
});
