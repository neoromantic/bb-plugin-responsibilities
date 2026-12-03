import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  type Card,
  guarded,
  influenceLines,
  INFLUENCES,
  type Link,
  linkLine,
  links,
  linkTo,
  loadCards,
  sectionOrder,
  SIGNS,
  STRENGTHS,
} from "../lib/cards";
import { VAULT, write } from "../lib/home";
import { setSectionIn } from "../lib/vault";

export const name = "influence";
export const summary = `add FROM TO --sign поднимает|роняет [--strength ${STRENGTHS.join("|")}|0..3] [--quote "the owner's words"] · set ID --strength … · remove ID — a link «влияет» (ID: FROM>TO)`;

function strength(value: string) {
  const found = /^[0-3]$/.test(value)
    ? Number(value)
    : STRENGTHS.indexOf(value as (typeof STRENGTHS)[number]) + 1;
  if (!found && value !== "0") throw new Error(`--strength: ${STRENGTHS.join(", ")} или 0–3`);
  return found as Link["strength"];
}

function rewrite(card: Card, cards: Card[], to: string, link: Omit<Link, "to"> | null) {
  const target = cards.find((other) => other.key === to);
  const parsed = links(card, cards);
  const lines = influenceLines(card).flatMap((line, index) =>
    parsed[index]?.to === to ? (link ? [linkLine(linkTo(target!.note), link)] : []) : [line],
  );
  if (link && !parsed.some((found) => found.to === to))
    lines.push(linkLine(linkTo(target!.note), link));
  const file = join(VAULT, card.note);
  guarded([file], () =>
    write(
      file,
      setSectionIn(readFileSync(file, "utf8"), INFLUENCES, lines.join("\n"), sectionOrder(card)),
    ),
  );
}

export function run(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { sign: { type: "string" }, strength: { type: "string" }, quote: { type: "string" } },
    allowPositionals: true,
  });
  const [verb, ...rest] = positionals;
  const cards = loadCards();
  const node = (key: string | undefined) =>
    cards.find((card) => card.key === key) ??
    (() => {
      throw new Error(`unknown node: ${key}`);
    })();
  if (verb === "add") {
    const [from, to] = rest.map(node);
    if (!to || !values.sign || !(values.sign in SIGNS))
      throw new Error(`usage: mgr influence ${summary.split(" · ")[0]}`);
    const quote = values.quote
      ?.replace(/\s+/g, " ")
      .trim()
      .replace(/^«?(.*?)»?$/, "$1");
    rewrite(from, cards, to.key, {
      sign: SIGNS[values.sign as keyof typeof SIGNS],
      strength: values.strength ? strength(values.strength) : 0,
      words: quote ? `«${quote}»` : null,
    });
    return console.log(`${from.key}>${to.key}: ${values.sign}`);
  }
  if (!["set", "remove"].includes(verb) || !rest[0]?.includes(">"))
    throw new Error(`usage: mgr influence ${summary}`);
  const [from, to] = rest[0].split(">");
  const card = node(from);
  const link = links(card, cards).find((found) => found.to === to);
  if (!link) throw new Error(`нет связи ${rest[0]}`);
  if (verb === "remove") {
    rewrite(card, cards, to, null);
    return console.log(`${rest[0]}: связи больше нет`);
  }
  if (!values.strength)
    throw new Error(`usage: mgr influence set ID --strength ${STRENGTHS.join("|")}|0..3`);
  rewrite(card, cards, to, { ...link, strength: strength(values.strength) });
  console.log(`${rest[0]}: сила — ${STRENGTHS[strength(values.strength) - 1] ?? "не названа"}`);
}
