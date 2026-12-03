import { parseArgs } from "node:util";
import { type Card, loadCards, type Side, slug } from "../lib/cards";
import {
  addDispute,
  addPrinciple,
  dispute,
  dropPrinciple,
  markDispute,
  principleHomes,
} from "../lib/values";

export const name = "dispute";
export const summary = `add INSIDE --a KEY|"words" --b KEY|"words" · resolve ID --principle "the owner's words" · reopen ID — the principle no longer decides it`;

const side = (text: string | undefined, cards: Card[]) => {
  if (!text?.trim()) throw new Error(`usage: mgr dispute ${summary}`);
  const found: Side = cards.some((card) => card.key === text)
    ? { key: text }
    : { text: text.trim() };
  return found;
};

export function run(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { a: { type: "string" }, b: { type: "string" }, principle: { type: "string" } },
    allowPositionals: true,
  });
  const [verb, id] = positionals;
  const cards = loadCards();
  if (verb === "add") {
    const inside = cards.find((card) => card.key === id);
    if (!inside) throw new Error(`unknown node: ${id}`);
    const [a, b] = [values.a ? side(values.a, cards) : { key: inside.key }, side(values.b, cards)];
    addDispute(inside, a, b, cards);
    return console.log(
      `${[a, b].map((one) => one.key ?? slug(one.text!)).join("~")}: спор внутри «${inside.title}» открыт`,
    );
  }
  if (!["resolve", "reopen"].includes(verb) || !id)
    throw new Error(`usage: mgr dispute ${summary}`);
  const found = dispute(id, cards);
  if (verb === "resolve") {
    const words = values.principle?.replace(/\s+/g, " ").trim();
    if (!words) throw new Error("--principle: принцип словами владельца, одной строкой");
    addPrinciple(principleHomes(found, cards), words, cards);
    markDispute(found, words);
    return console.log(`${id}: решён — «${words}»`);
  }
  if (!found.principle) throw new Error(`${id} и так открыт`);
  for (const key of new Set([found.inside, ...principleHomes(found, cards)]))
    dropPrinciple(key, found.principle);
  markDispute(found, null);
  console.log(`${id}: снова открыт`);
}
