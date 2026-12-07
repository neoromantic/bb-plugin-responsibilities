import { z } from "zod";

export const levelSchema = z.enum(["спит", "советуется", "сам"]);
export type Level = z.infer<typeof levelSchema>;

const stamp = z.object({ by: z.string(), at: z.string() });
const assessment = z.object({ s: z.number().int().min(-2).max(2), by: z.string(), at: z.string() });

const node = z.object({
  key: z.string(),
  kind: z.enum(["responsibility", "value", "goal", "limit"]),
  title: z.string(),
  parentKey: z.string().nullable(),
  inside: z.array(z.string()),
  level: levelSchema.nullable(),
  threadId: z.string().nullable(),
  note: z.string(),
  sections: z.record(z.string(), z.string()),
  now: z.string(),
  changedAt: z.number().nullish(),
  state: z.string().nullable().default(null),
  measure: z.object({ good: z.string(), unit: z.string().nullish() }).nullish(),
  progress: z
    .object({ value: z.number(), target: z.number(), unit: z.string().nullable() })
    .nullish(),
  horizon: z.string().nullish(),
  principles: z
    .array(z.object({ text: z.string(), own: z.boolean(), from: z.string().nullable() }))
    .optional(),
  sprout: stamp.nullish(),
  asleep: stamp.nullish(),
  draftTitle: z.boolean().default(false),
  review: z.string().nullish(),
  assessment: assessment.nullish(),
  assessments: z.array(assessment).default([]),
  stale: z.boolean().default(false),
});

const entry = z.object({
  id: z.string(),
  at: z.string(),
  node: z.string(),
  kind: z.enum(["principle", "default", "sprout", "sleep", "trigger", "review", "focus"]),
  text: z.string(),
  principle: z.string().nullable(),
  dispute: z.string().nullable(),
  value: z.string().nullable(),
  undoable: z.boolean(),
  undone: z.object({ at: z.string(), words: z.string().nullable() }).nullable(),
});

const influence = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  sign: z.number(),
  strength: z.number().int().min(0).max(3),
  quote: z.string().nullable(),
  source: z.string().nullable(),
  now: z.number().nullable(),
});

const side = z.object({ key: z.string().nullish(), text: z.string().nullish() });
const dispute = z.object({
  id: z.string(),
  inside: z.string(),
  a: side,
  b: side,
  principle: z.string().nullable(),
  applied: z.number(),
});

const valueEvent = z.object({
  value: z.string(),
  at: z.string(),
  who: z.string(),
  kind: z.enum(["ask", "principle", "trigger", "assess", "talk"]),
  text: z.string(),
  s: z.number().nullable(),
});

/** The reviews beyond the day, each a проработка with the guide. */
export const reviewSchema = z.enum(["week", "month", "quarter", "year"]);

const reviews = z.object({
  rhythms: z.array(
    z.object({
      id: z.string(),
      about: z.string(),
      last: z.string().nullable(),
      next: z.string().nullable(),
    }),
  ),
  due: z.array(z.object({ id: reviewSchema, about: z.string() })).default([]),
  today: z
    .object({
      done: z.boolean(),
      focusCandidates: z.array(z.object({ key: z.string(), why: z.string().nullish() })),
      toAssess: z.array(
        z.object({
          key: z.string(),
          prefill: z.object({ s: z.number(), text: z.string() }).nullable(),
        }),
      ),
    })
    .nullable(),
});

export const monitorSchema = z.object({
  name: z.string(),
  owner: z.string(),
  interval: z.number(),
  healthy: z.number().nullable(),
  status: z.enum(["pending", "ok", "retrying", "error"]),
  reason: z.string().nullish(),
  lastAttempt: z.number().nullish(),
  lastTick: z.number().nullish(),
  nextRetry: z.number().nullish(),
  nextDue: z.number().nullish(),
  error: z.string().nullable(),
  failures: z.number(),
  label: z.string().optional(),
  explicitOnly: z.boolean(),
  pullOnly: z.boolean(),
});

/** What `mgr export --json` prints: the core's contract, read as is. */
export const exportSchema = z.object({
  subscriptions: z.array(
    z.object({
      thread: z.string(),
      name: z.string(),
      scope: z.string(),
      tier: z.enum(["immediate", "digest", "pull"]),
      sources: z.array(z.string()),
      pending: z.number(),
      revision: z.number(),
      updatedAt: z.number(),
    }),
  ),
  monitors: z.array(monitorSchema),
  roots: z.object({ responsibilities: z.string().nullable(), values: z.string().nullable() }),
  arithmetic: z.object({
    states: z.array(z.string()).length(5),
    strengths: z.array(z.object({ n: z.number(), word: z.string(), factor: z.number() })),
  }),
  nodes: z.array(node),
  influences: z.array(influence),
  disputes: z.array(dispute),
  valueEvents: z.array(valueEvent),
  journal: z.array(entry),
  measures: z.record(z.string(), z.object({ value: z.number(), at: z.string(), ok: z.boolean() })),
  focus: z.array(
    z.object({ key: z.string(), till: z.string(), by: z.string(), reason: z.string().nullish() }),
  ),
  reviews: reviews.nullable(),
});

/** The export with what the plugin adds: subscriber titles, scheme places, the owner, the notes folder and the collector switch. */
export const boardSchema = exportSchema.extend({
  subscriptionTitles: z.record(z.string(), z.string()),
  layout: z.record(z.string(), z.object({ x: z.number(), y: z.number() })),
  owner: z.object({ id: z.string(), name: z.string() }),
  notes: z.object({ root: z.string(), obsidian: z.boolean() }),
  collector: z.boolean(),
});
export type Board = z.infer<typeof boardSchema>;
export type Node = Board["nodes"][number];
export type Influence = Board["influences"][number];
export type Dispute = Board["disputes"][number];
export type ValueEvent = Board["valueEvents"][number];
export type Entry = Board["journal"][number];

const plurals = new Intl.PluralRules("ru");
/** The word for one, few or many of `count`. */
export function plural(count: number, one: string, few: string, many: string) {
  const form = plurals.select(count);
  return form === "one" ? one : form === "few" ? few : many;
}
/** "1 вопрос", "3 вопроса", "5 вопросов". */
export const counted = (count: number, one: string, few: string, many: string) =>
  `${count} ${plural(count, one, few, many)}`;
export const questions = (count: number) => counted(count, "вопрос", "вопроса", "вопросов");

const numbers = new Intl.NumberFormat("ru");
/** "7 013": thousands apart by a thin space that does not break. */
export const number = (value: number) => numbers.format(value).replace(/\s/g, " ");
export const days = new Intl.DateTimeFormat("ru", { day: "numeric", month: "long" });
export const clock = new Intl.DateTimeFormat("ru", { hour: "2-digit", minute: "2-digit" });
export const sameDay = (a: number, b: number) =>
  new Date(a).toDateString() === new Date(b).toDateString();
