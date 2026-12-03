import { type Card, children, KIND_NAMES, loadCards } from "../lib/cards";

export const name = "list";
export const summary = "the whole tree: key, title, level (or kind for values and goals)";
export function run() {
  const cards = loadCards();
  const print = (card: Card, depth: number) => {
    const what = card.kind === "responsibility" ? card.level : KIND_NAMES[card.kind];
    console.log(
      `${"  ".repeat(depth)}${card.key} · ${card.title} · ${what}${card.thread ? "" : " · без треда"}`,
    );
    for (const child of children(cards, card.key)) print(child, depth + 1);
  };
  for (const root of cards.filter((card) => !card.parent)) print(root, 0);
}
