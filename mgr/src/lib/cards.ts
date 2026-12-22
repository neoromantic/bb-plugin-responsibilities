import { existsSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import {
  at,
  CHILD_RULES,
  clip,
  MGR,
  OWNER,
  readFront,
  readJson,
  REGISTRY,
  roleFile,
  RULES,
  VAULT,
  write,
  writeJson,
} from "./home";
import {
  addDecisionIn,
  blockOf,
  blockText,
  markdownFiles,
  nodeNotes,
  parseNote,
  setFront,
} from "./vault";
import { parseModelSpec } from "./roles";

export const ONTOLOGY = [
  "node",
  "kind",
  "title",
  "parent",
  "level",
  "review",
  "draft",
  "state",
  "horizon",
  "rhythm",
  "rhythm_by",
  "rhythm_automation",
  "watch",
  "measure",
  "model",
  "sprout",
  "asleep",
];
export const WIRES = ["thread", "project", "env"] as const;
export const FIELDS = [...ONTOLOGY.slice(1), ...WIRES];
export const WIRING = at("state/wiring.json");
const THREAD_CONTEXT = at("state/thread-context.json");
const LEVELS = ["спит", "советуется", "сам"] as const;
export const RHYTHMS = ["события", "день", "неделя", "месяц"] as const;
export const RHYTHM_HELP = `${RHYTHMS.join(", ")} или число дней от 1 до 90`;
/** A rhythm the plugin can keep itself: one of the words or a whole number of days. */
export const isRhythm = (value: unknown) =>
  typeof value === "number"
    ? Number.isInteger(value) && value >= 1 && value <= 90
    : (RHYTHMS as readonly unknown[]).includes(value);
export type Level = (typeof LEVELS)[number];
export const levelOf = (card: Card) => card.level ?? LEVELS[0];
export const KIND_NAMES = {
  responsibility: "ответственность",
  value: "ценность",
  goal: "цель",
  limit: "ограничение",
};
export const STATES = ["плохо", "неладно", "ровно", "хорошо", "отлично"] as const;
export type StateWord = (typeof STATES)[number];
const REVIEWS = ["день", "неделя"] as const;
export const SIGNS = { поднимает: 1, роняет: -1 } as const;
export const STRENGTH = { слабо: 1 / 3, явно: 1, определяюще: 3 } as const;
export const STRENGTHS = Object.keys(STRENGTH) as (keyof typeof STRENGTH)[];
const PLACE_ROLES = ["дом", "пишу", "читаю", "код", "задачи"];
export const PRINCIPLES = "Принципы",
  INFLUENCES = "Влияет",
  DISPUTES = "Споры",
  FOCUS = "В фокусе";
const SECTIONS = {
  responsibility: {
    required: ["Что это", "Зачем", "Можно без вопроса", "Только с тобой"],
    optional: ["Где живёт", "По ритму", INFLUENCES, PRINCIPLES],
  },
  value: {
    required: [] as string[],
    optional: [
      "Что это",
      "Как видно, что хорошо",
      "Что мешает",
      "Голос",
      "По ритму",
      FOCUS,
      INFLUENCES,
      DISPUTES,
      PRINCIPLES,
    ],
  },
};
export const sectionOrder = (card: Card) => {
  const { required, optional } =
    SECTIONS[card.kind === "responsibility" ? "responsibility" : "value"];
  return [...required, ...optional];
};

let models: { node?: string; asleep?: string; value?: string } | undefined;
export function nodeModel(card: Card) {
  if (!models) {
    const rules = readFront(RULES).front as { model?: string; asleep?: string };
    const value = readFront(roleFile("value")!).front as { model?: string };
    models = { node: rules.model, asleep: rules.asleep, value: value.model };
  }
  if (card.model) return card.model;
  if (card.kind !== "responsibility") return models.value;
  return (card.level === "спит" && models.asleep) || models.node;
}

type Kind = "responsibility" | "value" | "goal" | "limit";
export type Card = {
  key: string;
  kind: Kind;
  title: string;
  inside: string[];
  parent?: string;
  level?: Level;
  review?: (typeof REVIEWS)[number];
  draft?: boolean;
  state?: StateWord;
  horizon?: string;
  thread?: string;
  project?: string;
  env?: string;
  model?: string;
  rhythm?: string | number;
  rhythm_by?: "delegated";
  rhythm_automation?: string;
  watch?: string[];
  measure?: { cmd: string; good: string; unit?: string; inputs?: string[] } | null;
  sprout?: string;
  asleep?: string;
  body: string;
  note: string;
  now: string;
  decisions: string[];
};
type Wiring = Record<string, Partial<Record<(typeof WIRES)[number], string>>>;

export function sections(text: string) {
  const out: Record<string, string> = {};
  for (const part of text.split(/^## /m).slice(1)) {
    const [heading, ...rest] = part.split("\n");
    out[heading.trim()] = rest.join("\n").trim();
  }
  return out;
}

function toCard(path: string, text: string, wiring: Wiring) {
  const note = parseNote(text);
  if (note.front.node == null) return null;
  if (note.block < 0) throw new Error(`нет блока «## ${blockOf(note.front.kind)}»`);
  if (note.lines[note.block] !== `## ${blockOf(note.front.kind)}`)
    throw new Error(`блок «${note.lines[note.block]}» не подходит к kind ${note.front.kind}`);
  if (note.decisions < 0) throw new Error("после блока нет «## Сейчас» и «## Решения»");
  const key = String(note.front.node);
  const front = Object.fromEntries(
    ONTOLOGY.slice(1)
      .filter((field) => note.front[field] != null)
      .map((field) => [field, note.front[field]]),
  );
  const inside: unknown[] =
    front.parent == null
      ? []
      : note.front.kind !== "responsibility" && Array.isArray(front.parent)
        ? front.parent
        : [front.parent];
  if (!inside.every(isLink))
    throw new Error(
      `parent: нужна ссылка на заметку узла, "[[Имя]]"${note.front.kind === "responsibility" ? "" : ', или список ссылок, ["[[Имя]]", "[[Имя]]"]'}`,
    );
  delete front.parent;
  if (front.horizon != null) front.horizon = String(front.horizon);
  return {
    title: basename(path, ".md"),
    ...front,
    ...wiring[key],
    key,
    note: path,
    inside,
    body: note.lines
      .slice(note.block + 1, note.now)
      .join("\n")
      .replace(/^### /gm, "## "),
    now: note.lines
      .slice(note.now + 1, note.decisions)
      .join("\n")
      .trim(),
    decisions: note.lines
      .slice(note.decisions + 1, note.end)
      .filter((line) => /^- \d{4}-\d\d-\d\d — /.test(line)),
  } as Card;
}

function scan() {
  const wiring = readJson<Wiring>(WIRING, {});
  const cards = new Map<string, Card>();
  const broken: string[] = [];
  for (const path of nodeNotes()) {
    try {
      const card = toCard(path, readFileSync(join(VAULT, path), "utf8"), wiring);
      if (!card) continue;
      if (cards.has(card.key))
        throw new Error(`узел ${card.key} уже есть в ${cards.get(card.key)!.note}`);
      cards.set(card.key, card);
    } catch (error) {
      broken.push(`${path}: ${(error as Error).message}`);
    }
  }
  const all = [...cards.values()].sort((a, b) => a.key.localeCompare(b.key));
  const resolve = (link: string) => {
    const found = targets(link, all);
    return found.length === 1 ? found[0].key : link;
  };
  for (const card of all) {
    card.inside = card.inside.map(resolve);
    card.parent = card.inside[0];
  }
  return { cards: all, broken };
}

const LINK = /^\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]$/;
const isLink = (value: unknown): value is string => typeof value === "string" && LINK.test(value);
const stem = (path: string) => path.replace(/\.md$/, "").toLowerCase();

function targets(link: string, cards: Card[]) {
  const name = stem(link.match(LINK)![1].trim()).normalize("NFC");
  const path = (card: Card) => stem(card.note).normalize("NFC");
  return cards.filter((card) =>
    name.includes("/")
      ? path(card) === name || path(card).endsWith(`/${name}`)
      : basename(path(card)) === name,
  );
}

let names: string[] | undefined;
export function linkTo(note: string) {
  names ??= markdownFiles().map((path) => stem(basename(path)).normalize("NFC"));
  const name = basename(note, ".md").normalize("NFC");
  return `[[${names.filter((other) => other === stem(name)).length > 1 ? note.replace(/\.md$/, "").normalize("NFC") : name}]]`;
}

export function orientirsAbove(card: Card, cards: Card[]) {
  const byKey = new Map(cards.map((other) => [other.key, other]));
  const seen = new Set([card.key]),
    queue = [card],
    found: Card[] = [];
  for (const node of queue)
    for (const key of [
      ...node.inside,
      ...(node === card || node.kind === "responsibility"
        ? links(node, cards).map((link) => link.to)
        : []),
    ]) {
      const next = byKey.get(key);
      if (!next || seen.has(next.key)) continue;
      seen.add(next.key);
      queue.push(next);
      if (next.kind === "value" || next.kind === "goal") found.push(next);
    }
  return found;
}

const INFLUENCE =
  /^- (\[\[[^\]]+\]\]) · (поднимает|роняет)(?: · (слабо|явно|определяюще))?(?: · (.+))?$/;
export type Link = { to: string; sign: 1 | -1; strength: 0 | 1 | 2 | 3; words: string | null };
export const influenceLines = (card: Card) =>
  (sections(card.body)[INFLUENCES] ?? "").split("\n").filter((line) => line.trim());
export function links(card: Card, cards: Card[]) {
  return influenceLines(card).flatMap((line) => {
    const found = line.match(INFLUENCE);
    if (!found) return [];
    const to = targets(found[1], cards);
    const link: Link = {
      to: to.length === 1 ? to[0].key : found[1],
      sign: SIGNS[found[2] as keyof typeof SIGNS],
      strength: (STRENGTHS.indexOf(found[3] as keyof typeof STRENGTH) + 1) as Link["strength"],
      words: found[4] ?? null,
    };
    return [link];
  });
}
export const linkLine = (target: string, link: Omit<Link, "to">) =>
  `- ${target} · ${link.sign > 0 ? "поднимает" : "роняет"}${link.strength ? ` · ${STRENGTHS[link.strength - 1]}` : ""}${link.words ? ` · ${link.words}` : ""}`;

const DISPUTE = /^- (.*?) ?⟷ (.+?) · (?:решён: (.+)|открыт)$/;
const SIDE = /^(\[\[[^\]]+\]\])(?:: «(.+)»)?$/;
export type Side = { key?: string; text?: string };
export type Dispute = {
  id: string;
  inside: string;
  a: Side;
  b: Side;
  principle: string | null;
  line: string;
};
export const disputeLines = (card: Card) =>
  (sections(card.body)[DISPUTES] ?? "").split("\n").filter((line) => line.trim());
export function disputes(card: Card, cards: Card[]) {
  const side = (text: string) => {
    const found = text.match(SIDE);
    const to = found ? targets(found[1], cards) : [];
    const result: Side = !text
      ? { key: card.key }
      : !found
        ? { text }
        : { key: to.length === 1 ? to[0].key : found[1], ...(found[2] ? { text: found[2] } : {}) };
    return result;
  };
  return disputeLines(card).flatMap((line) => {
    const found = line.match(DISPUTE);
    if (!found) return [];
    const a = side(found[1].trim()),
      b = side(found[2]);
    return [
      {
        id: `${a.key ?? slug(a.text!)}~${b.key ?? slug(b.text!)}`,
        inside: card.key,
        a,
        b,
        principle: found[3] ?? null,
        line,
      },
    ];
  });
}
const sideText = (side: Side, cards: Card[], own: string) =>
  side.key === own && !side.text
    ? ""
    : side.key
      ? `${linkTo(cards.find((card) => card.key === side.key)!.note)}${side.text ? `: «${side.text}»` : ""}`
      : side.text!;
export const disputeLine = (
  dispute: Pick<Dispute, "a" | "b" | "principle">,
  cards: Card[],
  own: string,
) =>
  `- ${[sideText(dispute.a, cards, own), "⟷", sideText(dispute.b, cards, own)].filter(Boolean).join(" ")} · ${dispute.principle ? `решён: ${dispute.principle}` : "открыт"}`;

const FOCUSED = /^- (\[\[[^\]]+\]\]) · до (\d{4}-\d\d-\d\d) · (ты|обзор дня)(?: · «(.+)»)?$/;
export type Focus = { key: string; till: string; by: string; reason: string | null };
export const valueRoot = (cards: Card[]) =>
  cards.find((card) => card.kind === "value" && !card.parent);
export const responsibilityRoot = (cards: Card[]) =>
  cards.find((card) => card.kind === "responsibility" && !card.parent);
const focusLines = (card: Card) =>
  (sections(card.body)[FOCUS] ?? "").split("\n").filter((line) => line.trim());
export function focusOf(cards: Card[]) {
  const root = valueRoot(cards);
  return (root ? focusLines(root) : []).flatMap((line) => {
    const found = line.match(FOCUSED);
    const to = found ? targets(found[1], cards) : [];
    return to.length === 1
      ? [
          {
            key: to[0].key,
            till: found![2],
            by: found![3] === "ты" ? OWNER : "review:day",
            reason: found![4] ?? null,
          },
        ]
      : [];
  });
}
export const focusLine = (focus: Focus, cards: Card[]) =>
  `- ${linkTo(cards.find((card) => card.key === focus.key)!.note)} · до ${focus.till} · ${focus.by === OWNER ? "ты" : "обзор дня"}${focus.reason ? ` · «${focus.reason}»` : ""}`;

const LATIN: Record<string, string> = Object.fromEntries(
  "а:a б:b в:v г:g д:d е:e ё:e ж:zh з:z и:i й:y к:k л:l м:m н:n о:o п:p р:r с:s т:t у:u ф:f х:kh ц:ts ч:ch ш:sh щ:shch ъ: ы:y ь: э:e ю:yu я:ya"
    .split(" ")
    .map((pair) => pair.split(":")),
);
export const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/./gu, (letter) => LATIN[letter] ?? letter)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export type Principle = { date: string; text: string; own: boolean; from: string | null };
export const FROM = /^(?:\[\[[^\]]+\]\]|[^()[\]]+)$/;
const PRINCIPLE =
  /^- (\d{4}(?:-\d\d){0,2}) · (.+) \((?:твой ответ|из (\[\[[^\]]+\]\]|[^()[\]]+))\)$/;
export const principleLine = (principle: Principle) =>
  `- ${principle.date} · ${principle.text} (${principle.from ? `из ${principle.from}` : "твой ответ"})`;
export const principleLines = (card: Card) =>
  (sections(card.body)[PRINCIPLES] ?? "").split("\n").filter((line) => line.trim());
export const principles = (card: Card) =>
  principleLines(card).flatMap((line) => {
    const found = line.match(PRINCIPLE);
    return found
      ? [{ date: found[1], text: found[2], own: !found[3], from: found[3] ?? null }]
      : [];
  });

export function loadCards() {
  const { cards, broken } = scan();
  for (const problem of broken) console.error(`mgr: ${problem}`);
  return cards;
}
export function readCard(key: string) {
  const card = loadCards().find((candidate) => candidate.key === key);
  if (!card) throw new Error(`unknown node: ${key}`);
  return card;
}

const unknown = (key: string): never => {
  throw new Error(`unknown node: ${key}`);
};

export function saveCard(card: Card, cards = loadCards()) {
  const file = join(VAULT, card.note);
  const text = readFileSync(file, "utf8");
  const { front } = parseNote(text);
  const want: Record<string, unknown> = {
    ...card,
    node: card.key,
    title: card.title === basename(card.note, ".md") ? null : card.title,
  };
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const was = cards.find((other) => other.key === card.key);
  const link = (key: string) =>
    linkTo(cards.find((other) => other.key === key)?.note ?? unknown(key));
  want.parent = same(was?.inside, card.inside)
    ? front.parent
    : card.inside.length > 1
      ? card.inside.map(link)
      : card.inside.length
        ? link(card.inside[0])
        : null;
  if (!(want.watch as unknown[] | undefined)?.length) want.watch = null;
  const changes = Object.fromEntries(
    ONTOLOGY.filter((field) => !same(front[field], want[field])).map((field) => [
      field,
      want[field] ?? null,
    ]),
  );
  if (Object.keys(changes).length) write(file, setFront(text, changes));
  const wiring = readJson<Wiring>(WIRING, {});
  const wires = Object.fromEntries(
    WIRES.filter((field) => card[field]).map((field) => [field, card[field]]),
  );
  if (!same(wiring[card.key] ?? {}, wires)) {
    if (Object.keys(wires).length) wiring[card.key] = wires;
    else delete wiring[card.key];
    writeJson(WIRING, wiring);
  }
}

export function guarded(files: string[], change: () => void) {
  const before = files.map((file) => (existsSync(file) ? readFileSync(file, "utf8") : null));
  const restore = () =>
    files.forEach((file, index) =>
      before[index] === null ? rmSync(file, { force: true }) : write(file, before[index]!),
    );
  const known = validateCards();
  try {
    change();
  } catch (error) {
    restore();
    throw error;
  }
  const broken = validateCards().filter((problem) => !known.includes(problem));
  if (broken.length) {
    restore();
    throw new Error(`card not changed: ${broken.join("; ")}`);
  }
  writeIndex();
}

export function addNote(
  note: string,
  front: Record<string, unknown>,
  sections: [string, string][],
  home: Pick<Card, "project" | "env"> | undefined,
) {
  guarded([join(VAULT, note), WIRING], () => {
    write(join(VAULT, note), setFront("", front) + blockText(String(front.kind), sections, ""));
    writeJson(WIRING, {
      ...readJson(WIRING, {}),
      [String(front.node)]: Object.fromEntries(
        [
          ["project", home?.project],
          ["env", home?.env],
        ].filter(([, id]) => id),
      ),
    });
  });
}

export const addDecision = (card: Card, line: string) =>
  write(join(VAULT, card.note), addDecisionIn(readFileSync(join(VAULT, card.note), "utf8"), line));

export const children = (cards: Card[], key: string) =>
  cards.filter((card) => card.inside.includes(key));

export const expand = (path: string) =>
  path.startsWith("~/")
    ? join(homedir(), path.slice(2))
    : path.startsWith("/")
      ? path
      : join(VAULT, path);
export const isRef = (path: string) => /^[a-z][a-z0-9+.-]*:\S/i.test(path);

function placeLine(line: string) {
  const match = line.match(/^- (\S+?): (.+)$/);
  if (!match) return null;
  const rest = match[2].trim();
  const cuts = [...rest.matchAll(/ — /g)].map((found) => found.index!);
  const cut = isRef(rest)
    ? cuts[0]
    : (cuts.find((index) => existsSync(expand(rest.slice(0, index)))) ??
      (existsSync(expand(rest)) ? undefined : cuts[0]));
  return {
    role: match[1],
    path: cut === undefined ? rest : rest.slice(0, cut),
    note: cut === undefined ? null : rest.slice(cut + 3),
  };
}
const listed = (card: Card) =>
  (sections(card.body)["Где живёт"] ?? "").split("\n").flatMap((line) => placeLine(line) ?? []);
export const places = (card: Card) => [
  { role: "дом", path: card.note, note: null },
  ...listed(card),
];

function buildIndex(cards: Card[]) {
  const entry = (card: Card) => {
    const parsed = parseModelSpec(nodeModel(card));
    return {
      key: card.key,
      kind: card.kind,
      title: card.title,
      parentKey: card.parent ?? null,
      inside: card.inside,
      level: card.level ?? null,
      threadId: card.thread ?? null,
      projectId: card.project ?? null,
      environmentId: card.env ?? null,
      provider: parsed?.provider ?? null,
      model: parsed?.model ?? null,
      reasoningLevel: parsed?.effort ?? null,
      rhythm: card.rhythm ?? null,
      watch: card.watch ?? [],
      places: places(card),
      home: card.note,
      note: card.note,
    };
  };
  return {
    version: 2,
    generatedAt: new Date().toISOString(),
    managers: cards.filter((card) => card.kind === "responsibility").map(entry),
    orientirs: cards.filter((card) => card.kind !== "responsibility").map(entry),
  };
}

const BRIEF_SECTIONS = {
  responsibility: ["Что это", "Зачем", "Можно без вопроса", "Только с тобой"],
  value: ["Что это", "Голос"],
};
/** What a responsibility's thread keeps and what it gives to an executor: in its instructions and first in `mgr ctx`. */
export const MANAGER_WORK =
  "Ты ведёшь ответственность, её работу делают исполнители. Твоё: ответ, на который хватает уже известного или пары команд, постановка задачи, чтение итога, решение и приёмка. Всё, что больше, — разбор причин, исследование, код, проверки, операции — отдай исполнителю в свой дочерний тред (`mgr dispatch --as ROLE`), заверши ход и жди итог. Его задачу сам не делай.";
const BB_INSTRUCTION_LIMIT = 4096;
const ROOM_BEFORE_CHILD_RULES =
  BB_INSTRUCTION_LIMIT -
  "\n\n".length -
  readFileSync(CHILD_RULES, "utf8").replaceAll("{{mgr}}", MGR).length;
function threadContext(card: Card) {
  const found = sections(card.body);
  const manager = card.kind === "responsibility";
  const head = `Этот тред — узел «○ ${card.title}» (ключ ${card.key}), ${KIND_NAMES[card.kind]}. Его карточка: ${join(VAULT, card.note)}. Карточка — источник правды и может меняться; ниже её начало на момент запуска сессии.`;
  const rules = [
    ...(manager ? [MANAGER_WORK] : []),
    `\`${MGR} ctx\` (только чтение) показывает карточку целиком, «Сейчас» и правила. Выполни его один раз, когда это действительно нужно для работы: в той же задаче хватает уже прочитанного и его краткого итога. После сжатия контекста (compact) не перечитывай и не начинай заново, даже если первое сообщение треда просит с него начать: продолжай со следующего шага. Перечитай, только если факты изменились или без них нельзя работать.`,
  ].join("\n");
  const start = BRIEF_SECTIONS[manager ? "responsibility" : "value"]
    .filter((heading) => found[heading])
    .map((heading) => `${heading}: ${clip(found[heading].replace(/\s+/g, " "), 300)}`)
    .join("\n");
  return [
    head,
    ...(start ? [clip(start, ROOM_BEFORE_CHILD_RULES - head.length - rules.length - 2)] : []),
    rules,
  ].join("\n");
}

export function writeIndex(cards = loadCards()) {
  const index = buildIndex(cards);
  writeJson(REGISTRY, index);
  writeJson(THREAD_CONTEXT, {
    version: 1,
    threads: Object.fromEntries(
      cards.flatMap((card) => (card.thread ? [[card.thread, threadContext(card)]] : [])),
    ),
  });
  return index;
}

export function validateCards() {
  const { cards, broken } = scan();
  const all = new Map(cards.map((card) => [card.key, card]));
  return [
    ...broken,
    ...cards.flatMap((card) => check(card, all).map((problem) => `${card.key}: ${problem}`)),
  ];
}

function isHorizon(horizon: string) {
  const found = horizon.match(/^(\d{4})(?:-(0[1-9]|1[0-2])(?:-(\d\d))?)?$/);
  return (
    !!found &&
    (!found[3] ||
      new Date(Date.UTC(+found[1], +found[2] - 1, +found[3])).getUTCDate() === +found[3])
  );
}

function check(card: Card, all: Map<string, Card>) {
  const problems: string[] = [];
  const bad = (problem: string) => problems.push(problem);
  if (!Object.hasOwn(KIND_NAMES, card.kind))
    return [`kind «${card.kind}»: нужно responsibility, value, goal или limit`];
  const responsibility = card.kind === "responsibility";
  const unresolved = (field: string, link: string) => {
    const found = targets(link, [...all.values()]);
    return found.length
      ? `${field}: ${link} — заметок-узлов с таким именем несколько (${found.map((other) => other.note).join(", ")}): нужна ссылка с путём`
      : `${field}: ${link} — нет такой заметки-узла`;
  };

  if (!/^[a-z0-9-]+$/.test(card.key)) bad("node: только строчные латинские буквы, цифры и дефис");
  if (card.key === OWNER) bad(`node: ключ «${OWNER}» занят: так записан владелец (NODES_OWNER)`);
  if (typeof card.title !== "string" || !card.title) bad("title должен быть строкой");
  if (!card.project) bad("нет project в state/wiring.json");
  if (card.watch != null && !Array.isArray(card.watch))
    return [...problems, "watch должен быть списком"];

  for (const key of card.inside) if (!all.has(key)) bad(unresolved("parent", key));
  const up = [...card.inside],
    seen = new Set(up);
  for (const key of up) {
    if (key === card.key) {
      bad("родители замкнуты в круг");
      break;
    }
    for (const next of all.get(key)?.inside ?? [])
      if (!seen.has(next)) {
        seen.add(next);
        up.push(next);
      }
  }
  for (const parent of card.inside.flatMap((key) => all.get(key) ?? [])) {
    if ((parent.kind === "responsibility") !== responsibility)
      bad(`родитель ${parent.key} из другого дерева`);
    else if (parent.kind === "limit") bad(`внутри ограничения ${parent.key} ничего не лежит`);
  }
  const roots = !card.parent
    ? [...all.values()].filter(
        (other) =>
          other !== card &&
          Object.hasOwn(KIND_NAMES, other.kind) &&
          (other.kind === "responsibility") === responsibility &&
          !other.parent,
      )
    : [];
  if (roots.length)
    bad(
      `нет parent, а корень у ${responsibility ? "ответственностей" : "ценностей"} один (без parent ещё ${roots.map((other) => other.key).join(", ")})`,
    );
  if (!card.parent && !responsibility && card.kind !== "value")
    bad("корень ценностей — ценность: у цели и ограничения есть parent");

  const value = card.kind === "value" || card.kind === "goal";
  if (responsibility) {
    if (!LEVELS.includes(card.level!))
      bad(`level: нужно ${LEVELS.slice(0, -1).join(", ")} или ${LEVELS.at(-1)}`);
  } else if (card.level != null && !(value && LEVELS.includes(card.level)))
    bad(
      value
        ? `level: нужно ${LEVELS.slice(0, -1).join(", ")} или ${LEVELS.at(-1)}`
        : "у ограничения нет уровня: это условие, а не тред",
    );
  if (card.measure && !value) bad("measure бывает только у ценности или цели");
  else if (
    card.measure &&
    !(typeof card.measure.cmd === "string" && typeof card.measure.good === "string")
  )
    bad("measure: нужны cmd и good");
  if (card.review != null && !(value && REVIEWS.includes(card.review)))
    bad(
      value ? `review: нужно ${REVIEWS.join(" или ")}` : "review бывает только у ценности или цели",
    );
  if (card.state != null && !(value && STATES.includes(card.state)))
    bad(
      value
        ? `state: нужно одно из ${STATES.join(", ")}`
        : "state бывает только у ценности или цели",
    );
  if (card.draft != null && (responsibility || card.draft !== true))
    bad(
      responsibility
        ? "draft бывает только у ценности, цели или ограничения"
        : "draft: только true — название черновое",
    );
  if (card.kind === "limit" && (card.thread || card.rhythm || card.watch?.length))
    bad("у ограничения нет треда, ритма и источников: это условие, а не тред");
  if (card.horizon != null && card.kind !== "goal") bad("horizon бывает только у цели");
  else if (card.horizon != null && !isHorizon(card.horizon))
    bad(`horizon: ${card.horizon} — нужен год, месяц или день: 2027, 2027-03, 2027-03-14`);

  const cards = [...all.values()];
  const parsed = links(card, cards);
  if (parsed.length !== influenceLines(card).length)
    bad(
      `«${INFLUENCES}»: строка не по форме «- [[Ценность]] · поднимает|роняет[ · ${STRENGTHS.join("|")}][ · «слова»|(данные)]»`,
    );
  for (const [index, link] of parsed.entries()) {
    const target = all.get(link.to);
    if (!target) bad(unresolved(`«${INFLUENCES}»`, link.to));
    else if (target === card) bad(`«${INFLUENCES}»: узел не влияет сам на себя`);
    else if (target.kind !== "value" && target.kind !== "goal")
      bad(
        `«${INFLUENCES}»: влиять можно на ценность или цель, а ${target.key} — ${KIND_NAMES[target.kind]}`,
      );
    if (parsed.findIndex((other) => other.to === link.to) < index)
      bad(`«${INFLUENCES}»: две строки про ${link.to}`);
    if (card.kind === "limit" && link.sign > 0) bad(`«${INFLUENCES}»: ограничение только роняет`);
  }
  const argued = disputes(card, cards);
  if (argued.length !== disputeLines(card).length)
    bad(
      `«${DISPUTES}»: строка не по форме «- [[Ценность]] ⟷ [[Ценность]] · решён: принцип» или «- одно ⟷ другое · открыт»`,
    );
  for (const [index, dispute] of argued.entries()) {
    for (const side of [dispute.a, dispute.b]) {
      const other = side.key ? all.get(side.key) : undefined;
      if (side.key && !other) bad(unresolved(`«${DISPUTES}»`, side.key));
      else if (other && other.kind !== "value" && other.kind !== "goal")
        bad(`«${DISPUTES}»: спорят ценности или цели, а ${other.key} — ${KIND_NAMES[other.kind]}`);
    }
    if (argued.findIndex((other) => other.id === dispute.id) < index)
      bad(`«${DISPUTES}»: две строки про один спор ${dispute.id}`);
  }
  const focus = focusLines(card).length;
  if (focus && (card.parent || card.kind !== "value"))
    bad(`«${FOCUS}» лежит только в заметке корня ценностей`);
  else if (focus && focus !== focusOf(cards).length)
    bad(
      `«${FOCUS}»: строка не по форме «- [[Узел]] · до ГГГГ-ММ-ДД · ты|обзор дня[ · «зачем»]» или называет не один узел`,
    );
  if (
    card.thread &&
    [...all.values()].some((other) => other !== card && other.thread === card.thread)
  )
    bad(`тред ${card.thread} записан ещё у одного узла`);
  if (card.model && !parseModelSpec(card.model))
    bad("model: нужно provider/model или provider/model/effort");
  if (card.rhythm != null && !responsibility) bad("rhythm бывает только у ответственности");
  else if (card.rhythm != null && !isRhythm(card.rhythm) && !card.rhythm_automation)
    bad(`rhythm: нужно ${RHYTHM_HELP}; другое значение — только подпись при rhythm_automation`);
  if (card.rhythm_by != null && card.rhythm_by !== "delegated")
    bad("rhythm_by: только delegated — ритм выбран по поручению");
  if (card.rhythm_automation != null && typeof card.rhythm_automation !== "string")
    bad("rhythm_automation: id расписания BB");
  if ((card.rhythm_by != null || card.rhythm_automation != null) && card.rhythm == null)
    bad("rhythm_by и rhythm_automation бывают только при rhythm");

  const found = sections(card.body);
  const { required, optional } = SECTIONS[responsibility ? "responsibility" : "value"];
  for (const name of required) if (!found[name]) bad(`нет раздела «${name}»`);
  for (const name of Object.keys(found))
    if (![...required, ...optional].includes(name)) bad(`лишний раздел «${name}»`);
  for (const line of principleLines(card))
    if (!PRINCIPLE.test(line))
      bad(
        `«${PRINCIPLES}»: строка не по форме «- ГГГГ-ММ-ДД · текст (твой ответ)» или «(из [[заметка]])»: ${line}`,
      );

  const lines = (found["Где живёт"] ?? "").split("\n").filter((line) => line.trim());
  const where = listed(card);
  if (where.length !== lines.length)
    bad("«Где живёт»: строка не по форме «- роль: путь — заметка»");
  for (const place of where) {
    if (place.role === "дом") bad("«Где живёт»: дом — сама заметка, строка «- дом:» не нужна");
    else if (!PLACE_ROLES.includes(place.role))
      bad(`«Где живёт»: роль «${place.role}», нужно ${PLACE_ROLES.slice(1).join(", ")}`);
    else if (!isRef(place.path) && !existsSync(expand(place.path)))
      bad(`«Где живёт»: нет пути ${place.path}`);
  }
  return problems;
}
