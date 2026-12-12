import { parseArgs } from "node:util";
import { addDecision, readCard, saveCard, writeIndex } from "../lib/cards";
import { runCommand } from "../lib/commands";
import { stamp, today } from "../lib/home";
import { entries, markUndone, record } from "../lib/journal";
import { undoReview } from "../lib/reviews";

export const name = "journal";
export const summary = `[--key KEY] [--json] — what the system did without the owner: a росток grown, a node put to sleep, a focus ended, a look by rhythm; and the day review · journal undo ID ["words"] — take it back · journal look KEY — the plugin records a finished look, its line on stdin`;

export async function run(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { key: { type: "string" }, json: { type: "boolean" } },
    allowPositionals: true,
  });
  if (positionals[0] === "undo")
    return undo(
      positionals[1],
      positionals.slice(2).join(" ").replace(/\s+/g, " ").trim() || undefined,
    );
  if (positionals[0] === "look" && (positionals.length === 2 || positionals.length === 3))
    return look(positionals[1], positionals[2]);
  if (positionals.length) throw new Error(`usage: journal ${summary}`);
  const shown = entries().filter((entry) => !values.key || entry.key === values.key);
  if (values.json) return console.log(JSON.stringify(shown, null, 2));
  for (const entry of shown)
    console.log(
      `${entry.id} · ${stamp(entry.at)} · ${entry.line}${entry.undone ? ` · ты отменил${entry.undone.words ? `: «${entry.undone.words}»` : ""}` : ""}`,
    );
}

async function look(key: string, due?: string) {
  const card = readCard(key);
  if (card.thread && card.thread === process.env.BB_THREAD_ID)
    throw new Error("запись о своём взгляде узел не пишет: её пишет плагин");
  const line = (await Bun.stdin.text()).trim();
  if (!line) throw new Error("usage: journal look KEY — the line on stdin");
  if (due && !/^\d+$/.test(due)) throw new Error("journal look: invalid due");
  record({ kind: "look", key, line }, due ? `j_look_${key}_${due}` : undefined);
}

async function undo(entryId: string | undefined, words: string | undefined) {
  const entry = entries().find((candidate) => candidate.id === entryId);
  if (!entry)
    throw new Error(
      `usage: journal undo ID ["words"] — ID from mgr journal${entryId ? `; ${entryId} не найден` : ""}`,
    );
  if (entry.undone) throw new Error(`${entry.id} уже отменён ${stamp(entry.undone.at)}`);
  if (entry.kind === "review") undoReview(entry);
  else if (entry.kind === "sprout") await runCommand("sprout", ["rm", entry.key]);
  else if (entry.kind === "sleep") {
    const card = readCard(entry.key);
    if (!card.asleep)
      throw new Error(
        `${entry.key} уже не спит по решению системы: уровень с тех пор ставили вручную`,
      );
    saveCard({ ...card, level: entry.was, asleep: undefined });
    addDecision(card, `- ${today()} — Разбужен: усыпление отменено, уровень снова «${entry.was}».`);
    writeIndex();
  } else throw new Error(`${entry.id}: запись «${entry.kind}» — это факт, отменять нечего`);
  markUndone(entry.id, words);
  console.log(`${entry.id}: отменено${words ? `, слова: «${words}»` : ""}`);
}
