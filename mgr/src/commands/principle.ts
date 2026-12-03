import { parseArgs } from "node:util";
import { FROM, loadCards, principleLine, principleLines } from "../lib/cards";
import { today } from "../lib/home";
import { setPrinciples } from "../lib/values";
import { noise } from "../lint";

export const name = "principle";
export const summary = `add KEY "text" [--from "[[Note]]" | "a text outside the notes"] · list KEY · rm KEY N · set KEY N "text" (a correction: it becomes the owner's answer) — the node's principles`;

export function run(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { from: { type: "string" } },
    allowPositionals: true,
  });
  const [action, key, ...rest] = positionals;
  const card = loadCards().find((candidate) => candidate.key === key);
  if (!["add", "list", "rm", "set"].includes(action) || !key)
    throw new Error(`usage: mgr principle ${summary.split(" — ")[0]}`);
  if (!card) throw new Error(`unknown node: ${key}`);
  const list = principleLines(card);
  if (action === "list")
    return console.log(
      list.map((line, index) => `${index + 1}. ${line.slice(2)}`).join("\n") ||
        "принципов пока нет",
    );

  const number = action === "add" ? list.length + 1 : Number(rest.shift());
  if (!Number.isInteger(number) || number < 1 || number > list.length + Number(action === "add"))
    throw new Error(`N — номер строки из mgr principle list ${key} (1–${list.length})`);
  const text = rest.join(" ").replace(/\s+/g, " ").trim();
  if (action !== "rm" && !text)
    throw new Error("text is required: the principle in the owner's words, one line");
  const found = noise(text);
  if (found) throw new Error(`в принципе ${found}: в заметках только слова владельца`);
  if (values.from && !FROM.test(values.from))
    throw new Error(
      '--from: откуда взят принцип — ссылка на заметку "[[Заметка]]" или имя текста словами, без скобок',
    );
  if (values.from && action !== "add")
    throw new Error("--from only with add: a corrected principle is the owner's own answer");

  const line = principleLine({ date: today(), text, own: !values.from, from: values.from ?? null });
  const next =
    action === "rm"
      ? list.toSpliced(number - 1, 1)
      : list.toSpliced(number - 1, action === "set" ? 1 : 0, line);
  setPrinciples([{ card, lines: next }]);
  console.log(
    `${key}: ${action === "rm" ? `принцип ${number} убран` : `${number}. ${line.slice(2)}`}`,
  );
}
