import { children, loadCards } from "../lib/cards";
import { node } from "../lib/node";

export const name = "children";
export const summary = "[KEY] — keys of the direct child nodes";
export async function run(argv: string[]) {
  const cards = loadCards();
  for (const child of children(cards, (await node(argv[0], cards)).key)) console.log(child.key);
}
