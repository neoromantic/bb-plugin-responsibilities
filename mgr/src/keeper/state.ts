import type { Card } from "../lib/cards";
import { at, readJson, stamp } from "../lib/home";

export type Measured = { value: number; at: string; ok: boolean; previous?: number };
export type Measures = Record<string, Measured>;
type Progress = { value: number; target: number; unit: string | null };

export const MEASURES = at("state/measures.json");
export const readMeasures = () => readJson<Measures>(MEASURES, {});

export function parseGood(good: string) {
  const found = good.match(/^(>=|<=|>|<|=)\s*(-?\d+(?:\.\d+)?)$/);
  if (!found)
    throw new Error(`цель «${good}» не читается: нужно сравнение с числом, например ">= 70"`);
  return { op: found[1], target: Number(found[2]) };
}

export function goalState(card: Card, measures: Measures) {
  const measured = measures[card.key];
  if (!measured || !card.measure) return { state: null, progress: null };
  const progress: Progress = {
    value: measured.value,
    target: parseGood(card.measure.good).target,
    unit: card.measure.unit ?? null,
  };
  return { state: measured.ok ? "reached" : "on-the-way", progress };
}

export const reading = (card: Card, measured: Measured) =>
  `${measured.value}${card.measure!.unit ? ` ${card.measure!.unit}` : ""} при цели ${card.measure!.good}`;

export const verdict = (card: Card, measured: Measured) =>
  card.kind === "goal"
    ? measured.ok
      ? "цель достигнута"
      : "в пути"
    : measured.ok
      ? "в порядке"
      : "не в порядке";

export function measureLine(card: Card, measures: Measures) {
  if (!card.measure) return "мерила нет";
  const measured = measures[card.key];
  return measured
    ? `${reading(card, measured)} — ${verdict(card, measured)} (на ${stamp(measured.at)})`
    : `данных пока нет (цель ${card.measure.good})`;
}
