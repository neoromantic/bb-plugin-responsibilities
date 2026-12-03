#!/usr/bin/env bun
import { commands, runCommand } from "./lib/commands";

const [name = "help", ...argv] = process.argv.slice(2);
const usage = async (command: string) => {
  const found = (await commands()).find((candidate) => candidate.name === command);
  if (!found) throw new Error(`unknown command: ${command} (see mgr help)`);
  return `mgr ${found.name} ${found.summary}`;
};
try {
  if (["help", "-h", "--help"].includes(name) && argv[0]) console.log(await usage(argv[0]));
  else if (["help", "-h", "--help"].includes(name)) {
    const all = await commands();
    const width = Math.max(...all.map((command) => command.name.length));
    console.log(
      "mgr — the tree of responsibilities and values (Responsibilities plugin): who a thread is, where its note lives, how to reach another one, how to start and close child threads. KEY defaults to the caller's node (BB_THREAD_ID).\n",
    );
    for (const command of all) console.log(`  ${command.name.padEnd(width)}  ${command.summary}`);
  } else if (argv.includes("--help") || argv.includes("-h")) console.log(await usage(name));
  else await runCommand(name, argv);
} catch (error) {
  const bad = ((error as { code?: string }).code ?? "").startsWith("ERR_PARSE_ARGS");
  const dashed = bad && argv.some((arg) => /^[-—]\s/.test(arg));
  console.error(
    `mgr: ${dashed ? "текст начинается с дефиса — передай его через stdin: mgr " + name + " … <<'EOF'" : (error as Error).message}${bad ? `\nusage: ${await usage(name)}` : ""}`,
  );
  process.exit(1);
}
