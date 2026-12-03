import { parseArgs } from "node:util";
import { claimants, isDue, measure, movedAway } from "../keeper/measure";
import { MEASURES, type Measures, reading, readMeasures, verdict } from "../keeper/state";
import { loadCards } from "../lib/cards";
import { writeJson } from "../lib/home";
import { node } from "../lib/node";
import { assess, stateNumber } from "../lib/values";

export const name = "measure";
export const summary =
  "[KEY] [--seed] — run the measures whose inputs changed; a value whose good / not good flipped (or that has no assessment) is assessed by the data; a value turning bad or a goal moving away names the responsibilities that should hear it · --seed — store all, no claims";

export async function run(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { seed: { type: "boolean" } },
  });
  const cards = loadCards();
  const only = positionals[0] && (await node(positionals[0], cards));
  if (only && !only.measure) throw new Error(`у ${only.key} нет мерила`);
  const before = readMeasures();
  const due = (only ? [only] : cards).filter(
    (card) => card.measure && (values.seed || isDue(card, before[card.key])),
  );
  const results = await Promise.all(
    due.map((card) => measure(card, before[card.key]).catch((error: Error) => error)),
  );

  const fresh: Measures = {};
  due.forEach((card, index) => {
    const result = results[index];
    if (result instanceof Error)
      return console.error(`mgr: ${card.key}: мерило не сработало: ${result.message}`);
    fresh[card.key] = result;
    const was = before[card.key];
    const proposed = result.ok ? 1 : -1;
    if (
      !values.seed &&
      card.kind === "value" &&
      (!card.state || (was && was.ok !== result.ok)) &&
      (!card.state || stateNumber(card.state) !== proposed)
    )
      assess(card, proposed, "data", loadCards());
    const line = `${card.title}: ${reading(card, result)}`;
    const claim = values.seed
      ? null
      : card.kind === "goal"
        ? was && movedAway(card, was, result)
          ? `${line}, было ${was.value}`
          : null
        : !result.ok && was?.ok !== false
          ? line
          : null;
    if (!claim)
      return console.log(
        `${line} — ${!result.ok && card.kind !== "goal" && was?.ok === false ? "всё ещё не в порядке" : verdict(card, result)}`,
      );
    console.log(
      `${claim} — ${card.kind === "goal" ? "дальше от цели" : "не в порядке"}; кому сказать: ${claimants(
        card,
        cards,
      )
        .map((responsibility) => responsibility.key)
        .join(", ")}`,
    );
  });
  if (due.length) writeJson(MEASURES, { ...readMeasures(), ...fresh });
}
