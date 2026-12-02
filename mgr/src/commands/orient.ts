import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { addNote, type Card, linkTo, loadCards, slug, valueRoot } from "../lib/cards";
import { VAULT } from "../lib/home";

export const name = "orient";
export const summary = `add --kind value|goal --title "…" [--parent KEY] [--what "…"] [--horizon 2027|2027-03|2027-03-14] — a new value or goal (without --parent: a top value inside the root of values); prints its key`;

const UNSAFE = /[\\/:*?"<>|#^[\]]/g;

function newKey(title: string, parent: Card | undefined, cards: Card[]) {
  const base = [parent?.key, slug(title) || "orientir"].filter(Boolean).join("-");
  let key = base;
  for (let count = 2; cards.some((card) => card.key === key); count++) key = `${base}-${count}`;
  return key;
}

function planOrientir(
  values: { kind?: string; title?: string; parent?: string; what?: string; horizon?: string },
  cards: Card[],
) {
  if (!["value", "goal"].includes(values.kind ?? "") || !values.title?.trim())
    throw new Error(`usage: mgr orient ${summary.split(" — ")[0]}`);
  const top = valueRoot(cards);
  if (!top) throw new Error("нет корня ценностей: сначала mgr init");
  const parent = values.parent ? cards.find((card) => card.key === values.parent) : top;
  if (!parent) throw new Error(`unknown node: ${values.parent}`);
  if (parent.kind !== "value" && parent.kind !== "goal")
    throw new Error(
      `${parent.key} — ${parent.kind === "limit" ? "ограничение" : "ответственность"}: ценность лежит внутри ценности или цели; на что влияет ответственность — mgr influence add`,
    );

  const title = values.title.trim().replace(/\s+/g, " ");
  const file = title.replace(UNSAFE, "-");
  const note =
    parent === top
      ? join(dirname(top.note), file, `${file}.md`)
      : join(dirname(parent.note), `${file}.md`);
  if (existsSync(join(VAULT, note))) throw new Error(`${note} уже есть`);
  const key = newKey(title, parent === top ? undefined : parent, cards);
  const front = {
    node: key,
    kind: values.kind,
    title: file === title ? null : title,
    parent: linkTo(parent.note),
    horizon: values.horizon ?? null,
  };
  const what = values.what?.trim();
  return {
    key,
    note,
    front,
    sections: (what ? [["Что это", what]] : []) as [string, string][],
    home: parent,
  };
}

export function run(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      kind: { type: "string" },
      title: { type: "string" },
      parent: { type: "string" },
      what: { type: "string" },
      horizon: { type: "string" },
    },
    allowPositionals: true,
  });
  if (positionals[0] !== "add") throw new Error(`usage: mgr orient ${summary.split(" — ")[0]}`);
  const plan = planOrientir(values, loadCards());
  addNote(plan.note, plan.front, plan.sections, plan.home);
  console.log(`${plan.key}: ${plan.note}`);
}
