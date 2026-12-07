import {
  clock,
  counted,
  days,
  number,
  sameDay,
  type Board,
  type Dispute,
  type Entry,
  type Influence,
  DAY,
  type Level,
  looksADay,
  type Node,
  plural,
  rhythmDays,
  rhythmName,
  standing,
  type ValueEvent,
} from "./board";

/** The root of the value side, «Жизнь целиком». */

export const LEVELS: Record<Level, { duty: string; value: string }> = {
  спит: {
    duty: "Ничего не делает, пока ты ему не напишешь.",
    value: "Хранит своё определение и принципы. Отвечает, когда её спрашивают узлы или ты.",
  },
  советуется: {
    duty: "Готовит всё сам, а перед действием спрашивает: сначала принципы, потом тебя.",
    value:
      "Следит за своим состоянием и предлагает, кого разбудить. Перед действием спрашивает тебя.",
  },
  сам: {
    duty: "Обратимое в пределах «Можно без вопроса» делает сам и сообщает после.",
    value: "Сама будит ответственности, когда её состояние этого требует, и сообщает после.",
  },
};

export const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0);
/** Whole local days from `at` to `now`: 0 today, 1 yesterday. */
export const daysAgo = (at: string | number, now: number) =>
  Math.round((startOfDay(now) - startOfDay(new Date(at).getTime())) / DAY);
/** "09:12" today, "вчера", "5 дн": how long ago, short. */
export function ago(at: string, now: number) {
  const d = daysAgo(at, now);
  return d <= 0 ? clock.format(Date.parse(at)) : d === 1 ? "вчера" : `${d} дн`;
}
/** "сегодня, 09:10", "вчера, 22:00", "12 ноября". */
export function when(at: string, now: number) {
  const d = daysAgo(at, now);
  const time = clock.format(Date.parse(at));
  return d <= 0 ? `сегодня, ${time}` : d === 1 ? `вчера, ${time}` : days.format(Date.parse(at));
}
/** A bare date, `YYYY-MM-DD`, at noon of the local day it names. */
export const localDay = (date: string) => Date.parse(date.length === 10 ? `${date}T12:00` : date);
/** A focus's end: "сегодня" or "до 20 ноября". */
export function till(date: string, now: number) {
  return sameDay(localDay(date), now) ? "сегодня" : `до ${days.format(localDay(date))}`;
}

export type Focus = Board["focus"][number];

/** One read of the export for the whole screen: lookups by key, computed once. */
export class Index {
  readonly nodes: Map<string, Node>;
  readonly root: string | null;
  private readonly byParent: Map<string, Node[]>;
  private readonly dutyKids: Map<string | null, Node[]>;
  constructor(
    readonly board: Board,
    readonly now: number,
  ) {
    this.nodes = new Map(board.nodes.map((node) => [node.key, node]));
    this.root = rootKey(board);
    this.byParent = new Map();
    for (const node of board.nodes) {
      if (node.kind === "responsibility") continue;
      for (const parent of node.inside)
        this.byParent.set(parent, [...(this.byParent.get(parent) ?? []), node]);
    }
    this.dutyKids = Map.groupBy(
      board.nodes.filter((node) => node.kind === "responsibility"),
      (node) =>
        node.parentKey && this.nodes.get(node.parentKey)?.kind === "responsibility"
          ? node.parentKey
          : null,
    );
  }
  node = (key: string) => this.nodes.get(key);
  title = (key: string) => this.nodes.get(key)?.title ?? key;
  word = (s: number) => this.board.arithmetic.states[s + 2]!;
  state = (key: string) => this.nodes.get(key)?.assessment ?? null;
  strengthWord = (n: number) =>
    this.board.arithmetic.strengths.find((strength) => strength.n === n)?.word ?? "сила не названа";
  factor = (n: number) =>
    this.board.arithmetic.strengths.find((strength) => strength.n === n)?.factor ?? 0;
  kids = (key: string) => (this.byParent.get(key) ?? []).toSorted(this.rank);
  duties = (key: string | null) =>
    (this.dutyKids.get(key) ?? []).toSorted(
      (a, b) =>
        Number(a.level === "спит") - Number(b.level === "спит") ||
        a.title.localeCompare(b.title, "ru"),
    );
  focus = (key: string) => this.board.focus.find((focus) => focus.key === key);
  disputesOf = (key: string) =>
    this.board.disputes.filter(
      (dispute) => dispute.inside === key || dispute.a.key === key || dispute.b.key === key,
    );
  openDispute = (key: string) => this.disputesOf(key).some((dispute) => !dispute.principle);
  events = (key: string) => this.board.valueEvents.filter((event) => event.value === key);
  ins = (key: string) => this.board.influences.filter((link) => link.to === key);
  outs = (key: string) => this.board.influences.filter((link) => link.from === key);
  rank = (a: Node, b: Node) =>
    this.weight(a) - this.weight(b) || a.title.localeCompare(b.title, "ru");
  private weight = (node: Node) =>
    (this.focus(node.key) ? -10 : 0) +
    (node.kind !== "limit" && node.level === "спит" ? 5 : 0) +
    (node.assessment?.s ?? 0);
  tops = () => (this.root ? this.kids(this.root) : []).filter((node) => node.kind !== "limit");
  limits = () => this.board.nodes.filter((node) => node.kind === "limit").toSorted(this.rank);
  values = () =>
    this.board.nodes.filter((node) => node.kind !== "responsibility" && node.key !== this.root);
  valueLinks = () =>
    this.board.influences.filter(
      (link) => this.nodes.get(link.from)?.kind !== "responsibility" && this.nodes.has(link.to),
    );
  lastTouch = (key: string) => {
    const event = this.events(key)[0];
    return event ? ago(event.at, this.now) : null;
  };
  pressure = (key: string) => {
    const ins = this.ins(key);
    return {
      down: ins.filter((link) => (link.now ?? 0) < 0).length,
      up: ins.filter((link) => (link.now ?? 0) > 0).length,
    };
  };
  who = (by: string) =>
    ({
      [this.board.owner.id]: "ты",
      "review:day": "обзор дня",
      "review:week": "обзор недели",
      review: "обзор",
      data: "данные",
    })[by] ?? this.title(by);
  side = (side: Dispute["a"]) => (side.key ? this.title(side.key) : (side.text ?? ""));
  disputeTitle = (dispute: Dispute) => `${this.side(dispute.a)} ⟷ ${this.side(dispute.b)}`;
  trail = (key: string) => {
    const trail: Node[] = [];
    for (
      let parent = this.nodes.get(this.nodes.get(key)?.parentKey ?? "");
      parent && trail.length < 20;
      parent = this.nodes.get(parent.parentKey ?? "")
    )
      trail.unshift(parent);
    return trail;
  };
}

export type Ui = {
  lens: "values" | "duties";
  /** «Ответственности»: the tree, or every node once by its thread's activity or by its card's last change. */
  order: "tree" | "activity" | "changed";
  query: string;
  important: boolean;
  flipped: ReadonlySet<string>;
};
export const UI: Ui = {
  lens: "values",
  order: "tree",
  query: "",
  important: false,
  flipped: new Set(),
};

export type ValueRow = {
  id: string;
  node: Node;
  depth: number;
  hasKids: boolean;
  open: boolean;
  focus: boolean;
  insideBad: string[];
  dispute: boolean;
  multi: string[];
};

/** «Ценности»: the values without a parent and what lies inside each (a value inside two stands under both); the limits apart. */
export function valueRows(ix: Index, ui: Ui, selected: string | null) {
  const query = ui.query.trim().toLowerCase();
  const hot = (node: Node) =>
    (node.assessment?.s ?? 0) < 0 ||
    Boolean(ix.focus(node.key)) ||
    ix.openDispute(node.key) ||
    node.draftTitle;
  const keep = query
    ? (node: Node) => node.title.toLowerCase().includes(query)
    : ui.important
      ? hot
      : null;
  const below: (key: string, seen?: Set<string>) => Node[] = (key, seen = new Set<string>()) =>
    ix
      .kids(key)
      .flatMap((kid) =>
        seen.has(kid.key) ? [] : (seen.add(kid.key), [kid, ...below(kid.key, seen)]),
      );
  const reveal = new Set<string>();
  for (
    let node = ix.node(selected ?? "");
    node && node.key !== ix.root && !reveal.has(node.key);
    node = ix.node(node.inside[0] ?? "")
  )
    reveal.add(node.key);
  const walk: (
    node: Node,
    depth: number,
    path: string,
    trail: ReadonlySet<string>,
  ) => ValueRow[] = (node, depth, path, trail) => {
    const id = `${path}/${node.key}`;
    const kids = ix.kids(node.key).filter((kid) => !trail.has(kid.key));
    const opened = (reveal.has(node.key) && node.key !== selected) !== ui.flipped.has(id);
    const next = new Set([...trail, node.key]);
    const sub = keep || opened ? kids.flatMap((kid) => walk(kid, depth + 1, id, next)) : [];
    if (keep && !keep(node) && !sub.length) return [];
    const open = sub.length > 0;
    const hidden = open ? [] : below(node.key);
    return [
      {
        id,
        node,
        depth,
        hasKids: kids.length > 0,
        open,
        focus: Boolean(ix.focus(node.key)),
        insideBad:
          (node.assessment?.s ?? 0) < 0
            ? []
            : hidden.filter((kid) => (kid.assessment?.s ?? 0) < 0).map((kid) => kid.title),
        dispute: ix.openDispute(node.key) || hidden.some((kid) => ix.openDispute(kid.key)),
        multi: node.inside.length > 1 ? node.inside.map(ix.title) : [],
      },
      ...sub,
    ];
  };
  return {
    rows: ix.tops().flatMap((node) => walk(node, 0, "v", new Set())),
    limits: ix.limits().flatMap((node) => walk(node, 0, "l", new Set())),
  };
}

export type DutyRow = {
  id: string;
  depth: number;
  hasKids: boolean;
  open: boolean;
  node: Node;
  title: string;
  focus: boolean;
  sproutInside: boolean;
};

/** «Ответственности»: the tree of nodes. A branch is open when the root or flipped; a search or the filter opens every match. */
export function dutyRows(ix: Index, ui: Ui) {
  const query = ui.query.trim().toLowerCase();
  type Item = { node: Node; kids: Item[] };
  const item: (node: Node) => Item = (node) => ({ node, kids: ix.duties(node.key).map(item) });
  const all: (it: Item) => Item[] = (it) => it.kids.flatMap((kid) => [kid, ...all(kid)]);
  const important = (it: Item) => Boolean(it.node.sprout) || Boolean(ix.focus(it.node.key));
  const keep = query
    ? (it: Item) => it.node.title.toLowerCase().includes(query)
    : ui.important
      ? important
      : null;
  const walk: (it: Item, depth: number, path: string) => DutyRow[] = (it, depth, path) => {
    const id = `${path}/${it.node.key}`;
    const opened = (depth === 0) !== ui.flipped.has(id);
    const sub = keep || opened ? it.kids.flatMap((kid) => walk(kid, depth + 1, id)) : [];
    if (keep && !keep(it) && !sub.length) return [];
    const open = sub.length > 0;
    const hidden = open ? [] : all(it);
    return [
      {
        id,
        depth,
        hasKids: it.kids.length > 0,
        open,
        node: it.node,
        title: it.node.title,
        focus: Boolean(ix.focus(it.node.key)),
        sproutInside: hidden.some((kid) => Boolean(kid.node.sprout)),
      },
      ...sub,
    ];
  };
  return ix.duties(null).flatMap((node) => walk(item(node), 0, "r"));
}

/** `flipped` with every branch above the node open, so its row shows in the tree; the same set when it already does. */
export function unfolded(ix: Index, flipped: ReadonlySet<string>, key: string) {
  const next = new Set(flipped);
  let id = "r";
  let same = true;
  ix.trail(key).forEach((parent, depth) => {
    id += `/${parent.key}`;
    if ((depth === 0) !== next.has(id)) return;
    next[depth === 0 ? "delete" : "add"](id);
    same = false;
  });
  return same ? flipped : next;
}

/** A thread where BB holds a question or an approval open. */
export type Request = { threadId: string; title: string };

/** The root of the value side: the value without a parent. */
export const rootKey = (board: Board) => board.roots.values;

/** The count on the navigation entry and on «Нужен ты»: BB's open questions and the day's review while it waits. */
export const needCount = (board: Board, requests: readonly Request[]) =>
  requests.length + (board.reviews?.today && !board.reviews.today.done ? 1 : 0);

export type JournalLine = {
  id: string;
  day: string;
  time: string;
  node: Node | null;
  text: string;
  kind: Entry["kind"];
  principle: string | null;
  dispute: Dispute | null;
  value: Node | null;
  action: "Переиграть" | "Отменить" | null;
  words: boolean;
  undone: { words: string | null } | null;
};

const LOOK_RESULTS = {
  now: "обновил «Сейчас»",
  same: "без изменений в карточке",
  asked: "спросил тебя",
  unfinished: "ход не завершился",
};
const startedLooks = (ix: Index, key: string) =>
  ix.board.looks.filter((look) => look.key === key && look.startedAt !== null);

/** The line under the rhythm buttons of a card: what the chosen rhythm does now. */
export function rhythmLine(ix: Index, node: Node) {
  const { looksOn, automations, asking, grid } = ix.board;
  if (node.rhythm == null) return "Не выбран: сам узел не просыпается.";
  if (node.rhythm === "события") return "Только события: будят подписки и ты.";
  if (node.rhythmAutomation)
    return {
      on: "Выбран. Будит своё расписание BB.",
      paused: "Своё расписание BB на паузе.",
      unavailable: "Своё расписание BB недоступно.",
    }[automations[node.rhythmAutomation] ?? "unavailable"];
  if (!looksOn) return "Выбран. Взгляды выключены в настройках.";
  if (node.sprout) return "Начнёт действовать, когда оставишь росток.";
  if (node.level !== "сам" && node.level !== "советуется") return "Выбран, но узел спит.";
  if (!node.threadId) return "Выбран. У узла пока нет треда.";
  if (asking.includes(node.threadId)) return "Ждёт твоего ответа: взгляды стоят.";
  const last = startedLooks(ix, node.key).at(-1);
  const next = !grid[node.key]
    ? "Срок назначается."
    : last && last.endedAt === null
      ? "Взгляд идёт сейчас."
      : `Следующий взгляд — ${days.format(grid[node.key]!.due)}.`;
  return `${next} ${last ? `Прошлый — ${days.format(last.startedAt!)}${last.result ? `: ${LOOK_RESULTS[last.result]}` : ""}.` : "Прошлого ещё не было."}`;
}

const MONTHS = "янв фев мар апр мая июн июл авг сен окт ноя дек".split(" ");
const WEEKDAYS = "вс пн вт ср чт пт сб".split(" ");
/** "4 дек". */
export const shortDay = (at: number) =>
  `${new Date(at).getDate()} ${MONTHS[new Date(at).getMonth()]}`;
/** "пт 4 дек". */
export const weekDay = (at: number) => `${WEEKDAYS[new Date(at).getDay()]} ${shortDay(at)}`;

/** A rhythm at three lengths: «2 недели», «2 нед», «2н»; the label of a BB schedule is «своё» when short; a dash when there is none. */
export function rhythmLabels(rhythm: Node["rhythm"]) {
  if (rhythm == null) return { full: "—", mid: "—", short: "—" };
  if (typeof rhythm === "number")
    return rhythm % 7
      ? { full: rhythmName(rhythm), mid: `${rhythm} дн`, short: `${rhythm}д` }
      : { full: rhythmName(rhythm), mid: `${rhythm / 7} нед`, short: `${rhythm / 7}н` };
  const [mid, short] = (
    {
      события: ["соб", "соб"],
      день: ["день", "д"],
      неделя: ["нед", "н"],
      месяц: ["мес", "м"],
    } as Record<string, [string, string]>
  )[rhythm] ?? ["своё", "своё"];
  return { full: rhythm, mid, short };
}

export type Mark = {
  at: number;
  kind: "now" | "same" | "asked" | "unfinished" | "going" | "run";
};
export const MARKS: Record<Mark["kind"], string> = {
  now: "Взгляд по ритму — обновил «Сейчас»",
  same: "Взгляд по ритму — карточка не менялась",
  asked: "Взгляд по ритму — спросил тебя",
  unfinished: "Взгляд начат — ход не завершился",
  going: "Взгляд по ритму — идёт сейчас",
  run: "Другой ход — причина плагину не видна",
};
const LAST_LOOK = {
  now: "обновил «Сейчас»",
  same: "карточка не менялась",
  asked: "спросил тебя",
  unfinished: "ход не завершился",
};

export type RhythmRow = DutyRow & {
  label: { full: string; mid: string; short: string };
  by: "owner" | "delegated" | "none";
  off: boolean;
  /** The dues the plugin answered, and the node's grid while the plugin wakes it. */
  dues: number[];
  grid: { period: number; since: number; due: number; ahead: boolean } | null;
  marks: Mark[];
  last: { day: string; result: string | null; now: string } | null;
  next: { text: string; why: boolean };
};

/** «Ритмы»: the tree of the left panel with each node's rhythm, its dues, what its thread did and what comes next. */
export function rhythmRows(ix: Index, ui: Ui) {
  const { looksOn, grid, asking, automations } = ix.board;
  const looks = Map.groupBy(ix.board.looks, (look) => look.key);
  const runs = Map.groupBy(ix.board.runs, (run) => run.key);
  const day = (at: number) => {
    const d = Math.round((startOfDay(at) - startOfDay(ix.now)) / DAY);
    return d === 0 ? "сегодня" : d === -1 ? "вчера" : d === 1 ? "завтра" : null;
  };
  return dutyRows(ix, { ...ui, query: "", important: false }).map((row) => {
    const node = row.node;
    const period = rhythmDays(node.rhythm);
    const stands = standing(node, automations);
    const waits = !!node.threadId && asking.includes(node.threadId);
    const on = !stands && looksOn ? grid[node.key] : undefined;
    const started = (looks.get(node.key) ?? []).filter((look) => look.startedAt !== null);
    const last = started.at(-1);
    const why =
      stands ??
      (!looksOn
        ? "—"
        : waits
          ? "ждёт твоего ответа"
          : !on
            ? "срок назначается"
            : last && last.endedAt === null
              ? "идёт сейчас"
              : null);
    return {
      ...row,
      label: rhythmLabels(node.rhythm),
      by: node.rhythm == null ? "none" : node.rhythmBy ? "delegated" : "owner",
      off: node.rhythm != null && node.rhythm !== "события" && !on,
      dues: (looks.get(node.key) ?? []).map((look) => look.due),
      grid: on ? { period: period! * DAY, since: on.since, due: on.due, ahead: !waits } : null,
      marks: [
        ...started.map((look) => ({
          at: look.startedAt!,
          kind: look.result ?? ("going" as const),
        })),
        ...(runs.get(node.key) ?? []).map((run) => ({ at: run.at, kind: "run" as const })),
      ],
      last: last
        ? {
            day: day(last.startedAt!) ?? shortDay(last.startedAt!),
            result: last.result && LAST_LOOK[last.result],
            now:
              last.result === "now" || last.result === "same"
                ? node.now
                    .trim()
                    .split("\n")[0]!
                    .replace(/^[-*] /, "")
                : "",
          }
        : null,
      next: { text: why ?? day(on!.due) ?? weekDay(on!.due), why: why !== null },
    } satisfies RhythmRow;
  });
}

/**
 * The dues to draw in a window. Behind now: the dues that were answered and the grid's points since the
 * node joined it, nothing earlier. Ahead: the nearest due and the ones after it, unless the rhythm stands.
 */
export function dueTicks(
  row: Pick<RhythmRow, "dues" | "grid">,
  from: number,
  to: number,
  now: number,
) {
  const { grid } = row;
  const points = new Set(row.dues);
  if (grid) {
    const first =
      grid.due + Math.ceil((Math.max(from, grid.since) - grid.due) / grid.period) * grid.period;
    for (let at = first; at <= (grid.ahead ? to : now); at += grid.period) points.add(at);
  }
  const shown = [...points].filter((at) => at >= from && at <= to).toSorted((a, b) => a - b);
  const next = grid?.ahead && grid.due <= to ? grid.due : null;
  return {
    past: shown.filter((at) => at !== next && at <= now),
    next,
    ahead: shown.filter((at) => at !== next && at > now),
  };
}

/** A window up to now, split by whether the plugin was running: the stretches it was not, and the ones it was. */
export function watch(board: Board, from: number, now: number) {
  const seen = board.observed
    .map((part) => ({ from: Math.max(part.from, from), to: Math.min(part.to ?? now, now) }))
    .filter((part) => part.from < part.to);
  const gaps: { from: number; to: number }[] = [];
  let at = from;
  for (const part of seen) {
    if (part.from > at) gaps.push({ from: at, to: part.from });
    at = Math.max(at, part.to);
  }
  if (at < now) gaps.push({ from: at, to: now });
  return { gaps, seen };
}

/** "1,4 взгляда": what the chosen rhythms come to in a day, over the nodes a look wakes. */
export function looksPerDay(ix: Index) {
  const shown =
    Math.round(looksADay(ix.board.nodes.filter((node) => node.kind === "responsibility")) * 10) /
    10;
  return `${shown.toLocaleString("ru")} ${Number.isInteger(shown) ? plural(shown, "взгляд", "взгляда", "взглядов") : "взгляда"}`;
}

export function journalLine(ix: Index, entry: Entry) {
  const node = ix.node(entry.node) ?? null;
  const raw = entry.text.replace(/(\d) (?=\d{3}\b)/g, "$1\u202f");
  const prefix = [node?.title, ix.node(node?.parentKey ?? "")?.title].find(
    (title) => title && raw.startsWith(`${title}: `),
  );
  const text = prefix ? raw.slice(prefix.length + 2) : raw;
  const d = daysAgo(entry.at, ix.now);
  return {
    id: entry.id,
    day: d <= 0 ? "Сегодня" : d === 1 ? "Вчера" : days.format(Date.parse(entry.at)),
    time: clock.format(Date.parse(entry.at)),
    node,
    text,
    kind: entry.kind,
    principle: entry.principle,
    dispute: ix.board.disputes.find((dispute) => dispute.id === entry.dispute) ?? null,
    value: ix.node(entry.value ?? "") ?? null,
    action: entry.undoable ? (entry.kind === "principle" ? "Переиграть" : "Отменить") : null,
    words: entry.kind === "principle" || entry.kind === "default",
    undone: entry.undone && { words: entry.undone.words },
  } satisfies JournalLine;
}

export const journalToday = (ix: Index) =>
  ix.board.journal.filter((entry) => daysAgo(entry.at, ix.now) <= 0).length;

export const BLOCK_W = 160;
const COLUMN = 220;
const GAP = 22;
const MARGIN = 14;

export type Place = { x: number; y: number };
export type Block = { node: Node; x: number; y: number; h: number; chips: Node[]; rest: Node[] };
export type Edge = {
  id: string;
  d: string;
  tone: "p" | "n" | "z";
  strength: number;
  keys: string[];
  tip: string;
  loop: { x: number; y: number } | null;
};
export type Sheet = {
  width: number;
  height: number;
  blocks: Block[];
  edges: Edge[];
  shelf: Node[];
};

const chipWidth = (title: string) => Math.min(139, title.length * 6.8 + 24);

/**
 * The sheet of «Схема»: a block per value without a parent and per limit, the parts that matter as chips inside,
 * arrows «влияет» between blocks. A block stands where it was put (`places`: the plugin's saved places, seeded from
 * the approved mockup); one without a place takes the nearest free spot by what it is linked to.
 */
export function sheet(ix: Index, places: ReadonlyMap<string, Place> = new Map()) {
  const blocks = [...ix.tops(), ...ix.limits()];
  const isBlock = new Set(blocks.map((node) => node.key));
  const host = (key: string) => {
    for (
      let node = ix.node(key), depth = 0;
      node && depth < 20;
      node = ix.node(node.inside[0] ?? ""), depth++
    )
      if (isBlock.has(node.key)) return node.key;
    return null;
  };
  const links = ix.valueLinks().flatMap((link) => {
    const from = host(link.from);
    const to = host(link.to);
    return from && to && from !== to ? [{ link, from, to }] : [];
  });
  const linked = new Set(links.flatMap(({ from, to }) => [from, to]));
  const shown = blocks.filter((node) => linked.has(node.key));
  const shelf = blocks.filter((node) => !linked.has(node.key));

  const chipsOf = (key: string) => {
    const kids = ix.kids(key).filter((kid) => kid.inside[0] === key);
    const chips = kids.filter(
      (kid) =>
        ix.ins(kid.key).length + ix.outs(kid.key).length > 0 ||
        kid.assessment ||
        ix.openDispute(kid.key),
    );
    return { chips, rest: ix.kids(key).filter((kid) => !chips.includes(kid)) };
  };
  const height = (node: Node, chips: Node[], rest: Node[]) => {
    if (!chips.length && !(node.assessment && rest.length)) return 54;
    let rows = 1;
    let line = 0;
    for (const width of [
      ...chips.map((chip) => chipWidth(chip.title)),
      ...(rest.length ? [22] : []),
    ]) {
      if (line && line + width > 139) {
        rows++;
        line = 0;
      }
      line += width + 3;
    }
    return 54 + rows * 21 + 4;
  };

  const outs = Map.groupBy(links, ({ from }) => from);
  const back = new Set<string>();
  const seen = new Map<string, 1 | 2>();
  const visit = (key: string) => {
    seen.set(key, 1);
    for (const { to } of outs.get(key) ?? []) {
      if (seen.get(to) === 1) back.add(`${key}>${to}`);
      else if (!seen.has(to)) visit(to);
    }
    seen.set(key, 2);
  };
  for (const node of shown.toSorted((a, b) => a.key.localeCompare(b.key)))
    if (!seen.has(node.key)) visit(node.key);
  const column = new Map(shown.map((node) => [node.key, 0]));
  for (let pass = 0; pass < shown.length; pass++) {
    for (const { from, to } of links)
      if (!back.has(`${from}>${to}`))
        column.set(to, Math.max(column.get(to)!, column.get(from)! + 1));
  }

  const result: Block[] = [];
  const free = (x: number, y: number, h: number) =>
    result.every(
      (block) =>
        x + BLOCK_W + MARGIN <= block.x ||
        block.x + BLOCK_W + MARGIN <= x ||
        y + h + MARGIN <= block.y ||
        block.y + block.h + MARGIN <= y,
    );
  const add = (item: Node, at: Place) => {
    const { chips, rest } = chipsOf(item.key);
    result.push({ node: item, x: at.x, y: at.y, h: height(item, chips, rest), chips, rest });
  };
  for (const item of shown) {
    const at = places.get(item.key);
    if (at) add(item, at);
  }
  const neighbours = Map.groupBy(
    links.flatMap(({ from, to }) => [
      [from, to],
      [to, from],
    ]),
    ([key]) => key,
  );
  const unplaced = shown
    .filter((item) => !places.has(item.key))
    .toSorted((a, b) => column.get(a.key)! - column.get(b.key)! || ix.rank(a, b));
  for (const item of unplaced) {
    const { chips, rest } = chipsOf(item.key);
    const h = height(item, chips, rest);
    const near = (neighbours.get(item.key) ?? []).flatMap(([, other]) =>
      result.filter((block) => block.node.key === other),
    );
    const target = {
      x: 16 + column.get(item.key)! * COLUMN,
      y: near.length ? near.reduce((sum, block) => sum + block.y, 0) / near.length : 12,
    };
    const bottom = Math.max(12, ...result.map((block) => block.y + block.h + MARGIN));
    let best: Place | null = null;
    let cost = Infinity;
    for (
      let x = 16;
      x <= Math.max(target.x, ...result.map((block) => block.x)) + COLUMN;
      x += COLUMN / 2
    ) {
      for (let y = 12; y <= bottom + 10; y += 10) {
        const distance = Math.abs(x - target.x) * 1.5 + Math.abs(y - target.y);
        if (distance < cost && free(x, y, h)) {
          best = { x, y };
          cost = distance;
        }
      }
    }
    add(item, best ?? { x: target.x, y: bottom });
  }
  const contentBottom = Math.max(12, ...result.map((block) => block.y + block.h));
  const width = Math.max(BLOCK_W + 32, ...result.map((block) => block.x + BLOCK_W + 16));
  const height2 = contentBottom + GAP + (shelf.length ? 64 : 0);

  const boxes = new Map(result.map((block) => [block.node.key, block]));
  const pairs = new Map<string, { from: string; to: string; links: Influence[] }>();
  for (const { link, from, to } of links) {
    const pair = pairs.get(`${from}>${to}`) ?? { from, to, links: [] };
    pair.links.push(link);
    pairs.set(`${from}>${to}`, pair);
  }
  type Side = "l" | "r" | "t" | "b";
  const sideOf = (a: Block, b: Block) => {
    const sides: [Side, Side] =
      b.x >= a.x + BLOCK_W + 8
        ? ["r", "l"]
        : b.x + BLOCK_W + 8 <= a.x
          ? ["l", "r"]
          : b.y > a.y
            ? ["b", "t"]
            : ["t", "b"];
    return sides;
  };
  const ends = [...pairs.values()].map((pair) => {
    const a = boxes.get(pair.from)!;
    const b = boxes.get(pair.to)!;
    const [from, to] = sideOf(a, b);
    return { pair, a, b, sides: [from, to] as const };
  });
  const ports = new Map<string, { id: string; along: number }[]>();
  const centre = (block: Block) => ({ x: block.x + BLOCK_W / 2, y: block.y + block.h / 2 });
  for (const end of ends) {
    for (const [block, side, other] of [
      [end.a, end.sides[0], end.b],
      [end.b, end.sides[1], end.a],
    ] as const) {
      const key = `${block.node.key}:${side}`;
      ports.set(key, [
        ...(ports.get(key) ?? []),
        {
          id: `${end.pair.from}>${end.pair.to}`,
          along: side === "l" || side === "r" ? centre(other).y : centre(other).x,
        },
      ]);
    }
  }
  const point = (block: Block, side: Side, id: string) => {
    const list = ports.get(`${block.node.key}:${side}`)!.toSorted((p, q) => p.along - q.along);
    const at = (list.findIndex((port) => port.id === id) + 1) / (list.length + 1);
    if (side === "l" || side === "r") {
      const span = Math.max(0, block.h - 20);
      return {
        x: side === "r" ? block.x + BLOCK_W : block.x,
        y: block.y + 10 + span * at,
        nx: side === "r" ? 1 : -1,
        ny: 0,
      };
    }
    return {
      x: block.x + 20 + (BLOCK_W - 40) * at,
      y: side === "b" ? block.y + block.h : block.y,
      nx: 0,
      ny: side === "b" ? 1 : -1,
    };
  };
  const edges: Edge[] = ends.map(({ pair, a, b, sides }) => {
    const id = `${pair.from}>${pair.to}`;
    const p = point(a, sides[0], id);
    const q = point(b, sides[1], id);
    const x1 = p.x + p.nx * 2;
    const y1 = p.y + p.ny * 2;
    const x2 = q.x + q.nx * 7;
    const y2 = q.y + q.ny * 7;
    const pull = Math.max(24, Math.min(140, Math.hypot(x2 - x1, y2 - y1) * 0.4));
    const strongest = pair.links.reduce((best, link) =>
      link.strength > best.strength ? link : best,
    );
    const tone = pair.links.some((link) => (link.now ?? 0) < 0)
      ? "n"
      : pair.links.some((link) => (link.now ?? 0) > 0)
        ? "p"
        : "z";
    const mutual = pairs.has(`${pair.to}>${pair.from}`) && pair.from < pair.to;
    const f = (n: number) => n.toFixed(1);
    return {
      id,
      d: `M${f(x1)} ${f(y1)}C${f(x1 + p.nx * pull)} ${f(y1 + p.ny * pull)} ${f(x2 + q.nx * pull)} ${f(y2 + q.ny * pull)} ${f(x2)} ${f(y2)}`,
      tone,
      strength: strongest.strength,
      keys: [
        ...new Set([pair.from, pair.to, ...pair.links.flatMap((link) => [link.from, link.to])]),
      ],
      tip: pair.links.map((link) => linkSentence(ix, link)).join("\n"),
      loop: mutual
        ? {
            x: Math.round((centre(a).x + centre(b).x) / 2),
            y: Math.round((centre(a).y + centre(b).y) / 2 + 3),
          }
        : null,
    };
  });
  return { width, height: height2, blocks: result, edges, shelf };
}

/** "Сон поднимает «Радость» — определяюще. «…»" */
export function linkSentence(ix: Index, link: Influence) {
  return `${ix.title(link.from)} ${link.sign < 0 ? "роняет" : "поднимает"} «${ix.title(link.to)}» — ${ix.strengthWord(link.strength)}${link.quote ? `. «${link.quote}»` : ""}`;
}

/**
 * The «Примерка»: what would move along the links if `key` were in state `s`. The shift reaches a target in the share
 * of its strength (определяюще 1, явно ⅓, слабо 1/9; not named counts as явно), three steps out, the second and third
 * at 0.6 more; shifts under 0.3 are not shown. Nothing is saved.
 */
export function trial(ix: Index, key: string, s: number) {
  const out = new Map<string, number>();
  const strongest = ix.factor(3) || 1;
  const share = (strength: number) => ix.factor(strength || 2) / strongest;
  const links = ix.valueLinks();
  let wave = new Map([[key, s - (ix.state(key)?.s ?? 0)]]);
  const seen = new Set([key]);
  for (let step = 0; step < 3; step++) {
    const next = new Map<string, number>();
    for (const [from, shift] of wave) {
      for (const link of links)
        if (link.from === from && !seen.has(link.to))
          next.set(
            link.to,
            (next.get(link.to) ?? 0) + shift * link.sign * share(link.strength) * (step ? 0.6 : 1),
          );
    }
    for (const [to, shift] of next) {
      if (Math.abs(shift) < 0.3) next.delete(to);
      else {
        seen.add(to);
        out.set(to, shift);
      }
    }
    wave = next;
  }
  return out;
}

/** «Рычаги»: the values whose named outgoing links weigh most, by the sum of their multipliers; the first five. */
export function levers(ix: Index) {
  return ix
    .values()
    .filter((node) => node.kind !== "limit")
    .map((node) => ({
      node,
      weight: ix.outs(node.key).reduce((sum, link) => sum + ix.factor(link.strength), 0),
    }))
    .filter((lever) => lever.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.node.title.localeCompare(b.node.title, "ru"))
    .slice(0, 5);
}

/** «Ещё не названо» on the card of «Жизнь целиком». */
export function unnamed(ix: Index) {
  const values = ix.values().filter((node) => node.kind !== "limit");
  const links = ix.valueLinks();
  return {
    disputes: ix.board.disputes.filter((dispute) => !dispute.principle),
    weak: { count: links.filter((link) => !link.strength).length, of: links.length },
    noWords: values.filter((node) => !node.sections["Что это"]),
    drafts: values.filter((node) => node.draftTitle),
    lone: values.filter((node) => !ix.ins(node.key).length && !ix.outs(node.key).length),
  };
}

export type Lane = {
  who: string;
  node: Node | null;
  title: string;
  rel: string;
  cells: ValueEvent[][];
};

const kindsOf = (events: ValueEvent[], ...kinds: ValueEvent["kind"][]) =>
  events.filter((event) => kinds.includes(event.kind)).length;

/** «Кто с ней работал»: a lane for each node that acts on it or touched it, and for him, the reviews and the data; 14 days. */
export function lanes(ix: Index, key: string) {
  const events = ix.events(key);
  const actors = ix
    .ins(key)
    .flatMap((link) => (ix.node(link.from)?.kind === "responsibility" ? [link.from] : []));
  const who = (event: ValueEvent) => (event.who.startsWith("review") ? "review" : event.who);
  const owner = ix.board.owner.id;
  const order = (id: string) => (ix.node(id) ? 0 : id === owner ? 1 : id === "review" ? 2 : 3);
  return [...new Set([...actors, ...events.map(who)])]
    .toSorted((a, b) => order(a) - order(b))
    .map((id) => {
      const mine = events.filter((event) => who(event) === id);
      const node = ix.node(id) ?? null;
      const rel = node
        ? [
            actors.includes(id) ? "действует" : "",
            kindsOf(mine, "ask", "principle") ? `спросил ${kindsOf(mine, "ask", "principle")}` : "",
            kindsOf(mine, "trigger") ? `разбужен ${kindsOf(mine, "trigger")}` : "",
            kindsOf(mine, "assess") ? `оценил ${kindsOf(mine, "assess")}` : "",
          ]
            .filter(Boolean)
            .join(" · ")
        : ({
            [owner]: "разговоры и твои оценки",
            review: "оценки в обзорах",
            data: "оценки по данным",
          }[id] ?? "");
      return {
        who: id,
        node,
        title: node?.title ?? { [owner]: "Ты", review: "Обзоры", data: "Данные" }[id] ?? id,
        rel,
        cells: Array.from({ length: 14 }, (_, at) =>
          mine.filter((event) => daysAgo(event.at, ix.now) === 13 - at),
        ),
      };
    });
}

/** The value's activity of 14 days: how often it was asked, whom it woke, how often assessed, and the count by day. */
export function activity(ix: Index, key: string) {
  const events = ix.events(key);
  return {
    asked: kindsOf(events, "ask", "principle"),
    woke: kindsOf(events, "trigger"),
    assessed: kindsOf(events, "assess"),
    byDay: Array.from(
      { length: 14 },
      (_, at) => events.filter((event) => daysAgo(event.at, ix.now) === 13 - at).length,
    ),
    last: events.slice(0, 3),
  };
}

export const EVENT_WORD: Record<ValueEvent["kind"], string> = {
  trigger: "разбудила",
  ask: "спросил",
  principle: "по принципу",
  assess: "оценка",
  talk: "разговор",
};

/** Who touched a value, in a word: a node's title, «Ты», «Обзоры», «Данные». */
export const eventWho = (ix: Index, event: ValueEvent) =>
  event.who === ix.board.owner.id
    ? "Ты"
    : event.who.startsWith("review")
      ? "Обзоры"
      : event.who === "data"
        ? "Данные"
        : ix.title(event.who);

/** A goal's distance or a measure's value, in words. */
export function measureLine(ix: Index, node: Node) {
  const unit = node.measure?.unit ?? node.progress?.unit;
  const tail = unit ? ` ${unit}` : "";
  if (node.progress)
    return `${node.state === "reached" ? "достигнута" : "в пути"}: ${number(node.progress.value)} из ${number(node.progress.target)}${tail}`;
  const measure = ix.board.measures[node.key];
  if (!measure) return null;
  const good = node.measure?.good
    .replace(">=", "от ")
    .replace("<=", "до ")
    .replace(/-?\d+(\.\d+)?/, (target) => number(Number(target)));
  return `${measure.ok ? "в порядке" : "не в порядке"}: ${number(measure.value)}${tail}${good ? ` при цели ${good}${tail}` : ""}, ${days.format(Date.parse(measure.at))}`;
}

export const nodesWord = (count: number) => counted(count, "узел", "узла", "узлов");
