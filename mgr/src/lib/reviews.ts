import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Measures, reading } from "../keeper/state";
import {
  type Card,
  children,
  type Focus,
  focusOf,
  guarded,
  loadCards,
  responsibilityRoot,
  saveCard,
  type StateWord,
  valueRoot,
  WIRING,
} from "./cards";
import { dayName, setFocus } from "./focus";
import { at, readJson, stamp, today, VAULT, write, writeJson } from "./home";
import { type Answered, entries, type Entry, record } from "./journal";
import { assess, assessmentsFile, isValue, stateWord } from "./values";

const RHYTHMS = [
  { id: "day", about: "что важнее сегодня и ценности по дню" },
  { id: "week", about: "как остальные ценности" },
  { id: "month", about: "связи без силы и открытые споры" },
  { id: "quarter", about: "пересмотр ценностей и приоритетов" },
  { id: "year", about: "пересмотр ценностей и приоритетов на год" },
] as const;
export type RhythmId = (typeof RHYTHMS)[number]["id"];
export const SCOPES: RhythmId[] = RHYTHMS.map((rhythm) => rhythm.id).filter((id) => id !== "day");

export const addDays = (day: string, days: number) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
const month = (day: string, months: number) => {
  const [y, m] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + months, 1)).toISOString().slice(0, 10);
};
export function start(id: RhythmId, day: string) {
  const [y, m] = day.split("-").map(Number);
  if (id === "day") return day;
  if (id === "week") return addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));
  if (id === "month") return month(day, 0);
  if (id === "quarter") return month(`${y}-${String(m - ((m - 1) % 3)).padStart(2, "0")}-01`, 0);
  return `${y}-01-01`;
}
const after = (id: RhythmId, day: string) =>
  id === "day"
    ? addDays(day, 1)
    : id === "week"
      ? addDays(start(id, day), 7)
      : month(start(id, day), { month: 1, quarter: 3, year: 12 }[id]);

const TAKEN = at("state/reviews.json");
type Taken = Partial<Record<RhythmId | "since", string>>;
export const takeUp = (ids: RhythmId[]) =>
  writeJson(TAKEN, {
    ...readJson<Taken>(TAKEN, {}),
    ...Object.fromEntries(ids.map((id) => [id, new Date().toISOString()])),
  });
export function startReviews() {
  const taken = readJson<Taken>(TAKEN, {});
  if (!taken.since) writeJson(TAKEN, { ...taken, since: today() });
}

const answers = () => entries().filter((entry) => entry.kind === "review" && !entry.undone);
export const answeredToday = () =>
  answers().find((entry) => stamp(entry.at).slice(0, 10) === today());

export function rhythms() {
  const now = today(),
    taken = readJson<Taken>(TAKEN, {});
  return RHYTHMS.map(({ id, about }) => {
    const last = (id === "day" ? answers()[0]?.at : taken[id]) ?? null;
    const base = last ? stamp(last).slice(0, 10) : id === "day" ? null : (taken.since ?? null);
    const next = base ? [after(id, base), start(id, now)].sort().at(-1)! : now;
    return { id, about, last, next };
  });
}
export const due = (all = rhythms()) =>
  all
    .filter((rhythm) => rhythm.id !== "day" && rhythm.next <= today())
    .map(({ id, about }) => ({ id, about }));

const CANDIDATES = 8;
const PICKS = 3;
const FOCUS_DAYS = 7;
export function dayCard(input: {
  cards: Card[];
  focus: Focus[];
  state: (key: string) => number | null;
  measures: Measures;
}) {
  const { cards, state, measures } = input;
  const now = today();
  const when = (day: string) =>
    day === now ? "сегодня" : day === addDays(now, -1) ? "вчера" : dayName(day);
  const why = new Map<string, string>(
    input.focus.filter((focus) => focus.till >= now).map((focus) => [focus.key, ""]),
  );
  const offer = (key: string, text: string) => why.has(key) || why.set(key, text);
  const low = cards.filter((card) => isValue(card) && (state(card.key) ?? 0) < 0);
  for (const card of low.sort((a, b) => state(a.key)! - state(b.key)!))
    offer(card.key, `состояние: ${stateWord(state(card.key)!)}`);
  const was = entries().flatMap((entry) =>
    entry.kind === "review" && !entry.undone
      ? entry.review!.focus.map((key) => [key, stamp(entry.at).slice(0, 10)] as const)
      : entry.kind === "focus"
        ? [[entry.key, addDays(stamp(entry.at).slice(0, 10), -1)] as const]
        : [],
  );
  for (const [key, day] of was
    .filter(([, day]) => day >= addDays(now, -FOCUS_DAYS))
    .sort((a, b) => b[1].localeCompare(a[1])))
    if (cards.some((card) => card.key === key)) offer(key, `был в фокусе ${when(day)}`);
  const root = responsibilityRoot(cards);
  if (root) for (const card of children(cards, root.key)) offer(card.key, "крупная область");
  return {
    done: !!answeredToday(),
    focusCandidates: [...why]
      .filter(([, text]) => text)
      .slice(0, CANDIDATES)
      .map(([key, text]) => ({ key, why: text })),
    toAssess: cards
      .filter((card) => isValue(card) && card.review === "день")
      .map((card) => {
        const measured = card.measure ? measures[card.key] : undefined;
        const s = measured ? (measured.ok ? 1 : -1) : null;
        return {
          key: card.key,
          prefill: measured
            ? { s, text: `по данным: ${reading(card, measured)} — ${stateWord(s!)}` }
            : null,
        };
      }),
  };
}

export function answerDay(picked: string[], states: [string, number][]) {
  if (answeredToday())
    throw new Error("обзор дня уже пройден сегодня: mgr review undo day, чтобы пройти заново");
  if (picked.length > PICKS) throw new Error(`--focus: до ${PICKS}`);
  const cards = loadCards();
  const root = valueRoot(cards);
  if (!root) throw new Error("нет корня ценностей: сначала mgr init");
  const find = (key: string) =>
    cards.find((card) => card.key === key) ??
    (() => {
      throw new Error(`unknown node: ${key}`);
    })();
  for (const [key] of states)
    if (!isValue(find(key))) throw new Error(`${key}: оценивают ценность или цель`);
  const now = focusOf(cards);
  const added = picked.filter(
    (key) => find(key) && !now.some((focus) => focus.key === key && focus.till >= today()),
  );
  if (added.length)
    setFocus(
      [
        ...now.filter((focus) => !added.includes(focus.key)),
        ...added.map((key) => ({ key, till: today(), by: "review:day", reason: null })),
      ],
      cards,
    );
  const written = states.map(([key, s]) => {
    const fresh = loadCards();
    return {
      key,
      line: assess(
        fresh.find((card) => card.key === key)!,
        s,
        "review:day",
        fresh,
      ),
    };
  });
  const said = [
    ...(added.length
      ? [`фокус на сегодня — ${added.map((key) => find(key).title).join(", ")}`]
      : []),
    ...states.map(([key, s]) => `${find(key).title} — ${stateWord(s)}`),
  ];
  const review: Answered = { id: "day", focus: added, states: written };
  return record({
    kind: "review",
    key: root.key,
    review,
    line: `Обзор дня: ${said.join("; ") || "ничего не менял"}`,
  });
}

export function undoReview(entry: Entry) {
  const { focus, states } = entry.review!;
  let cards = loadCards();
  if (focus.length)
    setFocus(
      focusOf(cards).filter((found) => !(focus.includes(found.key) && found.by === "review:day")),
      cards,
    );
  if (!states.length) return;
  cards = loadCards();
  const file = assessmentsFile(cards);
  const gone = new Set(states.map((state) => state.line));
  const touched = [...new Set(states.map((state) => state.key))].map((key) =>
    cards.find((card) => card.key === key)!,
  );
  guarded([file, WIRING, ...touched.map((card) => join(VAULT, card.note))], () => {
    const kept = readFileSync(file, "utf8")
      .split("\n")
      .filter((line) => !gone.has(line));
    write(file, kept.join("\n"));
    for (const card of touched) {
      const last = kept.findLast((line) => line.split(",")[1] === card.key);
      saveCard(
        { ...card, state: last ? (stateWord(Number(last.split(",")[2])) as StateWord) : undefined },
        cards,
      );
    }
  });
}
