import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { mkdirSync, mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
  addFolder,
  FILES_TABLE,
  filesConfig,
  folders,
  parseTypes,
  refuseName,
  refuseRoot,
  removeFolder,
  saveFolder,
} from "./files";

type Db = ReturnType<BbPluginApi["storage"]["database"]>;

function setup() {
  const db = new Database(":memory:");
  db.run(FILES_TABLE);
  const root = mkdtempSync(join(tmpdir(), "resp-files-"));
  for (const dir of ["notes", "reports", "reports/2026", "data", "other"])
    mkdirSync(join(root, dir), { recursive: true });
  return { db: db as unknown as Db, root };
}

test("Notes is a built-in folder that follows the notes folder, off until switched on, and cannot be removed", () => {
  const { db, root } = setup();
  expect(folders(db, "")).toEqual([]);
  const [notes] = folders(db, join(root, "notes"));
  expect(notes).toEqual({
    source: "vault",
    name: "Notes",
    root: join(root, "notes"),
    enabled: false,
    types: ["md"],
    changes: ["created", "modified", "deleted", "moved"],
    jevContext: "excerpt",
  });
  saveFolder(db, { ...notes!, enabled: true, root: "/ignored" });
  removeFolder(db, "vault");
  expect(folders(db, join(root, "other"))).toEqual([
    { ...notes!, enabled: true, root: join(root, "other") },
  ]);
});

test("a new folder is on, watches every type, sends paths only, and a removed name never comes back", () => {
  const { db, root } = setup();
  expect(refuseName("Reports", db, [])).toMatchObject({ field: "name" });
  expect(refuseName("vault", db, [])).toEqual({ field: "name", message: "Reserved for Notes" });
  expect(refuseName("ledger", db, ["files:ledger"])).toEqual({
    field: "name",
    message: "This name belonged to a removed source",
  });
  addFolder(db, "reports", join(root, "reports"));
  expect(refuseName("reports", db, [])?.message).toBe("Name already used");
  expect(folders(db, "")).toEqual([
    {
      source: "files:reports",
      name: "reports",
      root: join(root, "reports"),
      enabled: true,
      types: [],
      changes: ["created", "modified", "deleted", "moved"],
      jevContext: "path",
    },
  ]);
  removeFolder(db, "files:reports");
  expect(folders(db, "")).toEqual([]);
  expect(refuseName("reports", db, [])?.message).toBe("This name belonged to a removed source");
  expect(JSON.parse(filesConfig(db, join(root, "notes")))).toEqual({
    instances: [
      {
        name: "Notes",
        source: "vault",
        root: join(root, "notes"),
        enabled: false,
        types: ["md"],
        changes: ["created", "modified", "deleted", "moved"],
        jevContext: "excerpt",
      },
    ],
  });
});

test("a folder is refused when it is not specific, shares files with another folder or with the data folder", () => {
  const { db, root } = setup();
  const notes = folders(db, join(root, "notes"));
  const data = join(root, "data");
  const message = (folder: string) => refuseRoot(folder, notes, data)?.message ?? null;
  expect(message("reports")).toBe("Enter an absolute path");
  expect(message(join(root, "missing"))).toBe("Folder not found");
  expect(message(homedir())).toBe("Pick a specific folder, not your home folder");
  expect(message(join(root, "notes"))).toBe("Overlaps with «Notes»");
  expect(refuseRoot(root, notes, null)?.message).toBe("Overlaps with «Notes»");
  expect(refuseRoot(root, [], data)?.message).toBe("Contains the Nodes data folder");
  mkdirSync(join(data, "inbox"));
  expect(message(join(data, "inbox"))).toBe("Inside the Nodes data folder");
  expect(message(join(root, "reports"))).toBeNull();
  addFolder(db, "reports", join(root, "reports"));
  expect(refuseRoot(join(root, "reports", "2026"), folders(db, ""), data)?.message).toBe(
    "Overlaps with «reports»",
  );
});

test("file types are extensions without dots, in lower case, each once", () => {
  expect(parseTypes(" pdf .DOCX, pdf ")).toEqual(["pdf", "docx"]);
  expect(parseTypes("")).toEqual([]);
  expect(parseTypes("*.pdf")).toBeNull();
});
