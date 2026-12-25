import { statSync } from "node:fs";
import { join } from "node:path";
import { goalState, readMeasures } from "../keeper/state";
import {
  type Card,
  focusOf,
  loadCards,
  PRINCIPLES,
  principles,
  responsibilityRoot,
  sections,
  STATES,
  STRENGTH,
  STRENGTHS,
  valueRoot,
} from "../lib/cards";
import { VAULT } from "../lib/home";
import { entries } from "../lib/journal";
import { dayCard, due, rhythms } from "../lib/reviews";
import { signalBoard } from "../lib/subscriptions";
import { savePlainNotes } from "../lib/vault";
import { allDisputes, assessments, influences, REVIEW_DAYS, valueEvents } from "../lib/values";

export const name = "export";
export const summary =
  "--json — everything the «Узлы» screen needs in one object: roots, nodes, links «влияет», disputes, events of values, focus, reviews, the journal, measures, subscriptions and source monitors (mgr/README.md)";

const DAY = 24 * 3600_000;
const DAYS = 14;
const HISTORY_DAYS = 30;

export function run(argv: string[]) {
  if (argv[0] !== "--json") throw new Error(`usage: mgr export ${summary}`);
  const cards = loadCards();
  savePlainNotes();
  const measures = readMeasures();
  const now = Date.now();
  const links = influences(cards);
  const journal = entries().filter((entry) => Date.parse(entry.at) > now - DAYS * DAY);
  const assessed = Map.groupBy(assessments(cards), (entry) => entry.value);
  const values = valueRoot(cards);
  const responsibilities = responsibilityRoot(cards);

  const filled = (card: Card) => {
    const found = sections(card.body);
    return {
      what: !!found["Что это"],
      measure: !!(card.measure || found["Как видно, что хорошо"]),
      ...(card.kind === "goal" ? { horizon: !!card.horizon } : {}),
      served: links.some((link) => link.to === card.key),
    };
  };
  const valueSide = (card: Card) => {
    const mine = assessed.get(card.key) ?? [];
    const last = mine.at(-1);
    const review = card.kind === "limit" ? null : (card.review ?? "неделя");
    const shown = (entry: (typeof mine)[number]) => ({ s: entry.s, by: entry.by, at: entry.at });
    return {
      draftTitle: !!card.draft,
      review,
      assessment: last ? shown(last) : null,
      assessments: mine
        .filter((entry) => Date.parse(entry.at) > now - HISTORY_DAYS * DAY)
        .map(shown),
      stale: !!last && !!review && now - Date.parse(last.at) > REVIEW_DAYS[review] * DAY,
      filled: filled(card),
    };
  };

  const applied = (principle: string) =>
    journal.filter(
      (entry) =>
        entry.kind === "principle" &&
        !entry.undone &&
        entry.by?.some((by) => by.principle === principle),
    ).length;
  const argued = allDisputes(cards);
  const focus = focusOf(cards);
  const last = new Map([...assessed].map(([key, mine]) => [key, mine.at(-1)!.s]));
  const all = rhythms();
  const byKey = new Map(cards.map((card) => [card.key, card]));
  const undoable = (entry: (typeof journal)[number]) =>
    !entry.undone &&
    (entry.kind === "review" ||
      (entry.kind === "sprout" && !!byKey.get(entry.key)?.sprout) ||
      (entry.kind === "sleep" && !!byKey.get(entry.key)?.asleep));

  console.log(
    JSON.stringify({
      ...signalBoard(),
      generatedAt: new Date().toISOString(),
      roots: { responsibilities: responsibilities?.key ?? null, values: values?.key ?? null },
      arithmetic: {
        states: STATES,
        strengths: STRENGTHS.map((word, index) => ({ n: index + 1, word, factor: STRENGTH[word] })),
      },
      nodes: cards.map((card) => ({
        key: card.key,
        kind: card.kind,
        title: card.title,
        parentKey: card.parent ?? null,
        inside: card.inside,
        level: card.level ?? null,
        horizon: card.horizon ?? null,
        threadId: card.thread ?? null,
        note: card.note,
        sections: Object.fromEntries(
          Object.entries(sections(card.body)).filter(([heading]) => heading !== PRINCIPLES),
        ),
        principles: principles(card),
        ...(card.kind === "responsibility"
          ? {
              rhythm: card.rhythm ?? null,
              rhythmBy: card.rhythm_by ?? null,
              rhythmAutomation: card.rhythm_automation ?? null,
            }
          : valueSide(card)),
        ...(card.kind === "goal" ? goalState(card, measures) : {}),
        now: card.now,
        changedAt: Math.floor(statSync(join(VAULT, card.note)).mtimeMs),
        measure: card.measure ? { good: card.measure.good, unit: card.measure.unit ?? null } : null,
        sprout: card.sprout ? { by: card.parent ?? null, at: card.sprout } : null,
        asleep: card.asleep ? { by: responsibilities?.key ?? null, at: card.asleep } : null,
      })),
      influences: links,
      disputes: argued.map(({ id, inside, a, b, principle }) => ({
        id,
        inside,
        a,
        b,
        principle,
        applied: principle ? applied(principle) : 0,
      })),
      valueEvents: valueEvents()
        .filter((event) => Date.parse(event.at) > now - DAYS * DAY)
        .sort((a, b) => b.at.localeCompare(a.at)),
      focus,
      reviews: values
        ? {
            rhythms: all,
            due: due(all),
            today: dayCard({ cards, focus, state: (key) => last.get(key) ?? null, measures }),
          }
        : null,
      journal: journal.map((entry) => ({
        id: entry.id,
        at: entry.at,
        node: entry.key,
        kind: entry.kind,
        text: entry.line,
        principle: entry.by?.[0].principle ?? null,
        dispute:
          argued.find((found) => found.principle && found.principle === entry.by?.[0].principle)
            ?.id ?? null,
        value: entry.value ?? null,
        undoable: undoable(entry),
        undone: entry.undone,
      })),
      measures,
    }),
  );
}
