import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  type Card,
  type Dispute,
  disputeLine,
  disputeLines,
  disputes,
  DISPUTES,
  guarded,
  KIND_NAMES,
  links,
  loadCards,
  principleLine,
  principleLines,
  PRINCIPLES,
  principles,
  saveCard,
  sectionOrder,
  type StateWord,
  STATES,
  valueRoot,
  WIRING,
} from "./cards";
import { at, today, VAULT, write } from "./home";
import { setSectionIn } from "./vault";

export const stateNumber = (word: StateWord) => STATES.indexOf(word) - 2;
export const stateWord = (s: number) => STATES[s + 2];
export const isValue = (card: Card) => card.kind === "value" || card.kind === "goal";

export function assessmentsFile(cards: Card[]) {
  const root = valueRoot(cards);
  if (!root) throw new Error("нет корня ценностей: сначала mgr init");
  return join(VAULT, dirname(root.note), "Оценки.csv");
}
type Assessment = { at: string; value: string; s: number; by: string };
export function assessments(cards: Card[]) {
  if (!valueRoot(cards)) return [];
  const file = assessmentsFile(cards);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .slice(1)
    .filter(Boolean)
    .map((line) => {
      const [at, value, s, by] = line.split(",");
      const found: Assessment = { at, value, s: Number(s), by };
      return found;
    });
}

export const REVIEW_DAYS = { день: 1, неделя: 7 } as const;

function localIso(date = new Date()) {
  const offset = -date.getTimezoneOffset(),
    pad = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, "0");
  return `${date.toLocaleString("sv-SE").replace(" ", "T")}${offset < 0 ? "-" : "+"}${pad(offset / 60)}:${pad(offset % 60)}`;
}

export type ValueEvent = {
  value: string;
  at: string;
  who: string;
  kind: "ask" | "principle" | "trigger" | "assess" | "talk";
  text: string;
  s: number | null;
};
const EVENTS = at("state/value-events.jsonl");
function valueEvent(event: Omit<ValueEvent, "at">) {
  mkdirSync(at("state"), { recursive: true });
  appendFileSync(
    EVENTS,
    JSON.stringify({
      value: event.value,
      at: new Date().toISOString(),
      who: event.who,
      kind: event.kind,
      text: event.text,
      s: event.s,
    }) + "\n",
  );
}
export const valueEvents = () =>
  existsSync(EVENTS)
    ? readFileSync(EVENTS, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as ValueEvent)
    : [];

export function assess(card: Card, s: number, by: string, cards = loadCards()) {
  const file = assessmentsFile(cards);
  const line = `${localIso()},${card.key},${s},${by}`;
  guarded([join(VAULT, card.note), WIRING, file], () => {
    saveCard({ ...card, state: stateWord(s) }, cards);
    if (!existsSync(file)) write(file, "at,value,state,by\n");
    appendFileSync(file, `${line}\n`);
  });
  valueEvent({
    value: card.key,
    who: by.startsWith("review:") ? "review" : by,
    kind: "assess",
    text: `оценка: ${stateWord(s)}`,
    s,
  });
  return line;
}

type Influence = {
  id: string;
  from: string;
  to: string;
  sign: 1 | -1;
  strength: number;
  quote: string | null;
  source: "слова" | "данные" | null;
  now: 1 | -1 | 0 | null;
};
export function influences(cards: Card[]) {
  return cards.flatMap((card) =>
    links(card, cards).map((link) => {
      const s = card.state ? stateNumber(card.state) : null;
      const data = link.words === "(данные)";
      const found: Influence = {
        id: `${card.key}>${link.to}`,
        from: card.key,
        to: link.to,
        sign: link.sign,
        strength: link.strength,
        quote: data || !link.words ? null : link.words.replace(/^«([^«»]*)»$/, "$1"),
        source: data ? "данные" : link.words ? "слова" : null,
        now:
          card.kind === "limit" ? -1 : s === null ? null : (Math.sign(s * link.sign) as 1 | -1 | 0),
      };
      return found;
    }),
  );
}
export const NOW_WORDS = {
  "1": "поднимает",
  "-1": "роняет",
  "0": "молчит",
  null: "неизвестно",
} as const;

export const allDisputes = (cards: Card[]) => cards.flatMap((card) => disputes(card, cards));
export function dispute(id: string, cards = loadCards()) {
  const found = allDisputes(cards).find((candidate) => candidate.id === id);
  if (!found) throw new Error(`нет спора ${id}: mgr export --json | disputes`);
  return found;
}
export function principleHomes(found: Dispute, cards: Card[]) {
  const sides = [found.a, found.b]
    .flatMap((side) => cards.find((card) => card.key === side.key && isValue(card)) ?? [])
    .map((card) => card.key);
  return sides.length ? [...new Set(sides)] : [found.inside];
}

export function markDispute(found: Dispute, principle: string | null, cards = loadCards()) {
  const card = cards.find((other) => other.key === found.inside)!;
  const file = join(VAULT, card.note);
  const lines = disputeLines(card).map((line) =>
    line === found.line ? disputeLine({ ...found, principle }, cards, card.key) : line,
  );
  guarded([file], () =>
    write(
      file,
      setSectionIn(readFileSync(file, "utf8"), DISPUTES, lines.join("\n"), sectionOrder(card)),
    ),
  );
}
export function addDispute(inside: Card, a: Dispute["a"], b: Dispute["b"], cards = loadCards()) {
  if (!isValue(inside))
    throw new Error(
      `${inside.key} — ${KIND_NAMES[inside.kind]}: спор лежит внутри ценности или цели`,
    );
  const file = join(VAULT, inside.note);
  const line = disputeLine({ a, b, principle: null }, cards, inside.key);
  guarded([file], () =>
    write(
      file,
      setSectionIn(
        readFileSync(file, "utf8"),
        DISPUTES,
        [...disputeLines(inside), line].join("\n"),
        sectionOrder(inside),
      ),
    ),
  );
}

export function setPrinciples(changes: { card: Card; lines: string[] }[]) {
  const files = changes.map(({ card }) => join(VAULT, card.note));
  guarded(files, () =>
    changes.forEach(({ card, lines }, index) =>
      write(
        files[index],
        setSectionIn(
          readFileSync(files[index], "utf8"),
          PRINCIPLES,
          lines.join("\n"),
          sectionOrder(card),
        ),
      ),
    ),
  );
}
export function addPrinciple(keys: string[], words: string, cards: Card[] = loadCards()) {
  setPrinciples(
    keys.flatMap((key) => {
      const card = cards.find((candidate) => candidate.key === key)!;
      return principles(card).some((principle) => principle.text === words)
        ? []
        : [
            {
              card,
              lines: [
                ...principleLines(card),
                principleLine({ date: today(), text: words, own: true, from: null }),
              ],
            },
          ];
    }),
  );
}
export function dropPrinciple(key: string, text: string) {
  const card = loadCards().find((candidate) => candidate.key === key);
  const lines = card ? principleLines(card) : [];
  const index = lines.findIndex((found) => found.includes(` · ${text} (`));
  if (!card || index < 0) return;
  setPrinciples([{ card, lines: lines.toSpliced(index, 1) }]);
}
