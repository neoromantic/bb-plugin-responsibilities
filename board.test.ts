import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { exportSchema, questions, type Board } from "./board";
import {
  dutyRows,
  Index,
  journalLine,
  journalToday,
  levers,
  needCount,
  sheet,
  trial,
  UI,
  unfolded,
  unnamed,
  valueRows,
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

test("«Нужен ты» counts BB's open questions and the day's review while it waits", () => {
  const requests = [{ threadId: "thr_a", title: "Деплой" }];
  expect(needCount(board, requests)).toBe(2);
  expect(
    needCount(
      { ...board, reviews: { ...board.reviews!, today: { ...board.reviews!.today!, done: true } } },
      requests,
    ),
  ).toBe(1);
  expect(needCount({ ...board, reviews: null }, [])).toBe(0);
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
