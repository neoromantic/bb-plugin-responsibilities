import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

export const TOOLS = ["bun", "git", "python3", "clang"] as const;
export type Tool = (typeof TOOLS)[number];
/** Absolute paths found through the login-shell PATH; null when missing. */
export type Tools = Record<Tool, string | null>;

/** The switches and paths of the settings that decide what runs. */
export type Switches = {
  nodes: boolean;
  dataFolder: string;
  notesFolder: string;
  ownerId: string;
  ownerName: string;
  collector: boolean;
  looks: boolean;
  decisionSource: string;
  jevCli: string;
  managersFile: string;
};

/** What runs, derived from the switches and the machine. A switched-on feature that cannot start carries the one reason shown for it. */
export type Plan = {
  nodes:
    | { on: false }
    | { on: true; ready: false; reason: string; setup: string }
    | { on: true; ready: true; home: string; notes: string };
  collector:
    | { on: false }
    | { on: true; ready: false; reason: string; setup: string | null }
    | { on: true; ready: true };
  setup: string | null;
};

/** `~/x` means the home folder of the machine that runs the BB server. */
export const expand = (path: string) =>
  path === "~" ? homedir() : path.startsWith("~/") ? join(homedir(), path.slice(2)) : path;

export const kind = (path: string) => {
  try {
    return statSync(path).isDirectory() ? "folder" : "file";
  } catch {
    return null;
  }
};

export const inside = (child: string, parent: string) => {
  const path = relative(parent, child);
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
};

export function plan(switches: Switches, tools: Tools) {
  const nodes: Plan["nodes"] = (() => {
    if (!switches.nodes) return { on: false } as const;
    const fail = (reason: string, setup: string) => ({
      on: true as const,
      ready: false as const,
      reason,
      setup,
    });
    if (!switches.dataFolder) return fail("Set «Nodes data folder»", "Nodes: set the data folder");
    const home = expand(switches.dataFolder);
    if (kind(home) !== "folder" && kind(dirname(home)) !== "folder")
      return fail("Data folder can't be created", "Nodes: data folder can't be created");
    if (!switches.notesFolder)
      return fail("Set «Nodes notes folder»", "Nodes: set the notes folder");
    const notes = expand(switches.notesFolder);
    if (kind(notes) !== "folder")
      return fail("Notes folder not found", "Nodes: notes folder not found");
    if (inside(home, notes))
      return fail(
        "Data folder must be outside the notes folder",
        "Nodes: data folder must be outside the notes folder",
      );
    if (!tools.bun) return fail("Bun not found", "Nodes: Bun not found");
    if (!tools.git) return fail("git not found", "Nodes: git not found");
    return { on: true, ready: true, home, notes } as const;
  })();
  const collector: Plan["collector"] = (() => {
    if (!switches.collector) return { on: false } as const;
    if (!nodes.on || !nodes.ready)
      return { on: true, ready: false, reason: "Waiting for Nodes", setup: null };
    if (!tools.python3)
      return {
        on: true,
        ready: false,
        reason: "python3 not found",
        setup: "Signals collector: python3 not found",
      };
    return { on: true, ready: true };
  })();
  return {
    nodes,
    collector,
    setup:
      (nodes.on && !nodes.ready ? nodes.setup : null) ??
      (collector.on && !collector.ready ? collector.setup : null),
  };
}

/** The plugin's own folder: the nearest package.json above this module that names this package, in the source tree and in the built `dist/`. */
export function pluginRoot(from = fileURLToPath(new URL(".", import.meta.url))) {
  for (let dir = from; ; dir = dirname(dir)) {
    const file = join(dir, "package.json");
    if (
      existsSync(file) &&
      JSON.parse(readFileSync(file, "utf8")).name === "bb-plugin-responsibilities"
    )
      return dir;
    if (dirname(dir) === dir)
      throw new Error(`No bb-plugin-responsibilities package above ${from}`);
  }
}

/** The environment of every bundled runtime call: the node folders, the owner and the BB CLI. */
export function runtimeEnv(
  ready: { home: string; notes: string },
  switches: Pick<Switches, "ownerId" | "ownerName">,
  bbCli: string | null,
) {
  return {
    MGR_HOME: ready.home,
    VAULT_DIR: ready.notes,
    NODES_OWNER: switches.ownerId,
    NODES_OWNER_NAME: switches.ownerName,
    ...(bbCli ? { BB_CLI: bbCli } : {}),
  };
}

const quote = (value: string) => `'${value.replaceAll("'", `'\\''`)}'`;

/** A `#!/bin/sh` launcher for one bundled command, with the node environment and the tools' folders first on PATH. */
export function launcher(target: string, env: Record<string, string>, tools: Tools) {
  const path = [
    ...new Set(
      [tools.bun, tools.git, tools.python3].flatMap((tool) => (tool ? [dirname(tool)] : [])),
    ),
  ];
  return [
    "#!/bin/sh",
    ...Object.entries(env).map(([name, value]) => `export ${name}=${quote(value)}`),
    ...(path.length ? [`export PATH=${quote(path.join(":"))}:"$PATH"`] : []),
    `exec ${quote(target)} "$@"`,
    "",
  ].join("\n");
}

/** Replaces a file in one step, so a reader never sees half of it; unchanged content is not written. */
export function writeAtomic(file: string, content: string, mode = 0o644) {
  if (
    existsSync(file) &&
    readFileSync(file, "utf8") === content &&
    (statSync(file).mode & 0o777) === mode
  )
    return false;
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, content, { mode });
  renameSync(temp, file);
  return true;
}
