import { parseArgs } from "node:util";
import { focusOf, loadCards } from "../lib/cards";
import { dayName, setFocus, tillOf } from "../lib/focus";
import { OWNER } from "../lib/home";
import { node } from "../lib/node";

export const name = "focus";
export const summary = `[list] · add KEY --till today|week|YYYY-MM-DD [--reason "…"] · drop KEY — a temporary raised attention to a node, kept in «В фокусе» of the root of values`;

export async function run(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { till: { type: "string" }, reason: { type: "string" } },
    allowPositionals: true,
  });
  const [verb = "list", key] = positionals;
  const cards = loadCards();
  const list = focusOf(cards);
  if (verb === "list")
    return list.forEach((focus) =>
      console.log(
        `${focus.key} · до ${dayName(focus.till)}${focus.reason ? ` · ${focus.reason}` : ""}`,
      ),
    );
  if (!["add", "drop"].includes(verb) || !key)
    throw new Error(`usage: mgr focus ${summary.split(" — ")[0]}`);
  const card = await node(key, cards);
  if (verb === "drop") {
    if (!list.some((focus) => focus.key === card.key)) throw new Error(`${card.key} не в фокусе`);
    setFocus(
      list.filter((focus) => focus.key !== card.key),
      cards,
    );
    return console.log(`${card.key}: фокус снят`);
  }
  if (card.kind === "limit")
    throw new Error(`${card.key} — ограничение: это условие, ему внимание не нужно`);
  if (!values.till) throw new Error("--till: today, week или дата ГГГГ-ММ-ДД");
  const till = tillOf(values.till);
  const reason = values.reason?.replace(/\s+/g, " ").trim() || null;
  setFocus(
    [...list.filter((focus) => focus.key !== card.key), { key: card.key, till, by: OWNER, reason }],
    cards,
  );
  console.log(`${card.key}: в фокусе до ${dayName(till)}`);
}
