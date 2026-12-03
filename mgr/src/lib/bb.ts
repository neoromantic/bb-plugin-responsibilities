export async function bb(args: string[], options: { stdin?: string; timeout?: number } = {}) {
  const proc = Bun.spawn([process.env.BB_CLI || "bb", ...args, "--json"], {
    stdin: options.stdin === undefined ? "ignore" : new Blob([options.stdin]),
    stdout: "pipe",
    stderr: "pipe",
    timeout: options.timeout ?? 20_000,
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0)
    throw new Error(
      `bb ${args.slice(0, 2).join(" ")}: ${proc.signalCode ? "timed out" : err.trim() || out.trim() || `exit ${code}`}`,
    );
  const parsed: any = JSON.parse(out);
  return parsed;
}
