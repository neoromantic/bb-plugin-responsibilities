import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import type { Level } from "./cards";
import { at, id } from "./home";

export type Entry = {
  id: string;
  at: string;
  kind: "principle" | "default" | "sprout" | "sleep" | "trigger" | "review" | "focus" | "look";
  key: string;
  line: string;
  by?: { key: string; principle: string }[];
  was?: Level;
  value?: string;
  review?: Answered;
};
export type Answered = { id: "day"; focus: string[]; states: { key: string; line: string }[] };
type Undo = { id: string; at: string; kind: "undo"; of: string; words?: string };
type Shown = Entry & { undone: { at: string; words: string | null } | null };

const FILE = at("state/journal.jsonl");

export function record(entry: Omit<Entry, "id" | "at">, entryId = id("j")) {
  const line: Entry = { id: entryId, at: new Date().toISOString(), ...entry };
  mkdirSync(at("state"), { recursive: true });
  appendFileSync(FILE, JSON.stringify(line) + "\n");
  return line;
}

export const markUndone = (of: string, words?: string) =>
  appendFileSync(
    FILE,
    JSON.stringify({
      id: id("j"),
      at: new Date().toISOString(),
      kind: "undo",
      of,
      ...(words ? { words } : {}),
    } satisfies Undo) + "\n",
  );

export function entries() {
  const all: (Entry | Undo)[] = existsSync(FILE)
    ? readFileSync(FILE, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line))
    : [];
  const undos = new Map(
    all.flatMap((item) => (item.kind === "undo" ? [[item.of, item] as const] : [])),
  );
  const seen = new Set<string>();
  const shown: Shown[] = all.reverse().flatMap((item) => {
    if (item.kind === "undo") return [];
    if (item.kind === "look" && seen.has(item.id)) return [];
    if (item.kind === "look") seen.add(item.id);
    const undo = undos.get(item.id);
    return [{ ...item, undone: undo ? { at: undo.at, words: undo.words ?? null } : null }];
  });
  return shown;
}
