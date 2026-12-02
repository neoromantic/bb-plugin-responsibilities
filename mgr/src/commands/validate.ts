import { loadCards, validateCards } from "../lib/cards";

export const name = "validate";
export const summary =
  "check every node note: fields, sections, parents, «Влияет» and «Споры», places; exit 1 on problems";
export function run() {
  const problems = validateCards();
  if (problems.length)
    throw new Error(`${problems.length} problems in cards\n${problems.join("\n")}`);
  console.log(`ok: ${loadCards().length} cards`);
}
