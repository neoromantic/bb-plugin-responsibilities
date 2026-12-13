import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  launcher,
  plan,
  pluginRoot,
  runtimeEnv,
  writeAtomic,
  type Switches,
  type Tools,
} from "./runtime";

const all: Tools = {
  bun: "/t/bin/bun",
  python3: "/t/py/python3",
  git: "/usr/bin/git",
  clang: "/usr/bin/clang",
};
const none: Tools = { bun: null, python3: null, git: null, clang: null };

function folders() {
  const root = mkdtempSync(join(tmpdir(), "resp-runtime-"));
  mkdirSync(join(root, "notes"));
  return { root, data: join(root, "data"), notes: join(root, "notes") };
}

const off: Switches = {
  nodes: false,
  dataFolder: "",
  notesFolder: "",
  ownerId: "owner",
  ownerName: "",
  collector: false,
  looks: false,
  jevCli: "",
  decisionSource: "",
  managersFile: "",
};

test("with every new switch off nothing runs and nothing asks for configuration", () => {
  expect(plan(off, none)).toEqual({ nodes: { on: false }, collector: { on: false }, setup: null });
  expect(plan({ ...off, collector: true }, all).collector).toMatchObject({
    on: true,
    ready: false,
    reason: "Waiting for Nodes",
  });
  expect(plan({ ...off, collector: true }, all).setup).toBeNull();
});

test("Nodes names the one thing missing, in order, and only a switched-on feature raises needs-configuration", () => {
  const { root, data, notes } = folders();
  const on = { ...off, nodes: true };
  const reason = (switches: Switches, tools = all) => {
    const result = plan(switches, tools);
    return result.nodes.on && !result.nodes.ready ? [result.nodes.reason, result.setup] : null;
  };
  expect(reason(on)).toEqual(["Set «Nodes data folder»", "Nodes: set the data folder"]);
  expect(reason({ ...on, dataFolder: join(root, "no", "data") })).toEqual([
    "Data folder can't be created",
    "Nodes: data folder can't be created",
  ]);
  expect(reason({ ...on, dataFolder: data })).toEqual([
    "Set «Nodes notes folder»",
    "Nodes: set the notes folder",
  ]);
  expect(reason({ ...on, dataFolder: data, notesFolder: join(root, "gone") })?.[0]).toBe(
    "Notes folder not found",
  );
  expect(reason({ ...on, dataFolder: join(notes, "state"), notesFolder: notes })?.[0]).toBe(
    "Data folder must be outside the notes folder",
  );
  expect(reason({ ...on, dataFolder: data, notesFolder: notes }, none)?.[0]).toBe("Bun not found");
  expect(reason({ ...on, dataFolder: data, notesFolder: notes }, { ...all, git: null })?.[0]).toBe(
    "git not found",
  );
  expect(plan({ ...on, dataFolder: data, notesFolder: notes }, all).nodes).toEqual({
    on: true,
    ready: true,
    home: data,
    notes,
  });
  const collector = plan(
    { ...on, dataFolder: data, notesFolder: notes, collector: true },
    { ...all, python3: null },
  );
  expect(collector.collector).toMatchObject({ ready: false, reason: "python3 not found" });
  expect(collector.setup).toBe("Signals collector: python3 not found");
});

test("a launcher exports the node environment, puts the tools first on PATH and quotes every value", () => {
  const env = runtimeEnv(
    { home: "/d/it's", notes: "/n" },
    { ownerId: "owner", ownerName: "Ann" },
    "/bb",
  );
  expect(env).toEqual({
    MGR_HOME: "/d/it's",
    VAULT_DIR: "/n",
    NODES_OWNER: "owner",
    NODES_OWNER_NAME: "Ann",
    BB_CLI: "/bb",
  });
  const script = launcher("/plugin/mgr/bin/mgr", env, all);
  expect(script).toBe(
    [
      "#!/bin/sh",
      "export MGR_HOME='/d/it'\\''s'",
      "export VAULT_DIR='/n'",
      "export NODES_OWNER='owner'",
      "export NODES_OWNER_NAME='Ann'",
      "export BB_CLI='/bb'",
      `export PATH='/t/bin:/usr/bin:/t/py':"$PATH"`,
      `exec '/plugin/mgr/bin/mgr' "$@"`,
      "",
    ].join("\n"),
  );
  const { root } = folders();
  const file = join(root, "bin", "mgr");
  expect(writeAtomic(file, script, 0o755)).toBe(true);
  expect(writeAtomic(file, script, 0o755)).toBe(false);
  expect(statSync(file).mode & 0o777).toBe(0o755);
  expect(readFileSync(file, "utf8")).toBe(script);
});

test("the plugin root is the folder of this package's package.json", () => {
  expect(JSON.parse(readFileSync(join(pluginRoot(), "package.json"), "utf8")).name).toBe(
    "bb-plugin-responsibilities",
  );
});
