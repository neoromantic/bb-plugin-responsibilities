import { parseArgs } from "node:util";
import { KIND_NAMES, loadCards, saveCard, STATES, type StateWord, writeIndex } from "../lib/cards";
import { OWNER } from "../lib/home";
import { node, sender } from "../lib/node";
import { assess, isValue, stateNumber } from "../lib/values";

export const name = "value";
export const summary = `assess KEY --state ${STATES.join("|")}|-2..2 [--by ${OWNER}|review:day|review:week|data|KEY] — the state now, into the note and the assessments file beside the root of values · keep-title KEY — the title is the owner's`;

export async function run(argv: string[]) {
  const args = argv.flatMap((arg, index) =>
    arg === "--state" && /^-\d$/.test(argv[index + 1] ?? "")
      ? []
      : argv[index - 1] === "--state" && /^-\d$/.test(arg)
        ? [`--state=${arg}`]
        : [arg],
  );
  const { values, positionals } = parseArgs({
    args,
    options: { state: { type: "string" }, by: { type: "string" } },
    allowPositionals: true,
  });
  const [verb, key] = positionals;
  const cards = loadCards();
  if (!["assess", "keep-title"].includes(verb) || !key)
    throw new Error(`usage: mgr value ${summary}`);
  const card = await node(key, cards);
  if (!isValue(card))
    throw new Error(
      `${key} — ${KIND_NAMES[card.kind]}: оценивают и называют здесь ценность или цель`,
    );
  if (verb === "keep-title") {
    saveCard({ ...card, draft: undefined }, cards);
    writeIndex();
    return console.log(`${key}: название «${card.title}» — твоё`);
  }
  const word = values.state ?? "";
  const s = /^-?[0-2]$/.test(word)
    ? Number(word)
    : STATES.includes(word as StateWord)
      ? stateNumber(word as StateWord)
      : null;
  if (s === null) throw new Error(`--state: ${STATES.join(", ")} или -2…2`);
  const me = sender(cards);
  const by = values.by ?? (cards.some((other) => other.key === me) ? me : OWNER);
  if (
    ![OWNER, "review:day", "review:week", "data"].includes(by) &&
    !cards.some((other) => other.key === by)
  )
    throw new Error(`--by: ${OWNER}, review:day, review:week, data или ключ узла`);
  assess(card, s, by, cards);
  console.log(`${key}: ${STATES[s + 2]} (оценил: ${by})`);
}
