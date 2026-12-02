import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { homedir } from "node:os";
import { isAbsolute } from "node:path";
import { CHANGES, NOTES, type Folder } from "./contract";
import { expand, inside, kind } from "./runtime";

type Db = ReturnType<BbPluginApi["storage"]["database"]>;

export const FILES_TABLE =
  "CREATE TABLE files (source TEXT PRIMARY KEY, name TEXT NOT NULL, root TEXT, enabled INTEGER NOT NULL, types TEXT NOT NULL, changes TEXT NOT NULL, jev_context TEXT NOT NULL, removed_at INTEGER)";

type Row = {
  source: string;
  name: string;
  root: string | null;
  enabled: number;
  types: string;
  changes: string;
  jev_context: string;
  removed_at: number | null;
};

const read = (row: Row, notes: string) => {
  const folder: Folder = {
    source: row.source,
    name: row.name,
    root: row.source === NOTES ? notes : row.root!,
    enabled: Boolean(row.enabled),
    types: JSON.parse(row.types),
    changes: JSON.parse(row.changes),
    jevContext: row.jev_context as Folder["jevContext"],
  };
  return folder;
};

const notesDefault = (notes: string) =>
  ({
    source: NOTES,
    name: "Notes",
    root: notes,
    enabled: false,
    types: ["md"],
    changes: [...CHANGES],
    jevContext: "excerpt",
  }) satisfies Folder;

/** The folders in the order shown: Notes first while a notes folder is set, then the others by name. Removed ones are left out. */
export function folders(db: Db, notesFolder: string) {
  const rows = db
    .prepare("SELECT * FROM files WHERE removed_at IS NULL ORDER BY name")
    .all() as Row[];
  const notes = expand(notesFolder);
  const saved = rows.find((row) => row.source === NOTES);
  return [
    ...(notesFolder ? [saved ? read(saved, notes) : notesDefault(notes)] : []),
    ...rows.filter((row) => row.source !== NOTES).map((row) => read(row, notes)),
  ];
}

/** What a field refuses, shown under it. */
export type Refusal = { field: "name" | "root" | "types" | "changes"; message: string };

/** A folder is refused when it is not a real, specific folder, or when it shares files with the data folder or another watched folder. */
export function refuseRoot(root: string, others: readonly Folder[], dataFolder: string | null) {
  const fail = (message: string) => ({ field: "root", message }) satisfies Refusal;
  if (!isAbsolute(expand(root))) return fail("Enter an absolute path");
  const path = expand(root);
  if (kind(path) !== "folder") return fail("Folder not found");
  if (path === homedir()) return fail("Pick a specific folder, not your home folder");
  if (dataFolder && inside(path, dataFolder)) return fail("Inside the Nodes data folder");
  if (dataFolder && inside(dataFolder, path)) return fail("Contains the Nodes data folder");
  const overlap = others.find((other) => inside(path, other.root) || inside(other.root, path));
  return overlap ? fail(`Overlaps with «${overlap.name}»`) : null;
}

const NAME = /^[a-z][a-z0-9-]{0,31}$/;

export function refuseName(name: string, db: Db, archived: readonly string[]) {
  const fail = (message: string) => ({ field: "name", message }) satisfies Refusal;
  if (!NAME.test(name)) return fail("Use lowercase letters, digits and -");
  if (name === NOTES) return fail("Reserved for Notes");
  const row = db.prepare("SELECT removed_at FROM files WHERE source = ?").get(`files:${name}`) as
    | { removed_at: number | null }
    | undefined;
  if (row?.removed_at != null || archived.includes(`files:${name}`))
    return fail("This name belonged to a removed source");
  return row ? fail("Name already used") : null;
}

/** "pdf .DOCX" → ["pdf", "docx"]; null when a word is not an extension. */
export function parseTypes(text: string) {
  const words = text
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((word) => word.replace(/^\./, ""));
  return words.every((word) => /^[a-z0-9]{1,16}$/.test(word)) ? [...new Set(words)] : null;
}

export function addFolder(db: Db, name: string, root: string) {
  db.prepare(
    "INSERT INTO files (source, name, root, enabled, types, changes, jev_context) VALUES (?, ?, ?, 1, '[]', ?, 'path')",
  ).run(`files:${name}`, name, expand(root), JSON.stringify(CHANGES));
}

export function saveFolder(db: Db, folder: Folder) {
  db.prepare(
    "INSERT INTO files (source, name, root, enabled, types, changes, jev_context) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET root = excluded.root, enabled = excluded.enabled, types = excluded.types, changes = excluded.changes, jev_context = excluded.jev_context",
  ).run(
    folder.source,
    folder.name,
    folder.source === NOTES ? null : folder.root,
    Number(folder.enabled),
    JSON.stringify(folder.types),
    JSON.stringify(folder.changes),
    folder.jevContext,
  );
}

export function removeFolder(db: Db, source: string) {
  db.prepare("UPDATE files SET removed_at = ?, enabled = 0 WHERE source = ? AND source != ?").run(
    Date.now(),
    source,
    NOTES,
  );
}

/** The recorder's config: every folder as it is now. */
export function filesConfig(db: Db, notesFolder: string) {
  return `${JSON.stringify(
    {
      instances: folders(db, notesFolder).map(
        ({ name, source, root, enabled, types, changes, jevContext }) => ({
          name,
          source,
          root,
          enabled,
          types,
          changes,
          jevContext,
        }),
      ),
    },
    null,
    2,
  )}\n`;
}
