import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { DAY, exportSchema, type Board, type Look } from "./board";
import type { RolesView } from "./contract";
import type { Threads } from "./duties";
import { Index, UI, unfolded, type Ui } from "./nodes";
import { needQueue, type Queue } from "./need-queue";
import { candidate } from "./need-model";
import type { Card, Prompt } from "./needs";
import { ThreadSubscriptions } from "./monitoring";
import { RolesPage } from "./roles";
import { HistoryTab } from "./roles-review";
import type { RolesQuery } from "./role-labels";
import { SCREEN_CSS } from "./screen-css";
import { NeedGlyph, NeedTab, Page, route, Sidebar, type Actions, type Chat } from "./screen";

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
const NOW = Date.parse("2026-11-13T08:00:00.000Z");
const looked = (key: string, result: Look["result"], daysAgo: number[]) =>
  daysAgo.map((days) => ({
    key,
    due: NOW - days * DAY,
    sentAt: NOW - days * DAY,
    startedAt: NOW - days * DAY,
    endedAt: NOW - days * DAY + 180_000,
    result,
  }));
const ran = (key: string, daysAgo: number[]) =>
  daysAgo.map((days) => ({ key, at: NOW - days * DAY }));
const daily = Array.from({ length: 36 }, (_, index) => index).filter(
  (days) => days !== 8 && days !== 9 && days !== 6,
);
const since = NOW - 36 * DAY;
const rhythms: Board = {
  ...board,
  looksOn: true,
  asking: ["thr_flat"],
  automations: { auto_notes: "on" },
  grid: {
    everything: { since, due: NOW + 4 * DAY },
    household: { since, due: NOW + 2 * DAY },
    fitness: { since, due: NOW + DAY },
    parents: { since, due: NOW + 7 * DAY },
    flat: { since, due: NOW + 28 * DAY },
  },
  looks: [
    ...looked("everything", "now", [31, 24, 10, 3]),
    ...looked("everything", "same", [17]),
    ...looked("household", "now", [33, 5]),
    ...looked("household", "same", [26]),
    ...looked("household", "asked", [19]),
    ...looked(
      "fitness",
      "now",
      daily.filter((days) => days % 4 !== 1),
    ),
    ...looked(
      "fitness",
      "same",
      daily.filter((days) => days % 4 === 1),
    ),
    ...looked("fitness", "unfinished", [6]),
    ...looked("parents", "now", [21, 7]),
    ...looked("flat", "same", [32]),
    ...looked("flat", "asked", [2]),
  ].toSorted((a, b) => a.sentAt - b.sentAt),
  runs: [
    ...ran("everything", [29, 22, 15]),
    ...ran("household", [10]),
    ...ran("parents", [30, 15]),
    ...ran("products", [33, 27, 26, 18, 17, 4]),
    ...ran("notes-app", [32, 25, 18, 11, 4]),
    ...ran("sauna", [30]),
  ].toSorted((a, b) => a.at - b.at),
  observed: [
    { from: since, to: NOW - 9.25 * DAY },
    { from: NOW - 7.25 * DAY, to: null },
  ],
};
const opened: Ui = {
  ...UI,
  lens: "duties",
  flipped: new Set(["r/everything/household", "r/everything/products"]),
};
const rowOf = (page: string, title: string) =>
  page.split('class="row rr').find((row) => row.includes(`<span class="ti">${title}</span>`))!;
const strip = (row: string, side: "sw" | "sn") =>
  row.split(`class="strip ${side}"`)[1]!.split("</svg>")[0]!;
const shown = (key: string, order: Ui["order"] = "tree") =>
  ({
    ...UI,
    lens: "duties",
    order,
    flipped: unfolded(new Index(board, NOW), UI.flipped, key),
  }) satisfies Ui;
const nothing = async () => null;
const actions: Actions = {
  go() {},
  openThread() {},
  openUrl() {
    return true;
  },
  moveNeed: nothing,
  answerNeed: async () => ({ status: "sent", text: "", at: NOW, revision: 0 }),
  needAddress: async () => ({ direct: null, owners: [] }),
  voiceReady: nothing,
  voiceRead: async () => "",
  voiceHear: async () => "",
  answerPrompt: nothing,
  needFile: async () => ({ type: "text", content: "Разбор" }),
  subscriptionHistory: async () => [],
  createRoot: nothing,
  undo: nothing,
  setLevel: nothing,
  setRhythm: nothing,
  keepSprout: nothing,
  removeSprout: nothing,
  talk: nothing,
  assess: nothing,
  setStrength: nothing,
  keepTitle: nothing,
  reopenDispute: nothing,
  focus: nothing,
  review: nothing,
  reviewUndo: nothing,
  guide: nothing,
  place: nothing,
  roleHistory: async () => ({ entries: [], more: false }),
  roleChange: async () => ({ before: null, after: null }),
  saveRole: async () => ({ ok: true, change: null, revision: 1 }),
  resetRole: async () => ({ ok: true, change: null, revision: 1 }),
  disableRole: async () => ({ ok: true, change: null, revision: 1 }),
  enableRole: async () => ({ ok: true, change: null, revision: 1 }),
  removeRole: async () => ({ ok: true, change: null, revision: null }),
  setRoleReview: async () => ({ ok: true, change: null, revision: null }),
  startRoleReview: async () => ({ threadId: "thr_review", already: false }),
  applyProposal: async () => ({ ok: true, change: null, revision: 1 }),
  rejectProposal: async () => ({ ok: true, change: null, revision: null }),
  reopenProposal: async () => ({ ok: true, change: null, revision: null }),
  rollbackRole: async () => ({ ok: true, change: null, revision: 1 }),
};
const chat: Chat = ({ threadId, lead }) => (
  <div style={{ flex: 1, overflow: "auto", display: "flex", flexDirection: "column" }}>
    {lead}
    <div
      data-chat={threadId}
      style={{
        flex: 1,
        margin: "8px 20px",
        border: "1px dashed var(--border)",
        borderRadius: 10,
        display: "grid",
        placeItems: "center",
        color: "var(--muted-foreground)",
      }}
    >
      разговор BB · {threadId}
    </div>
  </div>
);

const HOST_CSS = `
:root { --background: #f5f2eb; --foreground: #39352e; --primary: #80613c; --primary-foreground: #fffaf2; --sidebar: #eeebe3; --success: oklch(66% .15 155); --warning-text: oklch(55% .14 50); --destructive-text: oklch(45% .19 26); --diff-added: oklch(46% .13 155); --border: color-mix(in oklch, var(--foreground) 16%, var(--background)); --muted-foreground: color-mix(in oklch, var(--foreground) 70%, var(--background)); --font-mono: ui-monospace, monospace; }
.dark { --background: #211f1c; --foreground: #ddd7cd; --primary: #d5ba8d; --primary-foreground: #211f1c; --sidebar: #1c1a17; --success: oklch(74% .15 155); --warning-text: oklch(75% .16 50); --destructive-text: oklch(68% .16 22); --diff-added: oklch(77% .17 163); }
html, body { height: 100%; margin: 0; }
body { display: grid; grid-template-columns: 248px minmax(0, 1fr); background: var(--background); color: var(--foreground); font: 13px/1.45 -apple-system, system-ui, sans-serif; }
body > aside { background: var(--sidebar); border-right: 1px solid var(--border); min-height: 0; overflow: hidden; }
body > main { min-width: 0; min-height: 0; }
@media (max-width: 600px) { body { grid-template-columns: minmax(0, 1fr); } body > aside { display: none; } }
`;

const prompt: Prompt = {
  id: "int_color",
  threadId: "thr_a",
  title: "Какую обложку поставить?",
  text: "",
  expires: null,
  at: NOW - 600_000,
  questions: [
    {
      id: "color",
      prompt: "Какую обложку поставить?",
      required: true,
      allowFreeText: true,
      multiSelect: false,
      options: [
        { label: "Весна", value: "spring" },
        { label: "Зима", value: "winter" },
      ],
    },
  ],
};
const queueFor = (data: Board, forms: Prompt[] = [], cards: Card[] = []) =>
  needQueue(
    data.reviews,
    [...forms, ...cards].map((p) => ({
      id: p.threadId,
      displayTitle: "Проверка сайта",
      status: "kind" in p ? "idle" : "active",
      runtimeStatus: "kind" in p ? "idle" : "active",
      isHidden: false,
      isArchived: false,
      queuedWork: "none",
      hasPendingInteraction: !("kind" in p),
      latestAttentionAt: p.at,
    })),
    forms,
    { cards, marks: [], receipts: [], issue: null },
    NOW,
  );
function render(
  name: string,
  subPath: string,
  {
    theme = "",
    ui = UI,
    data = board,
    queue = queueFor(data),
    threads = { status: "loading" },
    now = NOW,
    roles,
  }: {
    theme?: string;
    ui?: Ui;
    data?: Board;
    queue?: Queue;
    threads?: Threads;
    now?: number;
    roles?: RolesQuery;
  } = {},
) {
  const side = renderToStaticMarkup(
    <Sidebar
      board={data}
      queue={queue}
      threads={threads}
      now={now}
      ui={ui}
      setUi={() => {}}
      subPath={subPath}
      actions={actions}
      roles={{
        pending: roles?.data?.proposals.length ?? 0,
        appliedToday: roles?.data?.review.appliedToday ?? 0,
      }}
    />,
  );
  const page = renderToStaticMarkup(
    <Page
      board={data}
      queue={queue}
      threads={threads}
      now={now}
      subPath={subPath}
      actions={actions}
      chat={chat}
      ui={ui}
      setUi={() => {}}
      roles={roles}
    />,
  );
  const dir = process.env.BOARD_RENDER_DIR;
  if (dir) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      `${dir}/${name}${theme ? `-${theme}` : ""}.html`,
      `<!doctype html><html lang="ru" class="${theme}"><meta charset="utf-8"><title>Узлы</title><style>${HOST_CSS}</style><body><aside>${side}</aside><main>${page}</main></body></html>`,
    );
  }
  const bare = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/g, "");
  return { side: bare(side), page: bare(page) };
}

test("a subPath names the page; an empty one opens «Нужен ты»", () => {
  expect(route("")).toEqual({ page: "need" });
  expect(route("life/links")).toEqual({ page: "life", view: "links", selected: null });
  expect(route("life/scheme/rest")).toEqual({ page: "life", view: "scheme", selected: "rest" });
  expect(route("v/rest/talk")).toEqual({ page: "value", key: "rest", talk: true });
  expect(route("n/parents")).toEqual({ page: "node", key: "parents" });
  expect(route("x/ask_exec1")).toEqual({ page: "need" });
  expect(route("g/compass/thr_g")).toEqual({ page: "guide", key: "compass", threadId: "thr_g" });
});

test("the left panel: «Нужен ты» with its count, the journal of today, both lists", () => {
  for (const theme of ["", "dark"]) render("need", "", { theme });
  const { side } = render("need", "");
  expect(side).toContain(
    '<span>Нужен ты</span><span class="extra" title="Другие карточки">+1</span><span class="cnt">1</span>',
  );
  expect(side).toContain('<span class="cnt soft">3 сегодня</span>');
  expect(side).toContain("Жизнь целиком");
  expect(side).toContain('<span class="cnt soft">1 открыт</span>');
  expect(side).toContain('<div class="grp">Ограничения<span>2</span></div>');
  const duties = render("duties", "n/parents", { ui: shown("parents") }).side;
  expect(duties).toContain('placeholder="Найти узел"');
  expect(duties.match(/class="dl-row[^"]*sel"/g)).toHaveLength(1);
  expect(duties).toContain("Родители");
  expect(render("values-empty", "", { ui: { ...UI, query: "нет такого" } }).side).toContain(
    "Ничего не нашлось.",
  );
});

test("«Ответственности»: the tree with each thread's last moment, and every node once by activity or by its card's change", () => {
  const now = new Date(2026, 11, 7, 5, 51).getTime();
  const at = (day: number, hour: number, minute: number) =>
    new Date(2026, 11, day, hour, minute).getTime();
  const idle = {
    parentThreadId: "thr_life",
    status: "idle",
    activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 0, planMode: 0 },
    hasPendingInteraction: false,
    queuedWork: "none",
    isUnread: false,
    lastReadAt: null,
    latestAttentionAt: at(1, 9, 0),
    indicator: "none",
    createdAt: at(1, 9, 0),
  } as const;
  const threads = {
    status: "ready",
    byId: new Map([
      ["thr_parents", { ...idle, id: "thr_parents" }],
      ["thr_flat", { ...idle, id: "thr_flat", status: "error", latestAttentionAt: at(6, 23, 58) }],
      ["thr_body", { ...idle, id: "thr_body", status: "active", hasPendingInteraction: true }],
      [
        "thr_sauna",
        {
          ...idle,
          id: "thr_sauna",
          status: "error",
          latestAttentionAt: at(7, 3, 0),
          activity: { ...idle.activity, backgroundAgents: 1 },
        },
      ],
      [
        "thr_notes",
        { ...idle, id: "thr_notes", activity: { ...idle.activity, backgroundAgents: 1 } },
      ],
    ]),
    attention: new Map([
      [
        "thr_parents",
        {
          threadId: "thr_parents",
          resultAt: at(7, 4, 12),
          quietAttentionAt: null,
          seenAt: null,
          recentHiddenAt: null,
        },
      ],
    ]),
  } satisfies Threads;
  const duties = (order: Ui["order"], changes: Partial<Parameters<typeof render>[2]> = {}) =>
    render(`duties-${order}`, "", {
      ui: { ...UI, lens: "duties", order },
      threads,
      now,
      ...changes,
    });

  for (const theme of ["", "dark"])
    for (const order of ["tree", "activity", "changed"] as const)
      render(`duties-${order}`, "n/parents", { theme, ui: shown("parents", order), threads, now });
  const tree = duties("tree").side;
  expect(tree).toContain('aria-pressed="true" title="Дерево ответственностей"');
  expect(tree).toContain(
    '<select aria-label="Порядок списка"><option value="tree" selected="">Дерево</option><option value="activity">Активность</option><option value="changed">Изменения</option></select>',
  );
  expect(tree).not.toContain("Родители");
  expect(tree).toContain('<span class="dl-ti">Дом</span><span class="dl-tw" role="button"');
  expect(tree).toContain('<span class="dl-st">нет данных</span>');
  expect(tree).toContain(
    '<span class="dl-ti">Сауна</span><span class="dl-mk"><span class="dl-th failed" title="сбой, фоновая работа ещё идёт">✕</span></span><span class="dl-st">сейчас</span>',
  );
  const open = render("duties-open", "n/parents", { ui: shown("parents"), threads, now });
  expect(open.side).toContain('style="--d:2"');
  expect(open.side).toContain(
    '<span class="dl-ti">Родители</span><span class="dl-mk"><span class="fxm" title="В фокусе">◎</span><span class="dl-th unread" title="не прочитано">•</span></span><span class="dl-st new">04:12</span>',
  );
  expect(open.side).toContain(
    '<span class="dl-th failed" title="сбой">✕</span></span><span class="dl-st">вчера</span></span><span class="dl-st">23:58</span>',
  );
  expect(open.side).toContain('<span class="dl-th waiting" title="ждёт твоего ответа">?</span>');
  expect(open.page).toContain(
    "<h4>Активность</h4><p>Тред: последний ответ сегодня в 04:12, не прочитано</p><p>Карточка: время изменения неизвестно</p>",
  );

  const active = duties("activity").side;
  expect(active).toContain('<option value="activity" selected="">Активность</option>');
  expect(active.match(/class="grp">[^<]+/g)).toEqual([
    'class="grp">Сегодня',
    'class="grp">Вчера',
    'class="grp">Без даты',
  ]);
  expect(active.match(/class="dl-row/g)).toHaveLength(10);
  expect(active).toContain('<span class="dl-ti">Родители</span><span class="dl-br">Дом</span>');
  expect(active).toContain('<span class="dl-st">нет треда</span>');
  expect(active).toContain(
    '<span class="dl-br">Продукты</span><span class="dl-mk"><span class="dl-th " title="работает">↻</span></span><span class="dl-st">сейчас</span>',
  );
  expect(active.indexOf("Сауна")).toBeLessThan(active.indexOf("Родители"));
  expect(duties("activity", { threads: { status: "loading" } }).side).toContain("Читаю треды…");
  expect(duties("activity", { threads: { status: "error" } }).side).toContain(
    "Не получилось прочитать треды BB",
  );
  const changed = duties("changed", { threads: { status: "error" } }).side;
  expect(changed.match(/class="grp">[^<]+/g)).toEqual(['class="grp">Без даты']);
  expect(changed.match(/class="dl-row/g)).toHaveLength(10);
});

test("«Нужен ты» starts with one live question above both reviews and never preselects an answer", () => {
  const { page } = render("need-question", "", { queue: queueFor(board, [prompt]) });
  expect(page).toContain("1 из 3");
  expect(page).toContain("Какую обложку поставить?");
  expect(page).toContain("Проверка сайта");
  expect(page.match(/aria-checked="false"/g)).toHaveLength(3);
  expect(page).toContain("Выбери ответ");
  expect(page).toContain("Свой ответ…");
  expect(page).toContain('aria-label="Поручение"');
  expect(page).toContain('aria-label="Голосовой режим"');
  expect(page).toContain('aria-label="Поиск по всем разделам"');
  expect(page).not.toContain("Включаю микрофон");
  expect(page).not.toContain("Как сейчас?");
  expect(page).not.toContain("Узлов пока нет.");
  expect(page).not.toMatch(/thr_|int_color/);
  const permission = render("need-approval", "", {
    queue: queueFor(board, [{ ...prompt, questions: null, title: "Нужно подтверждение" }]),
  }).page;
  expect(permission).toContain("Открыть тред");
  expect(permission).toContain('aria-label="Поручение"');
  expect(permission).not.toContain("Отправить ответ");
  const empty = render("need-empty", "", { data: { ...board, reviews: null } }).page;
  expect(empty).toContain("Никто не ждёт");
  expect(empty).toContain('aria-label="Поиск по всем разделам"');
  const first = render("need-first", "", { data: { ...board, nodes: [], reviews: null } }).page;
  expect(first).toContain("Узлов пока нет.");
  expect(first).toContain('aria-label="Название первой ответственности"');
});

test("an inferred answer starts empty, with the reason and condition visible before the choices", () => {
  const question: Card = {
    kind: "question",
    title: "Проверка сайта",
    summary: "2. Открыть запись?",
    id: "auto:thr_site",
    threadId: "thr_site",
    at: NOW,
    version: NOW,
    source: "Проверка сайта",
    automatic: true,
    assessed: true,
    lead: "summary",
    priority: 2,
    details: false,
    files: [],
    answer: null,
    previous: null,
  };
  const view = (change: Partial<Card>) =>
    render("need-excerpt", "", {
      queue: queueFor({ ...board, reviews: null }, [], [{ ...question, ...change }]),
    }).page;
  const excerpt = view(
    candidate(`${question.summary} Предлагаю нет. Зал занят. Только если перенесут встречу.`)!,
  );
  expect(excerpt.split(question.summary)).toHaveLength(2);
  expect(excerpt).toContain("<b>Предлагаю нет.</b>");
  expect(excerpt.split("Зал занят.")).toHaveLength(2);
  expect(excerpt).toContain('class="nd-condition">Только если перенесут встречу.');
  expect(excerpt.indexOf("Только если")).toBeLessThan(excerpt.indexOf('role="radio"'));
  expect(excerpt.match(/role="radio" aria-checked="false"/g)).toHaveLength(2);
  expect(excerpt).toContain("<b>Да</b>");
  expect(excerpt).toContain("<b>Нет</b>");
  expect(excerpt).toContain('disabled="" class="nd-b hold">Выбери ответ');
  expect(excerpt).toContain("Свой ответ…");
  expect(excerpt).toContain("Уже решено");
  expect(excerpt.indexOf("Выбери ответ")).toBeLessThan(excerpt.indexOf('aria-label="Поручение"'));
  expect(excerpt).not.toMatch(
    /Осталось|Контекст|Подробности|Подробнее|Отказать|Отобран моделью|nd-basis|Весь разговор/,
  );
  const open = view({ context: "Предлагаю не открывать." });
  expect(open).not.toMatch(/role="radio"|основания|Как предложено/);
  expect(open).toContain("Написать ответ");
  const listed = view(
    candidate(
      "1. Какую схему выбрать?\nА) Две смены\nБ) Только утро\nРекомендую вариант А. Только с подменой.",
    )!,
  );
  expect(listed.split("А) Две смены")).toHaveLength(2);
  expect(listed.split("Б) Только утро")).toHaveLength(2);
  expect(listed).toContain("<b>Рекомендую вариант А.</b>");
  expect(listed).toContain('class="nd-condition">Только с подменой.');
  const plain = {
    automatic: false,
    assessed: false,
    title: question.summary,
    summary: "Есть свободные места.",
    choices: {
      mode: "one" as const,
      options: [
        { id: "now", label: "Сейчас" },
        { id: "later", label: "Позже" },
      ],
    },
  };
  expect(view(plain)).not.toContain('class="nd-pos');
  const [first, second] = plain.choices.options;
  const agreement = view({
    ...plain,
    details: true,
    choices: {
      mode: "one",
      options: [
        {
          ...first!,
          condition: "Только при дежурном",
          effect: "Откроем сегодня",
          basis: [{ by: "Зал", reason: "Есть места", quote: "Осталось два места." }],
        },
        { ...second!, effect: "День ожидания" },
      ],
    },
  });
  expect(agreement).toContain("Только при дежурном");
  expect(agreement).not.toMatch(/расходятся|Ещё не отправлено|Выполнение/);
  expect(agreement.match(/aria-checked="false"/g)).toHaveLength(2);
  expect(agreement.match(/class="nd-basis"/g)).toHaveLength(1);
  expect(agreement).toContain('aria-haspopup="dialog"');
  expect(agreement).toContain("Подробный разбор");
  const result = view({
    ...plain,
    kind: "result",
    title: "Расписание готово",
    choices: undefined,
    tried: "Проверили на телефоне.",
    applied: "Уместили все смены.",
    remaining: "Уточнить выходные.",
    changed: "Расписание проверено.",
    previous: {
      status: "sent",
      revision: 0,
      at: NOW,
      selected: "now",
      text: "Выбираю только следующие действия:\n• [now] Сейчас\nУсловие: Только после проверки",
    },
    links: [{ label: "Проверка экрана", url: "https://example.org/calendar" }],
  });
  for (const fact of [
    "Проверили на телефоне.",
    "Уместили все смены.",
    "Уточнить выходные.",
    "Проверка экрана",
    "Прочитано",
    "Ответ доставлен в тред",
    "Сейчас",
    "Только после проверки",
  ])
    expect(result).toContain(fact);
  expect(result).not.toMatch(/Подробности|Подробнее|Весь разговор|Выбираю только|\[now\]/);
});

function renderTab(
  name: string,
  forms: Prompt[],
  { theme = "", data = board }: { theme?: string; data?: Board } = {},
) {
  const tab = renderToStaticMarkup(<NeedTab queue={queueFor(data, forms)} actions={actions} />);
  const dir = process.env.BOARD_RENDER_DIR;
  if (dir) {
    mkdirSync(dir, { recursive: true });
    const css = `${HOST_CSS} body { grid-template-columns: minmax(0, 1fr) 360px; } body > aside { border: 0; border-left: 1px solid var(--border); background: var(--background); height: 100vh; }`;
    writeFileSync(
      `${dir}/${name}${theme ? `-${theme}` : ""}.html`,
      `<!doctype html><html lang="ru" class="${theme}"><meta charset="utf-8"><title>Нужен ты</title><style>${css}</style><body><main></main><aside>${tab}</aside></body></html>`,
    );
  }
  return tab.replace(/<style>[\s\S]*?<\/style>/g, "");
}

test("the thread tab opens the same queue from its first item", () => {
  const requests = [prompt];
  for (const theme of ["", "dark"]) renderTab("tab", requests, { theme });
  const tab = renderTab("tab", requests);
  expect(tab).toContain("Проверка сайта");
  expect(tab).toContain("Вся очередь (3)");
  expect(tab).not.toContain("Обзор месяца");
  expect(tab).not.toMatch(/thr_/);
  const done = {
    ...board,
    reviews: { ...board.reviews!, today: { ...board.reviews!.today!, done: true } },
  };
  expect(renderTab("tab-reviewed", [], { data: done })).not.toContain("Обзор дня");
  const empty = renderTab("tab-empty", [], { data: { ...board, reviews: null } });
  expect(empty).toContain("Никто не ждёт");
  expect(empty).not.toContain("Обзор дня");
});

test("the tab's icon carries the count while something waits", () => {
  expect(renderToStaticMarkup(<NeedGlyph count={0} />)).not.toContain("<text");
  expect(renderToStaticMarkup(<NeedGlyph count={7} />)).toContain(">7</text>");
  expect(renderToStaticMarkup(<NeedGlyph count={12} />)).toContain(">9+</text>");
});

test("the journal: by day, with «Переиграть» for a principle and «Отменить» for the rest", () => {
  for (const theme of ["", "dark"]) render("journal", "journal", { theme });
  const { page } = render("journal", "journal");
  expect(page).toContain('<div class="jday">Сегодня</div>');
  expect(page).toContain('<div class="jday">Вчера</div>');
  expect(page.match(/>Переиграть</g)).toHaveLength(1);
  expect(page.match(/>Отменить</g)).toHaveLength(2);
  expect(page).toContain("отменено");
  expect(page).toContain('по принципу <span class="q">«Когда сталкиваются, важнее сон.»</span>');
});

test("a responsibility: its conversation with the bands over it, and its card", () => {
  for (const theme of ["", "dark"]) render("duty", "n/parents", { theme, ui: shown("parents") });
  const { page } = render("duty", "n/parents");
  expect(page).toContain('data-chat="thr_parents"');
  expect(page).toContain("Звонки, поездки и подарки родителям.");
  expect(page).toContain("Открыть заметку в Obsidian");
  const plain = render("duty-plain", "n/parents", {
    data: { ...board, notes: { root: "/notes", obsidian: false } },
  }).page;
  expect(plain).not.toContain("Открыть заметку в Obsidian");
  expect(page).toContain("<h4>Уровень</h4>");
  const body = render("duty-body", "n/fitness").page;
  expect(body).toContain("Разбудила ценность «Отдых».");
  const site = render("duty-asleep", "n/site").page;
  expect(site).toContain("<b>Спит.</b> Усыплён системой 10 ноября.");
  expect(site).toContain("Разговора ещё нет.");
  const sprout = render("duty-sprout", "n/dinners").page;
  expect(sprout).toContain("<b>Росток.</b> Создан узлом «Дом» 13 ноября.");
  expect(render("gone", "n/gone").page).toContain("Такого узла больше нет.");
});

test("«Ритмы»: the whole tree with each rhythm's label, its strip, the last look and the next due", () => {
  for (const theme of ["", "dark"])
    render("rhythms", "rhythms", { theme, ui: opened, data: rhythms });
  const { side, page } = render("rhythms", "rhythms", { ui: opened, data: rhythms });
  expect(route("rhythms")).toEqual({ page: "rhythms" });
  expect(side).toContain('class="pin sel"');
  expect(side.indexOf("<span>Журнал</span>")).toBeLessThan(side.indexOf("<span>Ритмы</span>"));
  expect(side.indexOf("<span>Ритмы</span>")).toBeLessThan(side.indexOf("<span>Мониторинг</span>"));
  expect(side).toContain("Всё — сам\nРитм: неделя\n");
  expect(side).toContain("Родители — советуется\nРитм: 2 недели\n");
  expect(side).not.toContain("Сауна — сам\nРитм");
  expect(page).toContain("по выбранным ритмам </span>≈ 1,4 взгляда в день");
  expect(page).not.toContain("Взгляды выключены");
  for (const label of [
    "подтверждён тобой",
    "выбран по поручению",
    "взгляд: обновил «Сейчас»",
    "взгляд: карточка не менялась",
    "взгляд: спросил тебя",
    "взгляд не завершён",
    "другой ход — причина плагину не видна",
    "срок по ритму",
    "нет наблюдений",
    "карточка та же",
    "вопрос тебе",
    "Последний взгляд",
    "Следующий",
  ])
    expect(page).toContain(label);
  expect(page).not.toContain("черновик");
  expect(page.match(/class="row rr/g)).toHaveLength(10);
  expect(page.match(/<span class="ti">([^<]+)</g)!.map((title) => title.slice(17, -1))).toEqual(
    side.match(/<span class="dl-ti">([^<]+)</g)!.map((title) => title.slice(20, -1)),
  );

  const root = rowOf(page, "Всё");
  expect(root).toContain('<span class="chip owner"><span class="cf">неделя</span>');
  expect(root).toContain("10 ноя · обновил «Сейчас»<em> — План на декабрь собран.</em>");
  expect(root).toContain('<span class="next">вт 17 ноя</span>');
  expect(root).toContain("<title>Ближайший срок · вт 17 ноя</title>");
  expect(root).toContain("<title>Взгляд по ритму — карточка не менялась · вт 27 окт</title>");
  expect(strip(root, "sw").match(/class="m now"/g)).toHaveLength(4);
  expect(strip(root, "sw").match(/class="m run"/g)).toHaveLength(3);
  expect(strip(root, "sn").match(/class="m (now|run)"/g)).toHaveLength(2 + 1);

  const home = rowOf(page, "Дом");
  expect(home).toContain('<span class="chip delegated">');
  expect(home).toContain("<title>Взгляд по ритму — спросил тебя · вс 25 окт</title>");
  expect(home).toContain('<span class="next">вс 15 ноя</span>');

  const sport = rowOf(page, "Спорт");
  expect(sport).toContain('<span class="cf">день</span><span class="cm">день</span>');
  expect(sport).toContain("сегодня · обновил «Сейчас»");
  expect(sport).toContain('<span class="next">завтра</span>');
  expect(sport).toContain("<title>Взгляд начат — ход не завершился · сб 7 ноя</title>");
  expect(sport).not.toContain("чт 5 ноя");
  expect(sport).not.toContain("ср 4 ноя");

  const parents = rowOf(page, "Родители");
  expect(parents).toContain('<span class="cf">2 недели</span><span class="cm">2 нед</span>');
  expect(strip(parents, "sw").match(/class="m run"/g)).toHaveLength(2);
  expect(parents).toContain("<title>Другой ход — причина плагину не видна · чт 29 окт</title>");

  const flat = rowOf(page, "Квартира");
  expect(flat).toContain('<span class="chip delegated">');
  expect(flat).toContain("11 ноя · спросил тебя</span>");
  expect(flat).toContain('<span class="next why">ждёт твоего ответа</span>');
  expect(flat).not.toContain("tk nx");
  expect(flat).not.toContain("tk f");

  const sprout = rowOf(page, "Ужины");
  expect(sprout).toContain('<span class="chip owner off"><span class="cf">месяц</span>');
  expect(sprout).toContain('<span class="next why">после «Оставить»</span>');
  const events = rowOf(page, "Продукты");
  expect(events).toContain('<span class="cf">события</span><span class="cm">соб</span>');
  expect(events).toContain('<span class="next why">по событию</span>');
  expect(strip(events, "sw").match(/class="m run"/g)).toHaveLength(6);
  const own = rowOf(page, "Заметки");
  expect(own).toContain('<span class="chip owner off">');
  expect(own).toContain('<span class="next why">своё расписание BB</span>');
  expect(strip(own, "sw").match(/class="m run"/g)).toHaveLength(5);
  const asleep = rowOf(page, "Сайт");
  expect(asleep).toContain('<span class="chip owner off">');
  expect(asleep).toContain('<span class="next why">спит</span>');
  const bare = rowOf(page, "Сауна");
  expect(bare).toContain('<span class="chip none">');
  expect(bare).toContain('<span class="next why">ритм не выбран</span>');
  for (const row of [sprout, events, own, asleep, bare]) {
    expect(row).toContain('<span class="last none">—</span>');
    expect(row).not.toContain('class="tk');
    expect(row).not.toContain('class="m now"');
  }
  expect(sprout).not.toContain('class="m ');
  expect(asleep).not.toContain('class="m ');
  expect(sprout).toStartWith(" sprout");
  expect(asleep).toStartWith(" sleep");
  expect(SCREEN_CSS).toContain("& .rr.sleep .ti, & .rr.sleep .gl { opacity: .48; }");
  expect(SCREEN_CSS).toContain("& .rr.sprout .ti, & .rr.sprout .gl { color: var(--sprout); }");
});

test("«Ритмы»: a look whose turn has not begun leaves a bare due, and the grid is not drawn back past the day the node joined it", () => {
  const joined = NOW - 9.5 * DAY;
  const data: Board = {
    ...rhythms,
    grid: { ...rhythms.grid, fitness: { since: joined, due: NOW + DAY } },
    looks: [
      ...looked("fitness", "now", [9, 8]),
      { ...looked("fitness", null, [3])[0]!, startedAt: null, endedAt: null },
      { ...looked("fitness", null, [2])[0]!, startedAt: null },
      { ...looked("fitness", null, [0.2])[0]!, endedAt: null },
    ],
  };
  const sport = strip(
    rowOf(render("rhythms-bare", "rhythms", { ui: opened, data }).page, "Спорт"),
    "sw",
  );
  expect(sport.match(/class="m now"/g)).toHaveLength(2);
  expect(sport.match(/class="m going"/g)).toHaveLength(1);
  expect(sport.match(/class="m /g)).toHaveLength(3);
  expect(sport.match(/class="tk" d="([^"]+)"/)![1]!.match(/M/g)).toHaveLength(10 + 1);
});

test("«Ритмы»: a stretch without the plugin is a band and a break in the line, never silence", () => {
  const { page } = render("rhythms", "rhythms", { ui: opened, data: rhythms });
  const wide = strip(rowOf(page, "Сауна"), "sw");
  expect(wide).toContain("<title>Нет наблюдений · 4 ноя – 6 ноя</title>");
  expect(wide).toContain("<title>Нет наблюдений · 2 окт – 8 окт</title>");
  expect(wide.match(/class="gap"/g)).toHaveLength(2);
  expect(wide.match(/class="ax" d="([^"]+)"/)![1]!.match(/M/g)).toHaveLength(2);
  expect(strip(rowOf(page, "Сауна"), "sn").match(/class="gap"/g)).toHaveLength(1);
  expect(page.split('class="rr hd"')[1]!.split("</svg>")[0]).toContain("нет наблюдений");
  const blind = render("rhythms-blind", "rhythms", {
    ui: opened,
    data: { ...rhythms, observed: [] },
  }).page;
  expect(strip(rowOf(blind, "Сауна"), "sw")).toContain('class="ax" d=""');
});

test("«Ритмы» with «Looks» off says so once: the rows keep their marks and answered dues and lose the ones ahead", () => {
  const { page } = render("rhythms-off", "rhythms", {
    ui: opened,
    data: { ...rhythms, looksOn: false, grid: {} },
  });
  expect(page.match(/Взгляды выключены: ритмы выбраны, но никого не будят\./g)).toHaveLength(1);
  const root = rowOf(page, "Всё");
  expect(root).toContain('<span class="chip owner off">');
  expect(root).toContain('<span class="next why">—</span>');
  expect(root).not.toContain("tk nx");
  expect(root).not.toContain("tk f");
  expect(
    strip(root, "sw")
      .match(/class="tk" d="([^"]+)"/)![1]!
      .match(/M/g),
  ).toHaveLength(5);
  expect(strip(root, "sw").match(/class="m now"/g)).toHaveLength(4);
  expect(rowOf(page, "Продукты")).toContain('<span class="next why">по событию</span>');
  expect(rowOf(page, "Заметки")).toContain(">своё расписание BB</span>");
  const empty = render("rhythms-empty", "rhythms", { data: { ...board, nodes: [] } }).page;
  expect(empty).toContain("≈ 0 взглядов в день");
  expect(empty).toContain("Ответственностей пока нет.");
});

test("the card's «Ритм»: the buttons, who chose it, and what the rhythm is doing now", () => {
  for (const theme of ["", "dark"])
    render("rhythm-card", "n/household", { theme, ui: opened, data: rhythms });
  const card = (key: string, data = rhythms) =>
    render(`rhythm-card-${key}`, `n/${key}`, { data }).page.split("<h4>Ритм")[1]!.split("</p>")[0]!;
  expect(card("household")).toStartWith("<span>по поручению</span></h4>");
  expect(card("household")).toContain('aria-checked="true" class="on">неделя</button>');
  expect(card("household")).toContain(
    "Следующий взгляд — 15 ноября. Прошлый — 8 ноября: обновил «Сейчас».",
  );
  expect(card("everything")).toStartWith("</h4>");
  expect(card("parents")).toContain('class="on">2 недели</button>');
  expect(card("flat")).toContain("Ждёт твоего ответа: взгляды стоят.");
  expect(card("dinners")).toContain("Начнёт действовать, когда оставишь росток.");
  expect(card("products")).toContain("Только события: будят подписки и ты.");
  expect(card("notes-app")).toContain("Выбран. Будит своё расписание BB.");
  expect(card("notes-app", { ...rhythms, automations: { auto_notes: "paused" } })).toContain(
    "Своё расписание BB на паузе.",
  );
  expect(card("notes-app", { ...rhythms, automations: {} })).toContain(
    "Своё расписание BB недоступно.",
  );
  const labelled = {
    ...rhythms,
    nodes: rhythms.nodes.map((node) =>
      node.key === "notes-app" ? { ...node, rhythm: "дважды в день" } : node,
    ),
  };
  expect(card("notes-app", labelled)).toContain('class="on">дважды в день</button>');
  expect(card("site")).toContain("Выбран, но узел спит.");
  expect(card("sauna")).toContain("Не выбран: сам узел не просыпается.");
  expect(card("sauna")).not.toContain('class="on"');
  expect(card("everything", { ...rhythms, looksOn: false })).toContain(
    "Выбран. Взгляды выключены в настройках.",
  );
  expect(card("everything", { ...rhythms, grid: {} })).toContain("Срок назначается.");
});

test("«Жизнь целиком»: the scheme with blocks, arrows, the loop, the shelf and the hint; the card opens by its button", () => {
  for (const theme of ["", "dark"]) render("life", "life", { theme });
  const { page } = render("life", "life");
  expect(page).toContain('class="kc fx"');
  expect(page).toContain("↻ петля");
  expect(page).toContain("Пока ни с чем не связаны");
  expect(page).toContain("Наведи на ценность — останутся её связи.");
  expect(page).toContain('<span class="fl">В фокусе</span>');
  expect(page).toContain('class="app nocard wide');
  expect(page).toMatch(/class="de tn[^"]*" d="M/);
  const chosen = render("life-selected", "life/scheme/rest").page;
  expect(chosen).toContain("Примерить:");
  expect(chosen).toContain("◎ Снять фокус");
  for (const theme of ["", "dark"]) render("links", "life/links", { theme });
  const links = render("links", "life/links").page;
  expect(links).toContain(
    "Определяюще <span>×3 — сильнее, чем ценность влияет на себя сама</span>",
  );
  expect(links).toContain("Слабо <span>×⅓ — связь есть, но не определяющая</span>");
  expect(links).toContain("«недосып портит весь день»");
  expect(links).toContain("<h4>Рычаги<span>сумма названных сил</span></h4>");
  expect(links).toContain("связей без силы, из 13");
  const disputes = render("disputes", "life/disputes").page;
  expect(disputes).toContain("Принципа нет: этот спор ещё никто не решал.");
  expect(disputes).toContain("Применялся 2 раза");
  expect(disputes).toContain("<b>Когда сталкиваются, важнее сон.</b>");
});

test("a value: its picture with the state, the links now, who worked with it, disputes, parts and measure; its card", () => {
  for (const theme of ["", "dark"]) render("value", "v/rest", { theme });
  const { page } = render("value", "v/rest");
  expect(page).toContain("ценность · сам · ◎ в фокусе, до 20 ноября");
  expect(page).toContain("<b>Плохо</b>");
  expect(page).toContain("Что влияет на неё");
  expect(page).toContain("действует");
  expect(render("value-vigor", "v/vigor").page).toContain(
    "Дальше, через «Энтузиазм»: Удовольствие.",
  );
  expect(page).toContain("Кто с ней работал");
  expect(page).toContain('class="sth"');
  expect(page).toContain("Мерило <span>не в порядке: 64");
  expect(page).toContain("<h4>Активность<span>14 дней</span></h4>");
  const draft = render("value-draft", "v/quiet-phone").page;
  expect(draft).toContain("<b>Название черновое.</b>");
  expect(draft).toContain("К ней ещё никто не обращался, и она никого не будила.");
  const talk = render("value-talk", "v/rest/talk").page;
  expect(talk).toContain('data-chat="thr_sleep"');
  expect(render("value-asleep", "v/move/talk").page).toContain(
    "<b>Спит.</b> Хранит определение и принципы, сама никого не будит.",
  );
  const limit = render("limit", "v/docs").page;
  expect(limit).toContain("Ограничение: условие, а не тред.");
  expect(limit).not.toContain("Разговор");
});

test("the day review waits for explicit ratings, moves to done and makes room for the next due review", () => {
  const { page } = render("need", "");
  expect(page).toContain("Что тебе сегодня важнее?");
  expect(page).toContain("по данным — плохо. Нажми, если верно.");
  expect(page).toContain('aria-pressed="false" class="hint">плохо</button>');
  expect(page).toContain(">Заметки</button>");
  expect(page).toContain(">Другое…</button>");
  const done = {
    ...board,
    reviews: { ...board.reviews!, today: { ...board.reviews!.today!, done: true } },
  };
  const after = render("need-reviewed", "", { data: done }).page;
  expect(after).toContain("Обзор месяца");
  expect(after).toContain("связи без силы и открытые споры");
  expect(after).not.toContain("Что тебе сегодня важнее?");
  expect(queueFor(done).done.map((item) => item.kind)).toEqual(["day"]);
});

test("focus on the cards: «◎ Взять в фокус» for ordinary attention, who raised it and «Снять» while in focus", () => {
  expect(render("duty-focus", "n/parents").page).toContain("◎ В фокусе: обзор дня.");
  expect(render("value", "v/rest").page).toContain("◎ В фокусе: ты.");
  expect(render("duty", "n/flat").page).toContain("◎ Взять в фокус");
});

test("a проработка: the guide's conversation with the card of what it is about, and the way back", () => {
  for (const theme of ["", "dark"]) render("guide", "g/rest/thr_guide", { theme });
  const { page } = render("guide", "g/rest/thr_guide");
  expect(page).toContain('data-chat="thr_guide"');
  expect(page).toContain("← К ценности");
  expect(page).toContain("<h4>Уровень</h4>");
  const life = render("guide-life", "g/compass/thr_guide").page;
  expect(life).toContain("← К схеме");
  expect(life).toContain("Рычаги");
});

test("monitoring lists every source, matches global subscriptions and shows a thread's own revisions", () => {
  const general = {
    thread: "thr_outside",
    name: "travel",
    tier: "digest" as const,
    scope: "Flight changes",
    sources: [],
    pending: 1,
    revision: 3,
    updatedAt: 1796216000,
  };
  const mail = {
    ...general,
    thread: "thr_manager",
    name: "invoices",
    tier: "immediate" as const,
    sources: ["mail", "reminders"],
  };
  const source = {
    name: "mail",
    owner: "parents",
    interval: 120,
    healthy: 1796216000,
    error: null,
    failures: 0,
    status: "ok" as const,
    explicitOnly: false,
    pullOnly: false,
  };
  const data = {
    ...board,
    subscriptions: [general, mail],
    subscriptionTitles: { thr_outside: "Trip thread", thr_manager: "Finance thread" },
    monitors: [
      source,
      {
        ...source,
        name: "chat",
        status: "error" as const,
        healthy: null,
        error: "timeout",
        failures: 2,
      },
      { ...source, name: "reminders", explicitOnly: true },
    ],
  };
  const { side, page: directory } = render("directory", "monitoring", { data });
  expect(side).toContain("<span>Мониторинг</span>");
  expect(directory).toContain("Найти тред или тему");
  expect(directory).toContain("Что ему нужно");
  expect(directory).toContain("Открыть тред");
  const sourcePage = (id: string) =>
    render(id, `monitoring/sources/${id}`, { data }).page.split('class="monitor-detail"')[1]!;
  const letter = sourcePage("mail");
  expect(letter).toContain("Родители");
  expect(letter).toContain("2 мин");
  expect(letter).toContain("Последняя успешная проверка");
  expect(letter).toContain("Finance thread");
  expect(letter).not.toContain("Trip thread");
  expect(letter).toContain("по теме");
  const chat = sourcePage("chat");
  expect(chat).toContain("Явных подписчиков пока нет");
  expect(chat).toContain("Неудачных попыток подряд · 2");
  expect(chat).toContain("Ошибка источника");
  const reminders = sourcePage("reminders");
  expect(reminders).toContain("По явной подписке");
  expect(reminders).toContain("Finance thread");
  expect(reminders).not.toContain("Trip thread");
  const task = render("subscriptions", "monitoring/subscriptions/thr_outside", { data }).page;
  for (const word of [
    "Flight changes",
    "Собрать в сводку",
    "По теме в общих каналах",
    "История изменений",
    "Версия 3",
  ])
    expect(task).toContain(word);
  expect(task).not.toContain("invoices");
  const own = renderToStaticMarkup(
    <ThreadSubscriptions board={data} threadId="thr_outside" actions={actions} />,
  );
  expect(own).toContain("Flight changes");
  expect(own).not.toContain("invoices");
  expect(
    renderToStaticMarkup(<ThreadSubscriptions board={data} threadId="other" actions={actions} />),
  ).toContain("пока нет подписок");
  expect(render("no-sources", "monitoring/sources").page).toContain("Источников пока нет.");
  const off = render("collector-off", "monitoring/sources", {
    data: { ...data, collector: false },
  });
  expect(off.page).toContain("Сборщик выключен — новые сигналы не собираются.");
});

test("the thread card names a conversation and distinguishes file opt-in from topic matching", () => {
  const interest = {
    thread: "thr_task",
    name: "telegram",
    scope: "В Telegram название этого диалога — Андрей. Нужен ответ по срокам.",
    sources: ["tg:1"],
    tier: "digest" as const,
    pending: 0,
    revision: 1,
    updatedAt: 1,
  };
  const sub = (sources: string[]) =>
    renderToStaticMarkup(
      <ThreadSubscriptions
        board={{ ...board, subscriptions: [{ ...interest, sources }] }}
        threadId="thr_task"
        actions={actions}
      />,
    );
  expect(sub(["tg:1"])).toContain("Telegram · Андрей");
  interest.scope = "Новые договорённости в переписке с Анна Смирнова (@user).";
  expect(sub(["tg:1"])).toContain("Telegram · Анна Смирнова");
  expect(sub(["tg:1", "wa:personal"])).not.toContain("WhatsApp · Анна Смирнова");
  expect(sub(["vault"])).toContain("Оставить до чтения");
  expect(sub(["files:reports"])).toContain("Оставить до чтения");
  expect(sub([])).toContain("Изменения файлов подключаются отдельно: назови папку.");
});

test("the source directory groups real channels and keeps labels, modes and failures accessible", () => {
  const healthy = {
    owner: "parents",
    interval: 60,
    healthy: NOW / 1000,
    error: null,
    failures: 0,
    status: "ok" as const,
    explicitOnly: false,
    pullOnly: false,
  };
  const monitors = [
    { ...healthy, name: "web:example", label: "Example Forum", explicitOnly: true },
    { ...healthy, name: "web:other", status: "error" as const, error: "timeout", failures: 3 },
    { ...healthy, name: "gmail:work" },
    { ...healthy, name: "vault", explicitOnly: true, pullOnly: true },
    { ...healthy, name: "custom:archive" },
  ];
  const page = render("source-groups", "monitoring/sources/web:example", {
    data: { ...board, monitors },
  }).page;
  for (const label of [
    "Веб, 2",
    "Переписка, 1",
    "Работа, 1",
    "Другие, 1",
    "Example Forum · По явной подписке · Проверка прошла",
    "other · Общий канал · Ошибка источника",
  ]) {
    expect(page).toContain(`aria-label="${label}"`);
  }
  expect(page).toContain('role="tree"');
  expect(page).toContain("<h2>Example Forum</h2>");
  expect(page).toContain("<code>web:example</code>");
});

test("an offline retry keeps the last success and never raises a source or group alarm", () => {
  const sec = NOW / 1000;
  const source = {
    name: "mail",
    status: "retrying" as const,
    explicitOnly: false,
    pullOnly: false,
    interval: 21600,
    owner: "bb",
    healthy: sec - 86400,
    error: null,
    reason: "offline",
    failures: 7,
    lastAttempt: sec,
    lastTick: sec,
    nextDue: sec + 900,
    nextRetry: sec + 900,
  };
  const page = (changes = {}) =>
    render("retry", "monitoring/sources/mail", {
      data: { ...board, monitors: [{ ...source, ...changes }] },
    }).page;
  const retry = page();
  const clock = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });
  expect(retry).toContain(`Повтор в ${clock.format((sec + 900) * 1000)}`);
  expect(retry).toContain("Нет сети");
  expect(retry).toContain("Последняя попытка");
  const dateTime = new Intl.DateTimeFormat("ru", { dateStyle: "short", timeStyle: "short" });
  expect(retry).toContain(dateTime.format(source.healthy * 1000));
  expect(retry).toContain("↻");
  expect(retry).not.toContain("⚠");
  expect(retry).not.toContain('class="monitor-error"');
  expect(page({ lastTick: sec - 240 })).not.toContain("Нет свежих данных");
  const stale = page({ nextRetry: sec - 900, lastTick: sec - 1000, lastAttempt: sec - 1000 });
  for (const word of ["Нет свежих данных", "Ожидает повтора", "Повтор назначен на"])
    expect(stale).toContain(word);
  expect(stale).not.toContain("⚠");
  const failed = page({
    status: "error",
    reason: "auth",
    error: "access denied",
    lastTick: sec - 1000,
  });
  for (const word of [
    "Ошибка источника",
    "⚠",
    'class="monitor-error"',
    "Проблема с доступом",
    "access denied",
    "Нет свежих данных",
  ])
    expect(failed).toContain(word);
  const recovered = page({ status: "ok", reason: null, failures: 0, nextRetry: null });
  expect(recovered).toContain("Проверка прошла");
  expect(recovered).not.toContain("↻");
  const pending = page({
    status: "pending",
    healthy: null,
    lastTick: null,
    nextRetry: null,
    failures: 0,
  });
  for (const word of [
    "Ждёт первой проверки",
    "Время последнего запуска проверок неизвестно",
    "Пока нет",
  ])
    expect(pending).toContain(word);
});

const starterBase = {
  description: "Write code and tests.",
  model: "claude-code/claude-opus-5-5/high",
  fallback: null,
  other: null,
  worktree: true,
  readonly: false,
  canDelegate: false,
  text: "How you work:\n\n1. Read code.\n2. Keep diff small.",
};

const sampleRolesView: RolesView = {
  roles: [
    {
      ...starterBase,
      slug: "developer",
      kind: "executor",
      origin: "modified",
      revision: 3,
      model: "claude-code/claude-opus-5-5/ultracode",
      canDelegate: true,
      text: "How you work:\n\n1. Read AGENTS.md first.\n2. Keep diff small.",
      starter: starterBase,
      runs30: 42,
      overrides30: 3,
      changes: 2,
    },
    {
      slug: "developer-frontend",
      kind: "executor",
      origin: "custom",
      revision: 1,
      description: "Frontend components and stylesheets.",
      model: "antigravity-plus/gemini-pro-orchestrator-neon",
      fallback: null,
      other: null,
      worktree: true,
      readonly: false,
      canDelegate: false,
      text: "",
      starter: null,
      runs30: 9,
      overrides30: 0,
      changes: 1,
    },
    {
      slug: "writer",
      kind: "executor",
      origin: "disabled",
      revision: 1,
      description: "Prepare a draft.",
      model: "codex/gpt-6.2-sol/high",
      fallback: null,
      other: null,
      worktree: false,
      readonly: false,
      canDelegate: false,
      text: "Draft cleanly.",
      starter: {
        description: "Prepare a draft.",
        model: "codex/gpt-6.2-sol/high",
        fallback: null,
        other: null,
        worktree: false,
        readonly: false,
        canDelegate: false,
        text: "Draft cleanly.",
      },
      runs30: 0,
      overrides30: 0,
      changes: 1,
    },
    {
      slug: "guide",
      kind: "system",
      origin: "starter",
      revision: 0,
      description: "Guide conversations.",
      model: null,
      fallback: null,
      other: null,
      worktree: false,
      readonly: false,
      canDelegate: false,
      text: "System guide instructions.",
      starter: null,
      runs30: 5,
      overrides30: 0,
      changes: 0,
    },
  ],
  unassigned30: 14,
  models: [
    "antigravity-plus/gemini-pro-orchestrator-neon",
    "claude-code/claude-opus-5-5/ultracode",
  ],
  review: {
    schedule: "weekly",
    mode: "propose",
    nextAt: NOW + 2 * DAY,
    running: null,
    last: {
      at: NOW - 3600_000,
      threadId: "thr_evo_last",
      outcome: "proposed",
      count: 2,
      summary: "Обнаружены повторяющиеся правки модели у developer и UI-задачи.",
    },
    appliedToday: 1,
  },
  proposals: [
    {
      id: "prop_1",
      at: NOW - 1800_000,
      action: "update",
      slug: "developer",
      reason: "Модель часто меняют вручную.",
      threads: [{ id: "thr_ev1", title: "UI fix task" }],
      after: {
        ...starterBase,
        model: "claude-code/claude-fable-5-2/xhigh",
        canDelegate: true,
        text: "Updated instructions.",
      },
      changedAfter: NOW - 600_000,
      blocked: null,
    },
    {
      id: "prop_2",
      at: NOW - 1200_000,
      action: "create",
      slug: "researcher-deep",
      reason: "Долгие исследования без роли.",
      threads: [{ id: "thr_raw9", title: null }],
      after: {
        description: "Deep multi-source investigation.",
        model: "claude-code/claude-opus-5-5/xhigh",
        fallback: null,
        other: null,
        worktree: false,
        readonly: true,
        canDelegate: false,
        text: "Verify every primary claim.",
      },
      changedAfter: null,
      blocked: null,
    },
  ],
};

test("roles routes never collide with slug names like new or history", () => {
  expect(route("roles")).toEqual({
    page: "roles",
    view: "catalog",
    selected: null,
    edit: false,
  });
  expect(route("roles/catalog/developer")).toEqual({
    page: "roles",
    view: "catalog",
    selected: "developer",
    edit: false,
  });
  expect(route("roles/catalog/new/edit")).toEqual({
    page: "roles",
    view: "catalog",
    selected: "new",
    edit: true,
  });
  expect(route("roles/catalog/history")).toEqual({
    page: "roles",
    view: "catalog",
    selected: "history",
    edit: false,
  });
  expect(route("roles/new")).toEqual({
    page: "roles",
    view: "new",
    selected: null,
    edit: false,
  });
  expect(route("roles/review/prop_1")).toEqual({
    page: "roles",
    view: "review",
    selected: "prop_1",
    edit: false,
  });
  expect(route("roles/history/developer-frontend")).toEqual({
    page: "roles",
    view: "history",
    selected: "developer-frontend",
    edit: false,
  });
});

test("Roles section renders sidebar counters, catalog groups, form states, review proposals and empty states", () => {
  const rolesQuery: RolesQuery = {
    data: sampleRolesView,
    error: null,
    refetch() {},
  };

  const catalog = render("roles-catalog", "roles/catalog/developer-frontend", {
    roles: rolesQuery,
  });
  expect(catalog.side).toContain("1 сегодня");
  expect(catalog.side).toContain("2 предложения пересмотра");
  expect(catalog.side).toContain('class="pin sel"');
  expect(catalog.page).toContain("antigravity-plus/<wbr/>gemini-pro-orchestrator-neon");
  expect(catalog.page).toContain("Без роли · 14 запусков");
  expect(catalog.page).toContain("Инструкции нет: роль задаёт только модель и флаги.");
  expect(catalog.page).toContain("Удалить роль…");
  expect(catalog.page).toContain("Отключённые");
  expect(catalog.page).toContain('aria-label="Вернуть роль writer"');

  const modifiedView = render("roles-mod", "roles/catalog/developer", { roles: rolesQuery });
  expect(modifiedView.page).toContain("Есть предложение пересмотра.");
  expect(modifiedView.page).toContain("Сбросить к стартовой");
  expect(modifiedView.page).toContain("Отключить роль");
  expect(modifiedView.page).toContain("История роли · 2 изменения");

  const systemView = render("roles-sys", "roles/catalog/guide", { roles: rolesQuery });
  expect(systemView.page).toContain("Системная роль.");
  expect(systemView.page).not.toContain("Отключить роль");

  const systemEdit = render("roles-sys-edit", "roles/catalog/guide/edit", { roles: rolesQuery });
  expect(systemEdit.page).toContain("rl-editing");
  expect(systemEdit.page).not.toContain("Запасная и другая модель");
  expect(systemEdit.page).not.toContain("rl-flags");

  const newForm = render("roles-new", "roles/new", { roles: rolesQuery });
  expect(newForm.page).toContain("<h2>Новая роль</h2>");
  expect(newForm.page).toContain("Создать роль");
  expect(newForm.page).toContain('role="switch"');

  const missingRole = render("roles-gone", "roles/catalog/missing", { roles: rolesQuery });
  expect(missingRole.page).toContain("Роли «missing» больше нет.");

  const reviewPage = render("roles-review", "roles/review/prop_1", { roles: rolesQuery });
  expect(reviewPage.page).toContain("UI fix task");
  expect(reviewPage.page).toContain("thr_raw9");
  expect(reviewPage.page).toContain("После этого предложения роль меняли вручную");
  expect(reviewPage.page).toContain("Предложения <span>2</span>");
  expect(reviewPage.page).toContain("Пересмотреть сейчас");
  expect(reviewPage.page).toContain("Автопересмотр");

  const runningReview: RolesQuery = {
    data: {
      ...sampleRolesView,
      proposals: [],
      review: {
        ...sampleRolesView.review,
        running: { threadId: "thr_run1", startedAt: NOW, focus: "задачи без роли" },
      },
    },
    error: null,
    refetch() {},
  };
  const runningHtml = render("roles-running", "roles/review", { roles: runningReview });
  expect(runningHtml.page).toContain("Пересмотр идёт");
  expect(runningHtml.page).toContain("Фокус: задачи без роли.");
  expect(runningHtml.page).toContain("Открыть тред пересмотра");

  const applyEmpty: RolesQuery = {
    data: {
      ...sampleRolesView,
      proposals: [],
      review: { ...sampleRolesView.review, mode: "apply" },
    },
    error: null,
    refetch() {},
  };
  expect(render("roles-apply-empty", "roles/review", { roles: applyEmpty }).page).toContain(
    "Предложения не копятся",
  );

  const neverRun: RolesQuery = {
    data: {
      ...sampleRolesView,
      proposals: [],
      review: {
        schedule: "off",
        mode: "propose",
        nextAt: null,
        running: null,
        last: null,
        appliedToday: 0,
      },
    },
    error: null,
    refetch() {},
  };
  expect(render("roles-never-run", "roles/review", { roles: neverRun }).page).toContain(
    "Предложений пока нет",
  );

  const loadingHtml = renderToStaticMarkup(
    <RolesPage
      roles={{ data: undefined, error: null, refetch() {} }}
      at={{ page: "roles", view: "catalog", selected: null, edit: false }}
      threads={{ status: "loading" }}
      now={NOW}
      actions={actions}
    />,
  );
  expect(loadingHtml).toContain("Загружаю роли…");

  const historyHtml = renderToStaticMarkup(
    <HistoryTab
      roles={rolesQuery}
      slugFilter="developer"
      threads={{ status: "loading" }}
      now={NOW}
      actions={actions}
      notify={() => {}}
    />,
  );
  expect(historyHtml).toContain("Роль: <b>developer</b>");
  expect(historyHtml).toContain("Загружаю историю…");
});
