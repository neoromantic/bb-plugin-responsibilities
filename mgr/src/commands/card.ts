import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FIELDS,
  guarded,
  isRhythm,
  levelOf,
  loadCards,
  PRINCIPLES,
  RHYTHM_HELP,
  saveCard,
  sectionOrder,
  WIRES,
  WIRING,
} from "../lib/cards";
import { runCommand } from "../lib/commands";
import { OWNER_NAME, VAULT, write } from "../lib/home";
import { node } from "../lib/node";
import { parseNote, setSectionIn } from "../lib/vault";

export const name = "card";
export const summary =
  "[KEY] — the node's frontmatter and system block · card set KEY FIELD VALUE — change one field (YAML; parent takes a key, or a list of keys for a value; empty removes it) or one section of the block («Что это», «Как видно, что хорошо», …: its text)";

export async function run(argv: string[]) {
  if (argv[0] !== "set") {
    const card = await node(argv[0]);
    const note = parseNote(readFileSync(join(VAULT, card.note), "utf8"));
    return console.log(
      [
        card.note,
        ...note.lines.slice(0, note.close + 1),
        ...note.lines.slice(note.block, note.decisions + 1),
        ...card.decisions,
      ].join("\n"),
    );
  }

  const [key, field, value] = argv.slice(1);
  const cards = loadCards();
  const card = cards.find((candidate) => candidate.key === key);
  if (!card) throw new Error(`unknown node: ${key}`);
  const parts = sectionOrder(card).filter((heading) => heading !== PRINCIPLES);
  if (![...FIELDS, ...parts].includes(field) || value === undefined)
    throw new Error(
      `usage: card set KEY FIELD VALUE; fields: ${FIELDS.join(", ")}; sections: ${parts.join(", ")}`,
    );
  if (field === "level" && card.thread && card.thread === process.env.BB_THREAD_ID)
    throw new Error(`свой уровень узел не меняет: это решает ${OWNER_NAME}`);
  if (field === "rhythm" && card.thread && card.thread === process.env.BB_THREAD_ID)
    throw new Error(`свой ритм узел не меняет: это решает ${OWNER_NAME}`);
  const file = join(VAULT, card.note);
  const parsed = [...WIRES, "horizon"].includes(field) ? value || undefined : Bun.YAML.parse(value);
  if (field === "rhythm" && parsed != null && !isRhythm(parsed))
    throw new Error(`rhythm: нужно ${RHYTHM_HELP}`);
  guarded([file, WIRING], () => {
    if (parts.includes(field))
      write(
        file,
        setSectionIn(readFileSync(file, "utf8"), field, value.trim(), sectionOrder(card)),
      );
    else if (field === "parent")
      saveCard({ ...card, inside: parsed == null ? [] : [parsed].flat().map(String) }, cards);
    else
      saveCard(
        {
          ...card,
          [field]: parsed,
          ...(field === "level" ? { asleep: undefined } : {}),
          ...(field === "rhythm" ? { rhythm_by: undefined, rhythm_automation: undefined } : {}),
          ...(field === "title" ? { draft: undefined } : {}),
        },
        cards,
      );
  });
  console.log(`${key}: ${field} = ${value || "(removed)"}`);
  if (
    field === "level" &&
    card.kind !== "responsibility" &&
    levelOf(card) === "спит" &&
    parsed !== "спит" &&
    !card.thread
  )
    await runCommand("thread", [key]);
}
