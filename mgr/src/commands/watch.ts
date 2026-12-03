import { join } from "node:path";

export const name = "watch";
export const summary =
  "add|update|history|remove|list|read|ack|status|source|tick|redeem — thread subscriptions to source events (signals runtime); mgr watch help";
export async function run(argv: string[]) {
  const proc = Bun.spawn(
    ["python3", "-B", join(import.meta.dir, "../../../signals/watch.py"), ...argv],
    { stdin: "inherit", stdout: "inherit", stderr: "inherit" },
  );
  const code = await proc.exited;
  if (code !== 0) process.exitCode = code;
}
