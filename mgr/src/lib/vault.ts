import { closeSync, existsSync, openSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { at, readJson, VAULT, writeJson } from "./home";

const BLOCK = { responsibility: "Ответственность", value: "Ценность", limit: "Ограничение" };
export const blockOf = (kind: unknown) =>
  kind === "value" || kind === "goal"
    ? BLOCK.value
    : kind === "limit"
      ? BLOCK.limit
      : BLOCK.responsibility;

export function markdownFiles() {
  if (!existsSync(VAULT)) throw new Error(`notes folder not found: ${VAULT}`);
  return [...new Bun.Glob("**/*.md").scanSync({ cwd: VAULT, dot: false })].sort();
}

const HEAD = 16_384;
function head(path: string) {
  const buffer = Buffer.alloc(HEAD);
  const fd = openSync(path, "r");
  try {
    return buffer.toString("utf8", 0, readSync(fd, buffer, 0, HEAD, 0));
  } finally {
    closeSync(fd);
  }
}

const PLAIN_NOTES = at("state/plain-notes.json");
let plain: Record<string, string> = {};

export function nodeNotes() {
  const known = readJson<Record<string, string>>(PLAIN_NOTES, {});
  plain = {};
  return markdownFiles().filter((path) => {
    if (path.split("/").includes("templates") || path.includes(".sync-conflict-")) return false;
    const file = join(VAULT, path);
    const { ctimeMs, size } = statSync(file);
    const version = `${ctimeMs} ${size}`;
    if (known[path] !== version && /^node: /m.test(head(file))) return true;
    plain[path] = version;
    return false;
  });
}

export function savePlainNotes() {
  if (!Bun.deepEquals(plain, readJson(PLAIN_NOTES, {}))) writeJson(PLAIN_NOTES, plain);
}

type Note = {
  lines: string[];
  front: Record<string, unknown>;
  close: number;
  block: number;
  now: number;
  decisions: number;
  end: number;
};
export function parseNote(text: string) {
  const lines = text.split("\n");
  const close = lines[0] === "---" ? lines.indexOf("---", 1) : -1;
  const front = (
    close > 0 ? (Bun.YAML.parse(lines.slice(1, close).join("\n")) ?? {}) : {}
  ) as Record<string, unknown>;
  const after = (pattern: RegExp, from: number) =>
    lines.findIndex((line, index) => index > from && pattern.test(line));
  const block = after(/^## (Ответственность|Ценность|Ограничение)\s*$/, close);
  const now = block < 0 ? -1 : after(/^## Сейчас\s*$/, block);
  const decisions = now < 0 ? -1 : after(/^## Решения\s*$/, now);
  const end = decisions < 0 ? -1 : after(/^(#{1,6} |<!--)/, decisions);
  const note: Note = {
    lines,
    front,
    close,
    block,
    now,
    decisions,
    end: decisions >= 0 && end < 0 ? lines.length : end,
  };
  return note;
}

const PLAIN = /^[\p{L}\p{N}_./:-]+( [\p{L}\p{N}_./:-]+)*$/u;
const yaml: (value: unknown) => string = (value) =>
  typeof value === "string"
    ? PLAIN.test(value) && !/:( |$)/.test(value) && Bun.YAML.parse(value) === value
      ? value
      : JSON.stringify(value)
    : Array.isArray(value)
      ? `[${value.map(yaml).join(", ")}]`
      : value !== null && typeof value === "object"
        ? `{${Object.entries(value)
            .map(([key, item]) => `${key}: ${yaml(item)}`)
            .join(", ")}}`
        : String(value);

export function setFront(text: string, changes: Record<string, unknown>) {
  const lines = text.split("\n");
  let close = lines[0] === "---" ? lines.indexOf("---", 1) : -1;
  if (close < 0) {
    lines.unshift("---", "---");
    close = 1;
  }
  for (const [key, value] of Object.entries(changes)) {
    const at = lines.findIndex(
      (line, index) => index > 0 && index < close && line.startsWith(`${key}:`),
    );
    let span = 0;
    if (at > 0) for (span = 1; at + span < close && /^(\s|- )/.test(lines[at + span]); span++);
    const put = value == null ? [] : [`${key}: ${yaml(value)}`];
    lines.splice(at > 0 ? at : close, span, ...put);
    close += put.length - span;
  }
  return lines.join("\n");
}

export const blockText = (kind: string, sections: [string, string][], now: string) =>
  [
    `## ${blockOf(kind)}`,
    ...sections.map(([heading, text]) => `### ${heading}\n${text}\n`),
    "## Сейчас",
    ...(now ? [now, ""] : [""]),
    "## Решения",
    "",
  ].join("\n");

export function setSectionIn(text: string, heading: string, body: string, order: string[]) {
  const note = parseNote(text);
  const at = (name: string) =>
    note.lines.findIndex(
      (line, index) => index > note.block && index < note.now && line === `### ${name}`,
    );
  const start = at(heading);
  const content = body ? [`### ${heading}`, ...body.split("\n"), ""] : [];
  if (start >= 0) {
    const next = note.lines.findIndex(
      (line, index) => index > start && index < note.now && line.startsWith("### "),
    );
    note.lines.splice(start, (next < 0 ? note.now : next) - start, ...content);
  } else {
    const later = order
      .slice(order.indexOf(heading) + 1)
      .map(at)
      .filter((index) => index >= 0);
    note.lines.splice(later.length ? Math.min(...later) : note.now, 0, ...content);
  }
  return note.lines.join("\n");
}

export function addDecisionIn(text: string, line: string) {
  const note = parseNote(text);
  note.lines.splice(note.decisions + 1, 0, line);
  return note.lines.join("\n");
}
