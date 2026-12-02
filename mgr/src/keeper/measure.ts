import { spawn } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { type Card, expand, links } from "../lib/cards";
import { clip, VAULT } from "../lib/home";
import { type Measured, parseGood } from "./state";

const TIMEOUT = 30_000;
const COMPARE: Record<string, (value: number, goal: number) => boolean> = {
  ">=": (value, goal) => value >= goal,
  "<=": (value, goal) => value <= goal,
  ">": (value, goal) => value > goal,
  "<": (value, goal) => value < goal,
  "=": (value, goal) => value === goal,
};

const mtime = (path: string) => statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0;
const changed = (path: string) =>
  statSync(path, { throwIfNoEntry: false })?.isDirectory()
    ? Math.max(mtime(path), ...readdirSync(path).map((name) => mtime(join(path, name))))
    : mtime(path);

export const isDue = (card: Card, measured?: Measured) =>
  !measured ||
  (card.measure!.inputs ?? []).some((input) => changed(expand(input)) > Date.parse(measured.at));

function shell(cmd: string) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn("sh", ["-c", cmd], {
      cwd: VAULT,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "",
      err = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (err += chunk));
    const timer = setTimeout(() => process.kill(-child.pid!, "SIGKILL"), TIMEOUT);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (signal) reject(new Error(`команда не уложилась в ${TIMEOUT / 1000} секунд`));
      else if (code)
        reject(new Error(clip(err.trim() || `команда завершилась с кодом ${code}`, 200)));
      else resolve(out.trim());
    });
  });
}

export async function measure(card: Card, before?: Measured) {
  const { op, target } = parseGood(card.measure!.good);
  const at = new Date().toISOString();
  const out = await shell(card.measure!.cmd);
  if (!out || !Number.isFinite(Number(out)))
    throw new Error(`команда должна напечатать одно число, а напечатала «${clip(out, 80)}»`);
  const measured: Measured = {
    value: Number(out),
    at,
    ok: COMPARE[op](Number(out), target),
    ...(before ? { previous: before.value } : {}),
  };
  return measured;
}

export function movedAway(card: Card, before: Measured, now: Measured) {
  const { target } = parseGood(card.measure!.good);
  const distance = (measured: Measured) => (measured.ok ? 0 : Math.abs(target - measured.value));
  return distance(now) > distance(before);
}

export function claimants(card: Card, cards: Card[]) {
  const chain = [card.key];
  for (const key of chain)
    for (const next of cards.find((candidate) => candidate.key === key)?.inside ?? [])
      if (!chain.includes(next)) chain.push(next);
  const affecting = cards.filter(
    (other) =>
      other.kind === "responsibility" &&
      other.level !== "спит" &&
      links(other, cards).some((link) => chain.includes(link.to)),
  );
  return affecting.length
    ? affecting
    : cards.filter((other) => other.kind === "responsibility" && !other.parent);
}
