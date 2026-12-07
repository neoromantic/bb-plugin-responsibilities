import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { exportSchema, type Board } from "./board";
import type { Threads } from "./duties";
import { Index, UI, unfolded, type Request, type Ui } from "./nodes";
import { ThreadSubscriptions } from "./monitoring";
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
};
const NOW = Date.parse("2026-11-13T08:00:00.000Z");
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
  openUrl() {},
  subscriptionHistory: async () => [],
  createRoot: nothing,
  undo: nothing,
  setLevel: nothing,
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

function render(
  name: string,
  subPath: string,
  {
    theme = "",
    ui = UI,
    data = board,
    requests = [],
    threads = { status: "loading" },
    now = NOW,
  }: {
    theme?: string;
    ui?: Ui;
    data?: Board;
    requests?: Request[];
    threads?: Threads;
    now?: number;
  } = {},
) {
  const side = renderToStaticMarkup(
    <Sidebar
      board={data}
      requests={requests}
      threads={threads}
      now={now}
      ui={ui}
      setUi={() => {}}
      subPath={subPath}
      actions={actions}
    />,
  );
  const page = renderToStaticMarkup(
    <Page
      board={data}
      requests={requests}
      threads={threads}
      now={now}
      subPath={subPath}
      actions={actions}
      chat={chat}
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
  expect(side).toContain('<span>Нужен ты</span><span class="cnt">1</span>');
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
  expect(duties("activity", { threads: { status: "loading" } }).side).toContain("Читаю треды…");
  expect(duties("activity", { threads: { status: "error" } }).side).toContain(
    "Не получилось прочитать треды BB",
  );
  const changed = duties("changed", { threads: { status: "error" } }).side;
  expect(changed.match(/class="grp">[^<]+/g)).toEqual(['class="grp">Без даты']);
  expect(changed.match(/class="dl-row/g)).toHaveLength(10);
});

test("«Нужен ты»: BB's open questions, the day's review and the due reviews; a first responsibility to create when there are no nodes", () => {
  const requests = [{ threadId: "thr_a", title: "Проверка сайта" }];
  const { page } = render("need", "", { requests });
  expect(page).toContain("2 вопроса.");
  expect(page).toContain("Вопросы и подтверждения BB");
  expect(page).toContain("Проверка сайта");
  expect(page).toContain("Обзор дня");
  expect(page).not.toContain("Узлов пока нет.");
  expect(page).not.toMatch(/thr_|j_/);
  const empty = render("need-empty", "", { data: { ...board, reviews: null } }).page;
  expect(empty).toContain("Вопросов нет. Всё, что решено без тебя, — в журнале.");
  const first = render("need-first", "", { data: { ...board, nodes: [], reviews: null } }).page;
  expect(first).toContain("Узлов пока нет.");
  expect(first).toContain('aria-label="Название первой ответственности"');
});

function renderTab(
  name: string,
  requests: Request[],
  { theme = "", data = board }: { theme?: string; data?: Board } = {},
) {
  const tab = renderToStaticMarkup(<NeedTab board={data} requests={requests} actions={actions} />);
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

test("«Нужен ты» beside a thread: BB's open questions and the day's review as one line", () => {
  const requests = [{ threadId: "thr_a", title: "Проверка сайта" }];
  for (const theme of ["", "dark"]) renderTab("tab", requests, { theme });
  const tab = renderTab("tab", requests);
  expect(tab).toContain("Проверка сайта");
  expect(tab).toContain('<div class="wt">Обзор дня не пройден</div>');
  expect(tab).not.toContain("Обзор месяца");
  expect(tab).not.toMatch(/thr_/);
  const done = {
    ...board,
    reviews: { ...board.reviews!, today: { ...board.reviews!.today!, done: true } },
  };
  expect(renderTab("tab-reviewed", [], { data: done })).not.toContain("Обзор дня");
  const empty = renderTab("tab-empty", [], { data: { ...board, reviews: null } });
  expect(empty).toContain('<p class="lead">Вопросов нет.</p>');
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

test("the day's review: what matters today, how the values of the day are with the data prefilled; once done, one line with «Отменить»", () => {
  const { page } = render("need", "");
  expect(page).toContain("<h3>Что тебе сегодня важнее?</h3>");
  expect(page).toContain("по данным — плохо. Верно?");
  expect(page).toMatch(
    /Отдых<small>по данным — плохо\. Верно\?<\/small><\/span><span class="try"><button type="button" class="on">плохо<\/button>/,
  );
  expect(page).toContain(">Заметки</button>");
  const done = {
    ...board,
    reviews: { ...board.reviews!, today: { ...board.reviews!.today!, done: true } },
  };
  const after = render("need-reviewed", "", { data: done }).page;
  expect(after).toContain("<b>Обзор дня:</b> пройден; сегодня в фокусе — Родители");
  expect(after).not.toContain("Что тебе сегодня важнее?");
  expect(page).toContain(">Другое…</button>");
  expect(page).toContain(
    '<div class="wt">Обзор месяца</div><div class="ws">связи без силы и открытые споры</div>',
  );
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
