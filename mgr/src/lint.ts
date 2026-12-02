import { existsSync, readFileSync } from "node:fs";
import { ONTOLOGY } from "./lib/cards";
import { clip } from "./lib/home";
import { parseNote } from "./lib/vault";

const NOW_LINES = 8;
const HASH = /(?<![\p{L}\p{N}_])(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,}(?![\p{L}\p{N}_])/u;
const IDS = /(?<![\p{L}\p{N}_])(?:thr|arun|auto)_[A-Za-z0-9_-]+/u;

export function noise(text: string) {
  const plain = text.replace(/https?:\/\/\S+|\]\([^)]*\)|(?<![^\s`'"«(])~?\/\S+/gu, " ");
  const hash = plain.match(HASH)?.[0];
  if (hash) return `хеш коммита «${hash}»`;
  const id = plain.match(IDS)?.[0];
  if (id) return `id треда, запуска или расписания «${id}»`;
  const glued = plain
    .match(/\p{L}{25,}/gu)
    ?.find((run) => /\p{Script=Cyrillic}/u.test(run) && /\p{Script=Latin}/u.test(run));
  if (glued) return `склеенные слова «${clip(glued, 40)}»`;
  return null;
}

function nowLines(text: string) {
  if (!/^node: /m.test(text)) return 0;
  const note = parseNote(text);
  const now =
    note.decisions < 0
      ? ""
      : note.lines
          .slice(note.now + 1, note.decisions)
          .join("\n")
          .trim();
  return now ? now.split("\n").length : 0;
}

function ontology(text: string) {
  if (!/^node: /m.test(text)) return "";
  const { front } = parseNote(text);
  return JSON.stringify(ONTOLOGY.map((key) => front[key] ?? null));
}

export function lint(text: string, before: string, after: string) {
  const found = noise(text);
  if (found)
    return `в тексте ${found}. В заметки пиши знание словами: что верно и почему; хеши, id и ход работы оставь в своём треде или в отчёте`;
  const lines = nowLines(after);
  if (lines > NOW_LINES && lines > nowLines(before))
    return `«Сейчас» станет длиной ${lines} строк, можно до ${NOW_LINES}: оставь только состояние, знание — в заметки поля`;
  if (ontology(before) !== ontology(after))
    return `ключи узла (${ONTOLOGY.join(", ")}) меняет только mgr card set`;
  return null;
}

if (import.meta.main) {
  const [before, after] = Bun.argv
    .slice(2)
    .map((path) => (existsSync(path) ? readFileSync(path, "utf8") : ""));
  const why = lint(await Bun.stdin.text(), before, after);
  if (why) {
    console.log(why);
    process.exit(1);
  }
}
