import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

const folder = (name: "MGR_HOME" | "VAULT_DIR") => {
  const value = process.env[name];
  if (!value)
    throw new Error(
      `${name} is not set: run mgr through the launcher the Responsibilities plugin writes`,
    );
  return value;
};

const HOME = folder("MGR_HOME");
export const VAULT = folder("VAULT_DIR");
export const at = (...parts: string[]) => join(HOME, ...parts);
export const OWNER = process.env.NODES_OWNER || "owner";
export const OWNER_NAME = process.env.NODES_OWNER_NAME || "владелец";
export const REGISTRY = at("registry.json");

const BUNDLED = join(import.meta.dir, "../..");
export const MGR = at("bin/mgr");
export const VAULT_NOTE = join(BUNDLED, "bin/vault-note");
export const CHILD_RULES = join(BUNDLED, "rules/children.md");
export const RULES = existsSync(at("MANAGERS.md"))
  ? at("MANAGERS.md")
  : join(BUNDLED, "rules/MANAGERS.md");
export const roleFile = (role: string) =>
  [at("roles", `${role}.md`), join(BUNDLED, "roles", `${role}.md`)].find((path) =>
    existsSync(path),
  );
export const roleNames = () =>
  [
    ...new Set(
      [at("roles"), join(BUNDLED, "roles")]
        .filter((path) => existsSync(path))
        .flatMap((path) => readdirSync(path)),
    ),
  ]
    .filter((file) => file.endsWith(".md"))
    .map((file) => file.slice(0, -3))
    .sort();

function splitFront(text: string) {
  const match = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  const found: { front: Record<string, any>; body: string } = match
    ? { front: Bun.YAML.parse(match[1]) ?? {}, body: match[2] }
    : { front: {}, body: text };
  return found;
}
export const readFront = (path: string) => splitFront(readFileSync(path, "utf8"));

export function write(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}
export const readJson = <T>(path: string, empty: T) =>
  existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : empty;
export const writeJson = (path: string, value: unknown) =>
  write(path, JSON.stringify(value, null, 2) + "\n");

export const stamp = (date: Date | string = new Date()) =>
  new Date(date).toLocaleString("sv-SE").slice(0, 16);
export const today = () => stamp().slice(0, 10);
export const clip = (text: string, max: number) =>
  text.length > max ? text.slice(0, max - 1) + "…" : text;
export const id = (prefix: string) =>
  `${prefix}_${Math.random().toString(36).slice(2, 8).padEnd(6, "0")}`;
