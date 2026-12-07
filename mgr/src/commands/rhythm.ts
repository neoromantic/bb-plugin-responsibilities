import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { bb } from "../lib/bb";
import {
  type Card,
  guarded,
  isRhythm,
  loadCards,
  RHYTHM_HELP,
  saveCard,
  sectionOrder,
  sections,
} from "../lib/cards";
import { VAULT, write } from "../lib/home";
import { setSectionIn } from "../lib/vault";

export const name = "rhythm";
export const summary =
  "apply [--dry-run] FILE|- — rhythm decisions from a JSON file (mgr/README.md): the rhythm, who chose it, the agreed check for «По ритму», the BB automation that carries it; an unknown node or rhythm applies nothing · rhythm automations — the state of every automation a card names in rhythm_automation, JSON";

const SECTION = "По ритму";
const WORDS: Record<string, string | number | null> = {
  "по событию": "события",
  "раз в день": "день",
  "раз в неделю": "неделя",
  "раз в две недели": 14,
  "раз в месяц": "месяц",
  "нет (спит)": null,
};
type Decision = {
  rhythm?: unknown;
  by?: unknown;
  check?: unknown;
  check_replaces?: unknown;
  check_adds?: unknown;
  automationId?: unknown;
};
type Automation = {
  id: string;
  name: string;
  enabled: boolean;
  trigger: { triggerType: string; cron?: string };
  execution: { targetThreadId?: string };
};

function cardRhythm(value: unknown) {
  if (isRhythm(value)) return value as string | number;
  if (typeof value !== "string") return undefined;
  const days = value.match(/^раз в (\d+) (?:день|дня|дней)$/);
  if (days) return isRhythm(Number(days[1])) ? Number(days[1]) : undefined;
  return WORDS[value];
}
const shown = (rhythm: string | number | undefined) =>
  rhythm === undefined ? "—" : typeof rhythm === "number" ? `${rhythm} дн.` : rhythm;
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

function automationsOf() {
  const projects = new Map<string, Promise<Automation[]>>();
  return (card: Card) => {
    if (!card.project) return Promise.resolve([]);
    if (!projects.has(card.project))
      projects.set(card.project, bb(["automation", "list", "--project", card.project]));
    return projects.get(card.project)!;
  };
}

async function automations() {
  const cards = loadCards().filter((card) => card.rhythm_automation);
  const inProject = automationsOf();
  const states: Record<string, "on" | "paused" | "unavailable"> = {};
  for (const card of cards) {
    const found = (await inProject(card)).find(
      (automation) => automation.id === card.rhythm_automation,
    );
    states[card.rhythm_automation!] = !found ? "unavailable" : found.enabled ? "on" : "paused";
  }
  console.log(JSON.stringify(states));
}

export async function run(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { "dry-run": { type: "boolean" } },
    allowPositionals: true,
  });
  if (positionals[0] === "automations" && positionals.length === 1) return automations();
  if (positionals[0] !== "apply" || positionals.length !== 2)
    throw new Error(`usage: mgr rhythm ${summary}`);
  const dry = !!values["dry-run"];
  const file = JSON.parse(readFileSync(positionals[1] === "-" ? 0 : positionals[1], "utf8")) as {
    decisions?: Record<string, Decision>;
    proposals?: Record<string, unknown>;
  };
  if (!file.decisions || typeof file.decisions !== "object" || Array.isArray(file.decisions))
    throw new Error('файл: нужен объект {"decisions": {"<ключ узла>": { … }}}');

  const cards = loadCards();
  const problems: string[] = [];
  const unsigned: string[] = [];
  const plans = Object.entries(file.decisions).flatMap(([key, decision]) => {
    const card = cards.find((candidate) => candidate.key === key);
    if (!card || card.kind !== "responsibility")
      return (problems.push(`${key}: нет такой ответственности`), []);
    const automation = text(decision.automationId) || undefined;
    const known = cardRhythm(decision.rhythm);
    const rhythm = known === undefined && automation ? text(decision.rhythm) : known;
    if (rhythm === undefined || rhythm === "")
      return (
        problems.push(
          `${key}: ритм «${String(decision.rhythm)}» — нужно ${RHYTHM_HELP}, или словами: ${Object.keys(WORDS).join(", ")}, раз в N дней`,
        ),
        []
      );
    if (decision.by !== "owner" && decision.by !== "delegated") return (unsigned.push(key), []);
    return [{ card, decision, rhythm: rhythm ?? undefined, automation, by: decision.by }];
  });
  if (problems.length) throw new Error(`ничего не применено:\n${problems.join("\n")}`);

  const drafts = Object.keys(file.proposals ?? {}).filter((key) => !(key in file.decisions!));
  const count = { rhythm: 0, written: 0, added: 0, differs: 0, same: 0 };
  const inProject = automationsOf();
  for (const { card, decision, rhythm, automation, by } of plans) {
    const lines: string[] = [];
    const want = {
      rhythm,
      rhythm_by: rhythm !== undefined && by === "delegated" ? ("delegated" as const) : undefined,
      rhythm_automation: rhythm === undefined ? undefined : automation,
    };
    const changed =
      card.rhythm !== want.rhythm ||
      card.rhythm_by !== want.rhythm_by ||
      card.rhythm_automation !== want.rhythm_automation;
    if (changed) {
      count.rhythm++;
      lines.push(
        `ритм ${shown(card.rhythm)} → ${shown(rhythm)}${want.rhythm_by ? " (по поручению)" : ""}${want.rhythm_automation ? `, ведёт расписание BB ${want.rhythm_automation}` : ""}`,
      );
    }
    const current = (sections(card.body)[SECTION] ?? "").trim();
    const check = text(decision.check);
    const settled =
      !check || current === check || (decision.check_adds === true && current.includes(check));
    const next = settled
      ? null
      : !current || text(decision.check_replaces) === current
        ? check
        : decision.check_adds === true
          ? `${current}\n\n${check}`
          : null;
    if (next !== null && current && next !== check) {
      count.added++;
      lines.push(`«${SECTION}» дописано: ${check}`);
    } else if (next !== null) {
      count.written++;
      lines.push(`«${SECTION}» ${current ? "заменено" : "записано"}: ${check}`);
    } else if (!settled) {
      count.differs++;
      lines.push(
        `формулировка отличается, «${SECTION}» не тронут. Сейчас: ${current} · в решении: ${check}`,
      );
    }
    if (!changed && next === null) count.same++;
    if (dry) {
      const found = await inProject(card);
      const linked = found.find((candidate) => candidate.id === automation);
      if (automation)
        lines.push(
          linked
            ? `расписание BB «${linked.name}» (${linked.trigger.cron ?? "разовое"})${linked.enabled ? "" : " на паузе"}`
            : `расписание BB ${automation} недоступно`,
        );
      const others = found.filter(
        (candidate) =>
          isRhythm(rhythm) &&
          rhythm !== "события" &&
          card.thread &&
          candidate.execution.targetThreadId === card.thread &&
          candidate.id !== automation &&
          candidate.enabled &&
          candidate.trigger.triggerType === "schedule",
      );
      if (others.length)
        lines.push(
          `другие расписания BB треда, ритм не отменяют: ${others.map((other) => `${other.name} (${other.trigger.cron})`).join("; ")}`,
        );
    }
    for (const line of lines) console.log(`${card.key}: ${line}`);
    if (dry || (!changed && next === null)) continue;
    const note = join(VAULT, card.note);
    guarded([note], () => {
      if (next !== null)
        write(note, setSectionIn(readFileSync(note, "utf8"), SECTION, next, sectionOrder(card)));
      if (changed) saveCard({ ...card, ...want });
    });
  }
  if (unsigned.length)
    console.log(`без by (owner | delegated), не применены: ${unsigned.join(", ")}`);
  if (drafts.length) console.log(`черновики, не действуют и не хранятся: ${drafts.join(", ")}`);
  console.log(
    `${dry ? "будет — " : ""}ритм: ${count.rhythm} · «${SECTION}» записано: ${count.written} · дописано: ${count.added} · формулировка отличается: ${count.differs} · без by: ${unsigned.length} · черновиков: ${drafts.length} · без изменений: ${count.same}`,
  );
}
