import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { needQueue } from "./need-queue";
import { DAY, exportSchema, questions, rhythmName, standing, type Board } from "./board";
import {
  dueTicks,
  dutyRows,
  Index,
  journalLine,
  journalToday,
  levers,
  looksPerDay,
  rhythmLabels,
  rhythmRows,
  sheet,
  trial,
  UI,
  unfolded,
  unnamed,
  valueRows,
  watch,
  lanes,
  activity,
  measureLine,
  rootKey,
} from "./nodes";

const text = readFileSync(`${import.meta.dir}/fixtures/export.json`, "utf8");
const board: Board = {
  ...exportSchema.parse(JSON.parse(text)),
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
const ix = new Index(board, NOW);
const plain = (line: string | null | undefined) => line?.replace(/ /g, " ");

test("the value root comes from the export, whatever its key", () => {
  expect(rootKey(board)).toBe("compass");
  expect(ix.tops().map((node) => node.key)).not.toContain("compass");
  const renamed = JSON.parse(text.replaceAll('"compass"', '"all-of-it"'));
  expect(new Index({ ...board, ...exportSchema.parse(renamed) }, NOW).root).toBe("all-of-it");
  expect(
    new Index({ ...board, roots: { responsibilities: null, values: null } }, NOW).tops(),
  ).toEqual([]);
});

test("the export as round 11 serves it reads: limits, several parents, the journal in its final kinds", () => {
  expect(ix.node("rest")!.inside).toEqual(["vigor", "drive"]);
  expect(ix.node("docs")!.kind).toBe("limit");
  expect(board.journal.map((entry) => journalLine(ix, entry).kind)).toEqual([
    "trigger",
    "sprout",
    "focus",
    "principle",
    "default",
    "sleep",
  ]);
});

test("«Ценности»: values without a parent ranked by focus, then worse first, the sleeping last; limits apart; nothing open by default", () => {
  const { rows, limits } = valueRows(ix, UI, null);
  expect(rows.map((row) => row.node.title)).toEqual([
    "Удовольствие",
    "Энтузиазм",
    "Бодрость",
    "Выбор",
    "Тишина",
    "Близкие люди",
    "Досуг",
    "Доходы",
    "Лёгкость",
  ]);
  expect(limits.map((row) => row.node.title)).toEqual(["Документы", "Одна машина"]);
  const vigor = rows.find((row) => row.node.key === "vigor")!;
  expect(vigor).toMatchObject({ open: false, hasKids: true, insideBad: ["Отдых"] });
  const drive = rows.find((row) => row.node.key === "drive")!;
  expect(drive.insideBad).toEqual([]);
  expect(rows.find((row) => row.node.key === "quiet")!.dispute).toBe(true);
});

test("an open value stands under each of its parents, and the rows above it open by themselves", () => {
  const { rows } = valueRows(ix, UI, "rest");
  const rests = rows.filter((row) => row.node.key === "rest");
  expect(rests.map((row) => row.id)).toEqual(["v/vigor/rest"]);
  expect(rests[0]).toMatchObject({ depth: 1, focus: true, multi: ["Бодрость", "Энтузиазм"] });
  const both = valueRows(ix, { ...UI, flipped: new Set(["v/drive"]) }, "rest").rows.filter(
    (row) => row.node.key === "rest",
  );
  expect(both.map((row) => row.id)).toEqual(["v/drive/rest", "v/vigor/rest"]);
});

test("the funnel keeps values below «ровно», in focus, with an open dispute or a draft title; search keeps titles and their parents", () => {
  const hot = valueRows(ix, { ...UI, important: true }, null);
  expect(hot.rows.map((row) => row.node.title)).toEqual([
    "Удовольствие",
    "Энтузиазм",
    "Отдых",
    "Бодрость",
    "Отдых",
    "Тишина",
    "Телефон не дёргает",
    "Лёгкость",
  ]);
  expect(valueRows(ix, { ...UI, query: "  ОТДЫХ " }, null).rows.map((row) => row.id)).toEqual([
    "v/drive",
    "v/drive/rest",
    "v/vigor",
    "v/vigor/rest",
  ]);
});

test("«Ответственности»: the tree with sprouts raised onto closed branches; a selected node opens its branch and no other closes; the funnel keeps sprouts and focus", () => {
  const rows = dutyRows(ix, UI);
  expect(rows.map((row) => row.title)).toEqual(["Всё", "Дом", "Продукты", "Сауна"]);
  expect(rows.find((row) => row.title === "Дом")!).toMatchObject({
    open: false,
    sproutInside: true,
  });
  const home = unfolded(ix, UI.flipped, "parents");
  expect(dutyRows(ix, { ...UI, flipped: home }).map((row) => row.title)).toEqual([
    "Всё",
    "Дом",
    "Квартира",
    "Родители",
    "Спорт",
    "Ужины",
    "Продукты",
    "Сауна",
  ]);
  expect(unfolded(ix, home, "flat")).toBe(home);
  const both = unfolded(ix, home, "notes-app");
  expect(dutyRows(ix, { ...UI, flipped: both }).map((row) => row.title)).toEqual([
    "Всё",
    "Дом",
    "Квартира",
    "Родители",
    "Спорт",
    "Ужины",
    "Продукты",
    "Заметки",
    "Сайт",
    "Сауна",
  ]);
  const closed = new Set(["r/everything"]);
  expect(dutyRows(ix, { ...UI, flipped: closed }).map((row) => row.title)).toEqual(["Всё"]);
  expect([...unfolded(ix, closed, "household")]).toEqual([]);
  expect(dutyRows(ix, { ...UI, important: true }).map((row) => row.title)).toEqual([
    "Всё",
    "Дом",
    "Родители",
    "Ужины",
  ]);
});

test("a rhythm's labels at three lengths; the short one is д, н, 2н, м, 10д, соб, «своё» for a BB schedule's label, or a dash", () => {
  expect(
    (["события", "день", "неделя", "месяц", 14, 10, "дважды в день", null] as const).map(
      (rhythm) => rhythmLabels(rhythm).short,
    ),
  ).toEqual(["соб", "д", "н", "м", "2н", "10д", "своё", "—"]);
  expect(rhythmLabels(14)).toEqual({ full: "2 недели", mid: "2 нед", short: "2н" });
  expect(rhythmLabels(10)).toEqual({ full: "10 дн.", mid: "10 дн", short: "10д" });
  expect(rhythmLabels("месяц")).toEqual({ full: "месяц", mid: "мес", short: "м" });
  expect([7, 21, 3].map(rhythmName)).toEqual(["1 неделя", "3 недели", "3 дн."]);
});

test("one reason, the first that holds, says why the plugin does not wake a node", () => {
  const node = { level: "сам", sprout: null, threadId: "thr", rhythm: "неделя" } as const;
  expect(standing(node)).toBeNull();
  expect(standing({ ...node, rhythm: 14 })).toBeNull();
  expect(standing({ ...node, sprout: { by: "root", at: "" }, level: "спит" })).toBe(
    "после «Оставить»",
  );
  expect(standing({ ...node, level: "спит", threadId: null })).toBe("спит");
  expect(standing({ ...node, level: null })).toBe("спит");
  expect(standing({ ...node, threadId: null, rhythm: null })).toBe("нет треда");
  expect(standing({ ...node, rhythm: null })).toBe("ритм не выбран");
  expect(standing({ ...node, rhythm: "события" })).toBe("по событию");
  const bound = { ...node, rhythm: "дважды в день", rhythmAutomation: "auto_1" };
  expect(standing(bound, { auto_1: "on" })).toBe("своё расписание BB");
  expect(standing(bound, { auto_1: "paused" })).toBe("своё расписание на паузе");
  expect(standing(bound)).toBe("своё расписание недоступно");
});

const at = (days: number) => NOW + days * DAY;
const look = (
  key: string,
  due: number,
  result: Board["looks"][number]["result"],
  started: number | null = due,
  ended: number | null = started,
) => ({
  key,
  due: at(due),
  sentAt: at(due),
  startedAt: started === null ? null : at(started),
  endedAt: ended === null ? null : at(ended),
  result,
});
const live: Board = {
  ...board,
  looksOn: true,
  asking: ["thr_flat"],
  automations: { auto_notes: "on" },
  grid: {
    everything: { since: at(-12), due: at(4) },
    household: { since: at(-30), due: at(2) },
    fitness: { since: at(-1.7), due: at(-0.5) },
    parents: { since: at(-30), due: at(13) },
    flat: { since: at(-40), due: at(5) },
  },
  looks: [
    look("everything", -17, "same", -16.5),
    look("everything", -3, "now"),
    look("household", -5, "unfinished"),
    look("household", 0, null, null, null),
    look("flat", -2, "asked"),
    look("parents", -1, null, -1, null),
  ],
  runs: [
    { key: "everything", at: at(-9) },
    { key: "notes-app", at: at(-4) },
  ],
  observed: [
    { from: at(-10), to: at(-5) },
    { from: at(-3), to: null },
  ],
};
const open = { ...UI, flipped: new Set(["r/everything/household", "r/everything/products"]) };
const rowsOf = (data: Board) =>
  Object.fromEntries(rhythmRows(new Index(data, NOW), open).map((row) => [row.node.key, row]));

test("the dues of a strip: behind now the answered ones and the grid since the node joined it, ahead the grid unless the rhythm stands", () => {
  const grid = { period: 7 * DAY, since: at(-13), due: at(2), ahead: true };
  expect(dueTicks({ dues: [at(-26)], grid }, at(-42), at(10), NOW)).toEqual({
    past: [at(-26), at(-12), at(-5)],
    next: at(2),
    ahead: [at(9)],
  });
  expect(dueTicks({ dues: [at(-26)], grid }, at(-21), at(1), NOW)).toEqual({
    past: [at(-12), at(-5)],
    next: null,
    ahead: [],
  });
  expect(dueTicks({ dues: [], grid: { ...grid, ahead: false } }, at(-42), at(10), NOW)).toEqual({
    past: [at(-12), at(-5)],
    next: null,
    ahead: [],
  });
  expect(
    dueTicks({ dues: [at(-5)], grid: { ...grid, due: at(-5) } }, at(-42), at(10), NOW),
  ).toEqual({
    past: [at(-12)],
    next: at(-5),
    ahead: [at(2), at(9)],
  });
  expect(dueTicks({ dues: [at(-3)], grid: null }, at(-42), at(10), NOW)).toEqual({
    past: [at(-3)],
    next: null,
    ahead: [],
  });
});

test("«Ритмы»: a mark only for a look whose turn began, dues only where the plugin wakes the node, and one reason in place of the next due", () => {
  const rows = rowsOf(live);
  expect(Object.keys(rows)).toEqual(
    dutyRows(new Index(live, NOW), open).map((row) => row.node.key),
  );
  expect(Object.values(rows).map((row) => [row.title, row.by, row.off, row.next.text])).toEqual([
    ["Всё", "owner", false, "вт 17 ноя"],
    ["Дом", "delegated", false, "вс 15 ноя"],
    ["Квартира", "delegated", false, "ждёт твоего ответа"],
    ["Родители", "owner", false, "идёт сейчас"],
    ["Спорт", "owner", false, "вчера"],
    ["Ужины", "owner", true, "после «Оставить»"],
    ["Продукты", "owner", false, "по событию"],
    ["Заметки", "owner", true, "своё расписание BB"],
    ["Сайт", "owner", true, "спит"],
    ["Сауна", "none", false, "ритм не выбран"],
  ]);
  expect(rows.everything!.marks).toEqual([
    { at: at(-16.5), kind: "same" },
    { at: at(-3), kind: "now" },
    { at: at(-9), kind: "run" },
  ]);
  expect(rows.everything!.dues).toEqual([at(-17), at(-3)]);
  expect(rows.household!.marks).toEqual([{ at: at(-5), kind: "unfinished" }]);
  expect(rows.household!.dues).toEqual([at(-5), at(0)]);
  expect(rows.fitness!.marks).toEqual([]);
  expect(rows.fitness!.last).toBeNull();
  expect(rows.parents!.marks).toEqual([{ at: at(-1), kind: "going" }]);
  expect(rows["notes-app"]!.marks).toEqual([{ at: at(-4), kind: "run" }]);
  expect(rows.everything!.grid).toEqual({
    period: 7 * DAY,
    since: at(-12),
    due: at(4),
    ahead: true,
  });
  expect(rows.flat!.grid).toMatchObject({ period: 30 * DAY, ahead: false });
  for (const key of ["dinners", "products", "notes-app", "site", "sauna"])
    expect(rows[key]!.grid).toBeNull();
  expect(rows.everything!.last).toEqual({
    day: "10 ноя",
    result: "обновил «Сейчас»",
    now: "План на декабрь собран.",
  });
  expect(rows.household!.last).toEqual({ day: "8 ноя", result: "ход не завершился", now: "" });
  const listed = { ...live, looks: [look("household", -5, "now")] };
  expect(rowsOf(listed).household!.last!.now).toBe("Аренда продлевается в декабре.");
  const bulleted = {
    ...listed,
    nodes: listed.nodes.map((node) =>
      node.key === "household" ? { ...node, now: "- Кот записан к врачу.\n- Аренда." } : node,
    ),
  };
  expect(rowsOf(bulleted).household!.last!.now).toBe("Кот записан к врачу.");
  expect(rows.flat!.last).toEqual({ day: "11 ноя", result: "спросил тебя", now: "" });

  const paused = rowsOf({ ...live, automations: { auto_notes: "paused" } });
  expect(paused["notes-app"]!.next).toEqual({ text: "своё расписание на паузе", why: true });
  expect(rowsOf({ ...live, automations: {} })["notes-app"]!.next.text).toBe(
    "своё расписание недоступно",
  );
  expect(rowsOf({ ...live, grid: {} }).everything!.next.text).toBe("срок назначается");

  const off = rowsOf({ ...live, looksOn: false });
  expect(Object.values(off).map((row) => row.grid)).toEqual(Array(10).fill(null));
  expect(Object.values(off).map((row) => row.next.text)).toEqual([
    "—",
    "—",
    "—",
    "—",
    "—",
    "после «Оставить»",
    "по событию",
    "своё расписание BB",
    "спит",
    "ритм не выбран",
  ]);
  expect(off.everything!.off).toBe(true);
  expect(off.everything!.marks).toHaveLength(3);
  expect(off.everything!.dues).toEqual([at(-17), at(-3)]);
});

test("a stretch the plugin did not run in is told apart from a quiet one: before it first ran, and between its runs", () => {
  expect(watch(live, at(-21), NOW)).toEqual({
    gaps: [
      { from: at(-21), to: at(-10) },
      { from: at(-5), to: at(-3) },
    ],
    seen: [
      { from: at(-10), to: at(-5) },
      { from: at(-3), to: NOW },
    ],
  });
  expect(watch(live, at(-4), NOW)).toEqual({
    gaps: [{ from: at(-4), to: at(-3) }],
    seen: [{ from: at(-3), to: NOW }],
  });
  expect(watch(board, at(-21), NOW)).toEqual({ gaps: [{ from: at(-21), to: NOW }], seen: [] });
});

test("the looks a day: the periods of the nodes the plugin wakes, whatever the switch says", () => {
  expect(looksPerDay(new Index(live, NOW))).toBe("1,4 взгляда");
  expect(looksPerDay(new Index({ ...live, looksOn: false, grid: {} }, NOW))).toBe("1,4 взгляда");
  expect(looksPerDay(new Index(board, NOW))).toBe("1,4 взгляда");
});

test("«Нужен ты» counts live questions and the day’s review, never the backlog or optional reviews", () => {
  const active = {
    id: "thr_a",
    displayTitle: "Деплой",
    hasPendingInteraction: true,
    status: "active",
    runtimeStatus: "active",
    isHidden: false,
    isArchived: false,
    queuedWork: "none",
    latestAttentionAt: NOW,
  } as const;
  const feed = { cards: [], marks: [], receipts: [], issue: null };
  expect(needQueue(board.reviews, [active], [], feed, NOW).count).toBe(2);
  expect(
    needQueue(
      { ...board.reviews!, today: { ...board.reviews!.today!, done: true } },
      [active],
      [],
      feed,
      NOW,
    ).count,
  ).toBe(1);
  expect(needQueue(null, [], [], feed, NOW).count).toBe(0);
});

test("the journal: by day, the node apart from its text, «Переиграть» a principle, «Отменить» the rest, nothing for what cannot be undone", () => {
  const lines = board.journal.map((entry) => journalLine(ix, entry));
  expect(lines.map((line) => [line.day, line.node?.title, line.text, line.action])).toEqual([
    [
      "Сегодня",
      "Спорт",
      "Его разбудила ценность «Отдых»: проверить, что сбило сон на этой неделе",
      null,
    ],
    ["Сегодня", "Ужины", "новый росток «Ужины» — чтобы ужины планировались заранее", "Отменить"],
    ["Сегодня", "Близкие люди", "Фокус на «Близкие люди» кончился", null],
    ["Вчера", "Родители", "Из двух рейсов выбрал дневной", "Переиграть"],
    [
      "11 ноября",
      "Квартира",
      "срок вопроса вышел, применён вариант по умолчанию «Позвать мастера»",
      "Отменить",
    ],
    ["10 ноября", "Сайт", "усыплён «Сайт» — две недели ничего не происходило", null],
  ]);
  expect(lines[3]).toMatchObject({
    principle: "Когда сталкиваются, важнее сон.",
    dispute: { id: "rest~choice" },
    words: true,
  });
  expect(lines[5]!.undone).toEqual({ words: null });
  expect(journalToday(ix)).toBe(3);
});

test("the scheme: a block per value without a parent and per limit, parts as chips, links laid out from sources to what they move", () => {
  const { blocks, edges, shelf } = sheet(ix);
  expect(shelf.map((node) => node.title)).toEqual(["Досуг", "Лёгкость"]);
  const at = (key: string) => blocks.find((block) => block.node.key === key)!;
  expect(at("docs").x).toBe(16);
  expect(at("one-car").x).toBe(16);
  expect(at("delight").x).toBeGreaterThan(at("drive").x);
  expect(at("drive").x).toBeGreaterThan(at("vigor").x);
  expect(at("vigor").chips.map((node) => node.title)).toEqual(["Отдых"]);
  expect(at("vigor").rest.map((node) => node.title)).toEqual(["Движение"]);
  const fromVigor = edges.find((edge) => edge.id === "vigor>delight")!;
  expect(fromVigor).toMatchObject({ tone: "n", strength: 3 });
  expect(fromVigor.keys).toContain("rest");
  expect(edges.filter((edge) => edge.loop).map((edge) => edge.id)).toEqual(["company>delight"]);
  expect(edges.find((edge) => edge.id === "company>delight")!.tone).toBe("p");
  expect(edges.find((edge) => edge.id === "docs>choice")!).toMatchObject({
    tone: "n",
    strength: 0,
  });
});

test("the scheme keeps the places it is given; a block without one takes a free spot near its links, never on another block", () => {
  const overlaps = (blocks: ReturnType<typeof sheet>["blocks"]) =>
    blocks.some((a, i) =>
      blocks.some(
        (b, j) => i < j && a.x < b.x + 160 && b.x < a.x + 160 && a.y < b.y + b.h && b.y < a.y + a.h,
      ),
    );
  expect(overlaps(sheet(ix).blocks)).toBe(false);
  const placed = sheet(
    ix,
    new Map([
      ["delight", { x: 16, y: 12 }],
      ["quiet", { x: 400, y: 300 }],
    ]),
  );
  const at = (key: string) => placed.blocks.find((block) => block.node.key === key)!;
  expect([at("delight").x, at("delight").y, at("quiet").x, at("quiet").y]).toEqual([
    16, 12, 400, 300,
  ]);
  expect(overlaps(placed.blocks)).toBe(false);
  expect(placed.width).toBe(Math.max(...placed.blocks.map((block) => block.x + 160)) + 16);
  const edge = placed.edges.find((one) => one.id === "drive>delight")!;
  expect(edge.d).toMatch(/^M[\d.]+ [\d.]+C/);
});

test("the «Примерка»: a shift travels along the links in the share of their strength, three steps out, small ones unshown", () => {
  const shift = trial(ix, "rest", 1);
  expect(shift.get("delight")).toBeCloseTo(3);
  expect(shift.get("quiet")).toBeCloseTo(3);
  expect(shift.get("drive")).toBeCloseTo(1);
  expect(shift.has("company")).toBe(false);
  expect(trial(ix, "rest", -2).size).toBe(0);
});

test("the card of «Жизнь целиком»: the levers by named strength, and what is not named yet", () => {
  expect(
    levers(ix).map((lever) => [lever.node.title, Math.round(lever.weight * 100) / 100]),
  ).toEqual([
    ["Отдых", 6],
    ["Близкие люди", 3],
    ["Бодрость", 1],
    ["Энтузиазм", 1],
    ["Доходы", 0.33],
  ]);
  const open = unnamed(ix);
  expect(open.disputes.map((dispute) => dispute.id)).toEqual(["vse-ponemnogu~dovesti-odno"]);
  expect(open.weak).toEqual({ count: 5, of: 13 });
  expect(open.drafts.map((node) => node.title)).toEqual(["Телефон не дёргает", "Лёгкость"]);
  expect(open.lone.map((node) => node.title)).toEqual([
    "Движение",
    "Телефон не дёргает",
    "Запас на полгода",
    "Досуг",
    "Лёгкость",
  ]);
});

test("a value up close: who worked with it by day, its activity, its measure", () => {
  const rest = lanes(ix, "rest");
  expect(rest.map((lane) => [lane.title, lane.rel])).toEqual(
    [
      ["Спорт", "действует · спросил 1 · разбужен 1"],
      ["Родители", "спросил 1"],
      ["Ты", "разговоры и твои оценки"],
      ["Данные", "оценки по данным"],
      ["Обзоры", "оценки в обзорах"],
    ].toSorted(
      (a, b) =>
        ["Спорт", "Родители", "Ты", "Обзоры", "Данные"].indexOf(a[0]!) -
        ["Спорт", "Родители", "Ты", "Обзоры", "Данные"].indexOf(b[0]!),
    ),
  );
  expect(rest[0]!.cells[13]!.map((event) => event.kind)).toEqual(["trigger"]);
  expect(activity(ix, "rest")).toMatchObject({ asked: 2, woke: 1, assessed: 3 });
  expect(plain(measureLine(ix, ix.node("rest")!))).toBe(
    "не в порядке: 64 % при цели от 70 %, 13 ноября",
  );
  expect(plain(measureLine(ix, ix.node("reserve")!))).toBe("в пути: 7 013 из 100 000 $");
  expect(lanes(ix, "leisure")).toEqual([]);
});

test("questions are counted in Russian", () => {
  expect([1, 2, 5, 11, 21, 104].map(questions)).toEqual([
    "1 вопрос",
    "2 вопроса",
    "5 вопросов",
    "11 вопросов",
    "21 вопрос",
    "104 вопроса",
  ]);
});
