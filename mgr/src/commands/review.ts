import { parseArgs } from "node:util";
import { STATES, type StateWord } from "../lib/cards";
import { runCommand } from "../lib/commands";
import { answerDay, answeredToday } from "../lib/reviews";
import { stateNumber } from "../lib/values";

export const name = "review";
export const summary = `answer day [--focus KEY,KEY] [--state KEY=${STATES.join("|")}|-2..2,…] — «Готово» of the day card: the assessments (by review:day), focus till today, one journal entry · undo day — take it back`;

export async function run(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { focus: { type: "string" }, state: { type: "string" } },
    allowPositionals: true,
  });
  const [verb, id] = positionals;
  if (!["answer", "undo"].includes(verb) || id !== "day")
    throw new Error(`usage: mgr review ${summary.split(" — ")[0]}`);
  if (verb === "undo") {
    const entry = answeredToday();
    if (!entry) throw new Error("сегодня обзор дня не пройден: отменять нечего");
    return runCommand("journal", ["undo", entry.id]);
  }
  const list = (text?: string) =>
    (text ?? "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
  const states = list(values.state).map((pair) => {
    const [key, word] = pair.split("=");
    const s = /^-?[0-2]$/.test(word ?? "")
      ? Number(word)
      : STATES.includes(word as StateWord)
        ? stateNumber(word as StateWord)
        : null;
    if (!key || s === null)
      throw new Error(`--state ${pair}: нужно KEY=${STATES.join("|")} или KEY=-2…2`);
    return [key, s] as [string, number];
  });
  const entry = answerDay(list(values.focus), states);
  console.log(`${entry.id}: ${entry.line}`);
}
