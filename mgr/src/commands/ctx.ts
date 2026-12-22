import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { measureLine, readMeasures } from "../keeper/state";
import { bb } from "../lib/bb";
import {
  type Card,
  children,
  INFLUENCES,
  KIND_NAMES,
  links,
  loadCards,
  MANAGER_WORK,
  orientirsAbove,
  PRINCIPLES,
  principles,
  sections,
} from "../lib/cards";
import { dispatched, ownership, pruneDispatched } from "../lib/executors";
import {
  clip,
  MGR,
  OWNER,
  OWNER_NAME,
  readFront,
  roleFile,
  RULES,
  stamp,
  VAULT,
} from "../lib/home";
import { node } from "../lib/node";
import { assessments, influences, NOW_WORDS, stateWord, valueEvents } from "../lib/values";
import { parseNote } from "../lib/vault";

export const name = "ctx";
export const summary =
  "[KEY] — read-only, once when the work needs it, not again after a context compaction: card, principles, «Сейчас», last decisions, what else the note holds, open child threads, the rules · --worker — an executor's brief";

const BUDGET = 3400,
  CARD = 1800,
  NOW = 850,
  LINE = 400,
  SHOWN = { decisions: 5, executors: 6, valueEvents: 5 };

function rest(card: Card) {
  const note = parseNote(readFileSync(join(VAULT, card.note), "utf8"));
  const before = note.lines
    .slice(note.close + 1, note.block)
    .join(" ")
    .trim();
  const lines = note.lines.slice(note.end);
  while (lines.length && !lines.at(-1)!.trim()) lines.pop();
  const level = (line: string) => line.match(/^(#{1,6}) /)?.[1].length ?? 0;
  const headings = lines.flatMap((line, index) => {
    if (!level(line)) return [];
    const next = lines.findIndex(
      (other, later) => later > index && level(other) && level(other) <= level(line),
    );
    return [`${line.replace(/^#+ /, "")} (${(next < 0 ? lines.length : next) - index})`];
  });
  return [
    ...(before ? [`В начале заметки: ${before}`] : []),
    ...(headings.length ? [`В заметке ещё: ${headings.join(", ")}`] : []),
  ];
}

type Executor = { id: string; status: string; title: string | null; parentThreadId: string | null };
function briefing(card: Card, cards: Card[], executors: Executor[] | Error) {
  const found = sections(card.body);
  const text = (names: string[]) =>
    names
      .filter((heading) => found[heading])
      .map((heading) => `## ${heading}\n${found[heading]}`)
      .join("\n\n");
  let left = BUDGET;
  const out: string[] = [];
  const add = (piece: string, max: number) => {
    const fitted = clip(piece, Math.max(1, Math.min(max, left)));
    left -= fitted.length + 1;
    out.push(fitted);
  };
  const section = (heading: string, lines: string[], max: number) => {
    out.push("", `## ${heading}`);
    for (const line of lines) if (left > 80) add(line, max);
  };
  const keys = (list: string[]) => clip(list.join(", "), 200) || "—";

  const value = card.kind !== "responsibility";
  const titleOf = (key: string) => cards.find((other) => other.key === key)?.title ?? key;
  add(
    `○ ${card.title} (${card.key}) · ${KIND_NAMES[card.kind]}${card.kind === "limit" ? "" : ` · уровень: ${card.level ?? "спит"}`} · владелец: ${process.env.NODES_OWNER_NAME ? `${OWNER_NAME}, ` : ""}id ${OWNER}`,
    200,
  );
  add(
    `внутри: ${keys(card.inside)} · ${value ? "части" : "дети"}: ${keys(children(cards, card.key).map((child) => child.key))}${value ? "" : ` · влияет: ${keys(links(card, cards).map((link) => link.to))}`}`,
    500,
  );
  if (value && card.kind !== "limit") {
    const last = assessments(cards).findLast((entry) => entry.value === card.key);
    out.push(
      `состояние: ${last ? `${stateWord(last.s)} — оценил ${last.by}, ${stamp(last.at)}` : "оценки нет"} · обзор: ${card.review ?? "неделя"}`,
    );
  }
  out.push(
    `дом: ${join(VAULT, card.note)}`,
    `тред: ${card.thread ?? "пока нет (появится при первой необходимости)"}`,
  );
  if (!value) out.push(MANAGER_WORK);
  if (card.measure) out.push(`мерило: ${measureLine(card, readMeasures())}`);
  out.push("");
  add(
    text(
      Object.keys(found).filter(
        (heading) => heading !== PRINCIPLES && !(value && heading === INFLUENCES),
      ),
    ),
    CARD,
  );
  if (value) {
    const state = (key: string) => cards.find((other) => other.key === key)?.state ?? "без оценки";
    const now = influences(cards).flatMap((link) =>
      (link.to === card.key
        ? [`- ← ${titleOf(link.from)} (${state(link.from)})`]
        : link.from === card.key
          ? [`- → ${titleOf(link.to)} (${state(link.to)})`]
          : []
      ).map(
        (head) =>
          `${head}: ${link.sign > 0 ? "поднимает" : "роняет"}, ${["сила не названа", "слабо", "явно", "определяюще"][link.strength]}; сейчас ${NOW_WORDS[String(link.now) as keyof typeof NOW_WORDS]}`,
      ),
    );
    if (now.length) section("Влияния сейчас", now, 200);
  }
  const rules = [card, ...orientirsAbove(card, cards)].flatMap((owner) =>
    principles(owner).map(
      (principle) =>
        `- ${owner === card ? "" : `${owner.title}: `}${principle.text}${principle.from ? ` (из ${principle.from})` : ""}`,
    ),
  );
  if (rules.length)
    section("Принципы: по ним выбирай; взятые «из» текстов — только для обратимого", rules, 250);
  if (value) {
    const events = valueEvents()
      .filter((event) => event.value === card.key)
      .slice(-SHOWN.valueEvents)
      .reverse();
    const kinds = {
      ask: "спросил",
      principle: "решено принципом",
      trigger: "разбудила",
      assess: "оценка",
      talk: "разговор",
    };
    if (events.length)
      section(
        "Последние события",
        events.map(
          (event) =>
            `- ${stamp(event.at)} · ${kinds[event.kind]} · ${titleOf(event.who)} — ${clip(event.text, 120)}`,
        ),
        200,
      );
  }

  out.push("", "## Сейчас");
  add(card.now || "(пусто — запиши в своей заметке)", NOW);
  if (card.decisions.length) section("Решения", card.decisions.slice(0, SHOWN.decisions), 250);
  const more = rest(card);
  if (more.length) out.push("");
  for (const line of more) if (left > 80) add(line, LINE);

  if (executors instanceof Error)
    out.push("", `## Дочерние треды: не удалось узнать (${clip(executors.message, 80)})`);
  else if (executors.length) {
    const ledger = dispatched();
    out.push(
      "",
      `## Дочерние треды, открыты: ${executors.length}`,
      ...executors.slice(0, SHOWN.executors).map((thread) => {
        const why = ownership(thread, card.thread, cards, ledger);
        const next = !ledger[thread.id]
          ? `без записи mgr dispatch: запустил сам — после приёмки bb thread archive ${thread.id}; иначе закрывает тот, кто начал`
          : why
            ? `не закрывать: ${clip(why, 90)}`
            : `если принял итог всей задачи — ${MGR} close ${thread.id}`;
        return `- ${thread.id} ${thread.status} — ${clip(thread.title ?? "", 50)} · ${next}`;
      }),
    );
  }
  out.push("", value ? readFront(roleFile("value")!).body.trim() : readFront(RULES).body.trim());
  return out.join("\n");
}

export async function run(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { worker: { type: "boolean" } },
    allowPositionals: true,
  });
  const cards = loadCards();
  const card = await node(positionals[0], cards);

  if (values.worker) {
    const found = sections(card.body);
    console.log(
      [
        `Ты работаешь на узел ○ ${card.title} (${card.key}). Его дом: ${join(VAULT, card.note)}.`,
        clip(
          ["Что это", "Зачем", "Можно без вопроса", "Только с тобой", "Где живёт"]
            .filter((heading) => found[heading])
            .map((heading) => `## ${heading}\n${found[heading]}`)
            .join("\n\n"),
          CARD,
        ),
        `Закончил или упёрся — отчитайся соразмерно задаче: результат, подтверждение и точный путь, либо блокер.\nВопрос, который решает ${OWNER_NAME}, — в своём треде, с вариантом по умолчанию.\nДеньги, сообщения людям, публичное и необратимое — только когда это разрешил ${OWNER_NAME}.`,
      ].join("\n\n"),
    );
    return;
  }

  let executors: Executor[] | Error = [];
  if (card.thread) {
    const threads: (Executor & { archivedAt?: number | null; visibility?: string })[] | Error =
      await bb(["thread", "list", "--parent-thread", card.thread, "--include-hidden"]).catch(
        (error: Error) => error,
      );
    const nodeThreads = new Set(cards.map((other) => other.thread));
    const owned = dispatched();
    if (!(threads instanceof Error)) {
      const activeIds = new Set(
        threads.filter((thread) => !thread.archivedAt).map((thread) => thread.id),
      );
      if (threads.length < 50) {
        const stale = Object.entries(owned)
          .filter(([threadId, entry]) => entry.by === card.thread && !activeIds.has(threadId))
          .map(([threadId]) => threadId);
        pruneDispatched(stale);
      }
    }
    executors =
      threads instanceof Error
        ? threads
        : threads.filter(
            (thread) =>
              !thread.archivedAt &&
              !nodeThreads.has(thread.id) &&
              (thread.visibility !== "hidden" || owned[thread.id]?.key === card.key),
          );
  }
  console.log(briefing(card, cards, executors));
}
