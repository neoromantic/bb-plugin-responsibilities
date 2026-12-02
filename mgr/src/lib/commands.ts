import { existsSync } from "node:fs";
import { join } from "node:path";

export type Command = { name: string; summary: string; run(argv: string[]): Promise<void> | void };

const directories = () =>
  [
    ...(process.env.MGR_HOME ? [join(process.env.MGR_HOME, "commands")] : []),
    join(import.meta.dir, "../commands"),
  ].filter((path) => existsSync(path));
const load = (path: string) => import(path) as Promise<Command>;

export function commands() {
  const files = new Map<string, string>();
  for (const directory of directories())
    for (const file of new Bun.Glob("*.ts").scanSync(directory))
      if (!files.has(file)) files.set(file, join(directory, file));
  return Promise.all([...files.keys()].sort().map((file) => load(files.get(file)!)));
}

export async function runCommand(name: string, argv: string[]) {
  const path = /^[a-z][a-z0-9-]*$/.test(name)
    ? directories()
        .map((directory) => join(directory, `${name}.ts`))
        .find((file) => existsSync(file))
    : undefined;
  if (!path) throw new Error(`unknown command: ${name} (see mgr help)`);
  await (await load(path)).run(argv);
}
