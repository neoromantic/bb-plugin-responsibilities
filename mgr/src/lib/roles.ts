import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { at, BUNDLED, id, readJson, splitFront, write, writeJson } from "./home";

export type ModelSpec = { provider: string; model: string; effort?: string };
export type RoleKind = "executor" | "system";
export type RoleOrigin = "starter" | "modified" | "custom" | "disabled";
export type EvolutionCadence = "off" | "daily" | "weekly";
export type EvolutionMode = "propose" | "apply";
export type ReviewOutcome = "proposed" | "applied" | "nothing" | "failed";

export const ROLE_FIELD_KEYS = [
  "description",
  "model",
  "fallback",
  "other",
  "worktree",
  "readonly",
  "canDelegate",
  "text",
] as const;
export type RoleFieldKey = (typeof ROLE_FIELD_KEYS)[number];

export type RoleFields = {
  description: string;
  model: string | null;
  fallback: string | null;
  other: string | null;
  worktree: boolean;
  readonly: boolean;
  canDelegate: boolean;
  text: string;
};

export type RoleRecord = RoleFields & {
  slug: string;
  title: string;
  kind: RoleKind;
  origin: RoleOrigin;
  hasStarter: boolean;
  revision: number;
  starter: RoleFields | null;
};

export type DispatchLogEntry = {
  at: string;
  threadId: string;
  by: string;
  key: string | null;
  role: string | null;
  model: string | null;
  modelOverride: boolean;
  worktree: boolean;
  mode: "fork" | "brief";
  title: string;
};

export type EvolutionActiveRun = {
  runId: string;
  threadId: string;
  startedAt: number;
  trigger: "manual" | "scheduled";
  status: "running";
  focus: string | null;
};

export type EvolutionLastRun = {
  runId: string;
  threadId: string | null;
  at: number;
  outcome: ReviewOutcome;
  count: number;
  summary: string;
};

export type EvolutionState = {
  active: EvolutionActiveRun | null;
  lastRun: EvolutionLastRun | null;
};

export type StoredProposal = {
  id: string;
  at: number;
  runId: string | null;
  threadId: string | null;
  action: "create" | "update" | "delete" | "disable";
  role: string;
  reason: string;
  evidence: string[];
  status: "pending" | "applied" | "dismissed";
  after: RoleFields | null;
};

export type StoredHistoryEntry = {
  id: string;
  at: number;
  slug: string;
  source: "manual" | "review" | "rollback";
  action: "create" | "update" | "reset" | "disable" | "restore" | "delete";
  fields: RoleFieldKey[];
  reason: string | null;
  threadId: string | null;
  of: { id: string; at: number } | null;
  undone: boolean;
  auto?: boolean;
  beforeRaw: string | null;
  beforeDisabled: boolean;
  afterRaw: string | null;
  afterDisabled: boolean;
  beforeFields: RoleFields | null;
  afterFields: RoleFields | null;
};

export type RoleRefusalCode =
  | "empty"
  | "format"
  | "long"
  | "taken"
  | "system"
  | "disabled-starter"
  | "same-provider"
  | "conflict"
  | "gone"
  | "blocked"
  | "undone";

export type RoleResult =
  | { ok: true; change: string | null; revision: number | null }
  | { ok: false; code: RoleRefusalCode; field: "slug" | RoleFieldKey | null };

type RolesConfig = {
  disabledStarters: string[];
  evolution: { cadence: EvolutionCadence; mode: EvolutionMode };
  revisions: Record<string, number>;
};

export const ROLE_SLUG = /^[a-z][a-z0-9-]{0,31}$/;
export const ROLE_MODEL = /^[^/\s]+\/[^/\s]+(\/[^/\s]+)?$/;
const THREAD_ID = /^thr_[\w-]+$/;
const TIER_PROVIDERS = new Set(["codex", "claude-code"]);
const BUNDLED_ROLES = join(BUNDLED, "roles");
const LOCAL_ROLES = () => at("roles");
const ROLES_CONFIG = () => at("state/roles-config.json");
const ROLES_EVOLUTION = () => at("state/roles-evolution.json");
const ROLE_PROPOSALS = () => at("state/role-proposals.json");
const ROLE_HISTORY = () => at("state/role-history.jsonl");
const DISPATCH_LOG = () => at("state/dispatch-log.jsonl");
const DAY_MS = 24 * 3600_000;
const STALE_RUN_MS = 2 * 3600_000;
const DESCRIPTION_MAX = 160;

/** Parses `provider/model` or `provider/model/effort` into parts. */
export function parseModelSpec(raw: unknown) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!ROLE_MODEL.test(trimmed)) return null;
  const [provider, model, effort] = trimmed.split("/");
  if (!provider || !model) return null;
  return effort
    ? ({ provider, model, effort } satisfies ModelSpec)
    : ({ provider, model } satisfies ModelSpec);
}

/** Formats a parsed model spec back to `provider/model[/effort]`. */
export const formatModelSpec = (spec: ModelSpec) =>
  spec.effort ? `${spec.provider}/${spec.model}/${spec.effort}` : `${spec.provider}/${spec.model}`;

/** Builds BB CLI flags for a model spec, omitting effort and unsupported service tiers when absent. */
export function modelFlags(spec: ModelSpec | null | undefined, providerFlag = "--provider") {
  if (!spec) return [];
  return [
    ...(providerFlag ? [providerFlag, spec.provider] : []),
    "--model",
    spec.model,
    ...(spec.effort ? ["--reasoning-level", spec.effort] : []),
    ...(TIER_PROVIDERS.has(spec.provider) ? ["--service-tier", "default"] : []),
  ];
}

const yamlScalar = (value: string) =>
  /[:#"'{}[\],&*!|>%@`\n]|^\s|\s$|^[-?]$|^(?:true|false|null|~|-?\d+(?:\.\d+)?)$/i.test(value) ||
  value === ""
    ? JSON.stringify(value)
    : value;

function serializeRole(kind: RoleKind, fields: RoleFields) {
  const entries: [string, string | boolean][] = [];
  if (kind === "system") entries.push(["kind", "system"]);
  if (fields.description.trim()) entries.push(["description", fields.description.trim()]);
  if (fields.model) entries.push(["model", fields.model]);
  if (fields.fallback) entries.push(["fallback", fields.fallback]);
  if (fields.other) entries.push(["other", fields.other]);
  if (fields.worktree) entries.push(["worktree", true]);
  if (fields.readonly) entries.push(["readonly", true]);
  if (fields.canDelegate) entries.push(["can_delegate", true]);
  const text = fields.text.replace(/\r\n?/g, "\n").trim();
  const front = entries.map(
    ([key, value]) => `${key}: ${typeof value === "boolean" ? String(value) : yamlScalar(value)}`,
  );
  if (!front.length) return text ? `${text}\n` : "";
  return text ? `---\n${front.join("\n")}\n---\n${text}\n` : `---\n${front.join("\n")}\n---\n`;
}

function readConfig() {
  const raw = readJson<Partial<RolesConfig>>(ROLES_CONFIG(), {});
  const revisions: Record<string, number> = {};
  if (raw.revisions && typeof raw.revisions === "object") {
    for (const [slug, value] of Object.entries(raw.revisions)) {
      if (typeof value === "number" && Number.isFinite(value)) revisions[slug] = value;
    }
  }
  return {
    disabledStarters: Array.isArray(raw.disabledStarters)
      ? raw.disabledStarters.filter((item): item is string => typeof item === "string")
      : [],
    evolution: {
      cadence:
        raw.evolution?.cadence === "daily" || raw.evolution?.cadence === "weekly"
          ? raw.evolution.cadence
          : "off",
      mode: raw.evolution?.mode === "apply" ? "apply" : "propose",
    },
    revisions,
  } satisfies RolesConfig;
}

const writeConfig = (config: RolesConfig) => writeJson(ROLES_CONFIG(), config);

const normalizeModel = (value: unknown) => {
  const parsed = parseModelSpec(value);
  return parsed ? formatModelSpec(parsed) : null;
};

function parseRoleContent(raw: string, fallbackKind: RoleKind = "executor") {
  const { front, body } = splitFront(raw);
  const kind: RoleKind =
    front.kind === "system" ? "system" : front.kind === "executor" ? "executor" : fallbackKind;
  return {
    kind,
    description: typeof front.description === "string" ? front.description.trim() : "",
    model: normalizeModel(front.model),
    fallback: normalizeModel(front.fallback),
    other: normalizeModel(front.other),
    worktree: Boolean(front.worktree),
    readonly: Boolean(front.readonly),
    canDelegate: Boolean(front.can_delegate),
    text: body.replace(/\r\n?/g, "\n").trim(),
  };
}

const pickFields = (fields: RoleFields) =>
  ({
    description: fields.description,
    model: fields.model,
    fallback: fields.fallback,
    other: fields.other,
    worktree: fields.worktree,
    readonly: fields.readonly,
    canDelegate: fields.canDelegate,
    text: fields.text,
  }) satisfies RoleFields;

const bundledPath = (slug: string) => join(BUNDLED_ROLES, `${slug}.md`);
const localPath = (slug: string) => join(LOCAL_ROLES(), `${slug}.md`);

const listDirSlugs = (dir: string) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((file) => file.endsWith(".md"))
        .map((file) => file.slice(0, -3))
    : [];

function isStarterSystem(slug: string, starterRaw: string | null) {
  if (!starterRaw) return false;
  const parsed = parseRoleContent(
    starterRaw,
    slug === "guide" || slug === "value" ? "system" : "executor",
  );
  return parsed.kind === "system";
}

function readRoleRecord(slug: string, config: RolesConfig) {
  const starterFile = bundledPath(slug);
  const localFile = localPath(slug);
  const hasStarter = existsSync(starterFile);
  const hasLocal = existsSync(localFile);
  if (!hasStarter && !hasLocal) return null;
  const starterRaw = hasStarter ? readFileSync(starterFile, "utf8") : null;
  const localRaw = hasLocal ? readFileSync(localFile, "utf8") : null;
  const starterSystem = isStarterSystem(slug, starterRaw);
  const starterParsed = starterRaw
    ? parseRoleContent(starterRaw, starterSystem ? "system" : "executor")
    : null;
  const activeParsed = localRaw
    ? parseRoleContent(localRaw, starterSystem ? "system" : "executor")
    : starterParsed!;
  const kind: RoleKind = starterSystem ? "system" : activeParsed.kind;
  const disabled = hasStarter && config.disabledStarters.includes(slug);
  const origin: RoleOrigin = disabled
    ? "disabled"
    : !hasStarter
      ? "custom"
      : hasLocal
        ? "modified"
        : "starter";
  const heading = activeParsed.text.match(/^#\s+(.+)$/m)?.[1]?.trim();
  const fields = pickFields(activeParsed);
  return {
    slug,
    title: heading || slug,
    origin,
    hasStarter,
    revision: config.revisions[slug] ?? 0,
    starter: starterParsed ? pickFields(starterParsed) : null,
    ...fields,
    kind,
  } satisfies RoleRecord;
}

function currentBase(slug: string, config = readConfig()) {
  if (!existsSync(bundledPath(slug)) && !existsSync(localPath(slug))) return null;
  return config.revisions[slug] ?? 0;
}

function bumpRevision(config: RolesConfig, slug: string) {
  const next = (config.revisions[slug] ?? 0) + 1;
  config.revisions[slug] = next;
  return next;
}

function allRoles(config = readConfig()) {
  const slugs = [
    ...new Set([
      ...listDirSlugs(BUNDLED_ROLES),
      ...listDirSlugs(LOCAL_ROLES()),
      ...config.disabledStarters,
    ]),
  ].sort();
  return slugs
    .map((slug) => readRoleRecord(slug, config))
    .filter((role): role is RoleRecord => role !== null);
}

/** Active executor roles visible in `mgr dispatch` and `mgr help dispatch`. */
export function executorRoles() {
  return allRoles().filter((role) => role.kind === "executor" && role.origin !== "disabled");
}

/** Resolves an active executor role by slug, or null when missing/disabled/system. */
export function resolveRole(slug: string) {
  if (!ROLE_SLUG.test(slug)) return null;
  const role = readRoleRecord(slug, readConfig());
  return role && role.kind === "executor" && role.origin !== "disabled" ? role : null;
}

function readJsonl<T>(file: string) {
  if (!existsSync(file)) return [] as T[];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as T];
      } catch {
        return [];
      }
    });
}

function appendJsonl(file: string, entry: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, JSON.stringify(entry) + "\n");
}

/** Appends one dispatch record to `state/dispatch-log.jsonl`. */
export const appendDispatchLog = (entry: DispatchLogEntry) => appendJsonl(DISPATCH_LOG(), entry);

/** Reads dispatch log entries from `state/dispatch-log.jsonl`. */
export const readDispatchLog = () => readJsonl<DispatchLogEntry>(DISPATCH_LOG());

function roleStats(now = Date.now()) {
  const since = now - 30 * DAY_MS;
  const counts = new Map<string, { runs30: number; overrides30: number }>();
  let unassigned30 = 0;
  for (const entry of readDispatchLog()) {
    const atMs = Date.parse(entry.at);
    const recent = Number.isFinite(atMs) && atMs >= since;
    if (!recent) continue;
    if (!entry.role) {
      unassigned30++;
      continue;
    }
    const cur = counts.get(entry.role) ?? { runs30: 0, overrides30: 0 };
    cur.runs30++;
    if (entry.modelOverride) cur.overrides30++;
    counts.set(entry.role, cur);
  }
  return { counts, unassigned30 };
}

/** Reads the current role evolution run state. */
export function readEvolutionState() {
  const raw = readJson<Partial<EvolutionState>>(ROLES_EVOLUTION(), {});
  return {
    active: raw.active ?? null,
    lastRun: raw.lastRun ?? null,
  } satisfies EvolutionState;
}

/** Writes the role evolution run state. */
export const writeEvolutionState = (state: EvolutionState) => writeJson(ROLES_EVOLUTION(), state);

function readProposals() {
  const raw = readJson<StoredProposal[]>(ROLE_PROPOSALS(), []);
  return Array.isArray(raw) ? raw : [];
}

const writeProposals = (proposals: StoredProposal[]) => writeJson(ROLE_PROPOSALS(), proposals);
const readHistory = () => readJsonl<StoredHistoryEntry>(ROLE_HISTORY());

function localStateOf(slug: string, config = readConfig()) {
  const path = localPath(slug);
  const record = readRoleRecord(slug, config);
  return {
    raw: existsSync(path) ? readFileSync(path, "utf8") : null,
    disabled: config.disabledStarters.includes(slug),
    fields: record ? pickFields(record) : null,
  };
}

function nextHistoryTimestamp(existing: StoredHistoryEntry[]) {
  const last = existing.at(-1)?.at ?? 0;
  return Math.max(Date.now(), last + 1);
}

function appendHistory(
  entry: Omit<StoredHistoryEntry, "id" | "at" | "undone"> & { undone?: boolean },
) {
  const existing = readHistory();
  const full: StoredHistoryEntry = {
    ...entry,
    id: id("rhist"),
    at: nextHistoryTimestamp(existing),
    undone: Boolean(entry.undone),
  };
  appendJsonl(ROLE_HISTORY(), full);
  return full;
}

/** Lists which fields differ between two role snapshots (treating missing snapshot as empty). */
export function diffRoleFields(before: RoleFields | null, after: RoleFields | null) {
  if (!before || !after) return [] as RoleFieldKey[];
  return ROLE_FIELD_KEYS.filter((key) => before[key] !== after[key]);
}

const refuse = (code: RoleRefusalCode, field: "slug" | RoleFieldKey | null = null) =>
  ({
    ok: false,
    code,
    field,
  }) satisfies RoleResult;

const done = (change: string | null = null, revision: number | null = null) =>
  ({
    ok: true,
    change,
    revision,
  }) satisfies RoleResult;

function validateModelString(
  raw: string | null | undefined,
  field: "model" | "fallback" | "other",
) {
  if (raw == null || raw.trim() === "") return { ok: true as const, value: null };
  const parsed = parseModelSpec(raw);
  if (!parsed) return { ok: false as const, refusal: refuse("format", field) };
  return { ok: true as const, value: formatModelSpec(parsed) };
}

function validateFields(input: RoleFieldsInput, kind: RoleKind) {
  const description = (input.description ?? "").trim();
  if (!description) return { ok: false as const, refusal: refuse("empty", "description") };
  if (description.length > DESCRIPTION_MAX)
    return { ok: false as const, refusal: refuse("long", "description") };

  const m = validateModelString(input.model, "model");
  if (!m.ok) return m;
  const f = validateModelString(kind === "system" ? null : input.fallback, "fallback");
  if (!f.ok) return f;
  const o = validateModelString(kind === "system" ? null : input.other, "other");
  if (!o.ok) return o;

  if (m.value && o.value) {
    const mainProvider = parseModelSpec(m.value)!.provider;
    const otherProvider = parseModelSpec(o.value)!.provider;
    if (mainProvider === otherProvider)
      return { ok: false as const, refusal: refuse("same-provider", "other") };
  }

  return {
    ok: true as const,
    fields: {
      description,
      model: m.value,
      fallback: f.value,
      other: o.value,
      worktree: kind === "system" ? false : Boolean(input.worktree),
      readonly: kind === "system" ? false : Boolean(input.readonly),
      canDelegate: kind === "system" ? false : Boolean(input.canDelegate),
      text: (input.text ?? "").replace(/\r\n?/g, "\n").trim(),
    } satisfies RoleFields,
  };
}

export type RoleFieldsInput = {
  description?: string;
  model?: string | null;
  fallback?: string | null;
  other?: string | null;
  worktree?: boolean;
  readonly?: boolean;
  canDelegate?: boolean;
  text?: string;
};

/** Validates and saves a local role file with optimistic revision check and reversible history. */
export function saveLocalRole(
  slug: string,
  input: RoleFieldsInput,
  options: {
    base?: number | null;
    source?: "manual" | "review";
    reason?: string | null;
    threadId?: string | null;
    auto?: boolean;
  } = {},
) {
  const normalizedSlug = slug.trim();
  if (!normalizedSlug) return refuse("empty", "slug");
  if (normalizedSlug.length > 32) return refuse("long", "slug");
  if (!ROLE_SLUG.test(normalizedSlug)) return refuse("format", "slug");

  const config = readConfig();
  const existing = readRoleRecord(normalizedSlug, config);
  const actualBase = currentBase(normalizedSlug, config);

  if (options.base !== undefined) {
    if (options.base === null) {
      if (existing) {
        if (existing.kind === "system") return refuse("system", "slug");
        if (existing.origin === "disabled") return refuse("disabled-starter", "slug");
        return refuse("taken", "slug");
      }
    } else {
      if (actualBase === null) return refuse("gone", null);
      if (actualBase !== options.base) return refuse("conflict", null);
    }
  }

  const starterFile = bundledPath(normalizedSlug);
  const starterRaw = existsSync(starterFile) ? readFileSync(starterFile, "utf8") : null;
  const kind: RoleKind = isStarterSystem(normalizedSlug, starterRaw) ? "system" : "executor";

  const validated = validateFields(input, kind);
  if (!validated.ok) return validated.refusal;

  const before = localStateOf(normalizedSlug, config);
  const fieldsChanged = before.fields ? diffRoleFields(before.fields, validated.fields) : [];
  if (before.fields && fieldsChanged.length === 0) {
    return done(null, actualBase);
  }

  const afterRaw = serializeRole(kind, validated.fields);
  write(localPath(normalizedSlug), afterRaw);
  const revision = bumpRevision(config, normalizedSlug);
  writeConfig(config);

  const entry = appendHistory({
    slug: normalizedSlug,
    source: options.source ?? "manual",
    action: before.fields ? "update" : "create",
    fields: fieldsChanged,
    reason: options.reason ?? null,
    threadId: options.threadId ?? null,
    of: null,
    ...(options.auto ? { auto: true } : {}),
    beforeRaw: before.raw,
    beforeDisabled: before.disabled,
    afterRaw,
    afterDisabled: before.disabled,
    beforeFields: before.fields,
    afterFields: validated.fields,
  });

  return done(entry.id, revision);
}

/** Resets a modified or disabled starter role back to the bundled starter definition. */
export function resetLocalRole(
  slug: string,
  options: { base?: number | null; source?: "manual" | "review"; reason?: string | null } = {},
) {
  if (!ROLE_SLUG.test(slug)) return refuse("gone", null);
  const starterFile = bundledPath(slug);
  if (!existsSync(starterFile)) {
    return existsSync(localPath(slug)) ? refuse("blocked", null) : refuse("gone", null);
  }
  const config = readConfig();
  const actualBase = currentBase(slug, config);
  if (options.base !== undefined && options.base !== actualBase) return refuse("conflict", null);

  const before = localStateOf(slug, config);
  if (before.raw === null && !before.disabled) return done(null, actualBase);

  if (before.raw !== null) rmSync(localPath(slug), { force: true });
  if (before.disabled) {
    config.disabledStarters = config.disabledStarters.filter((item) => item !== slug);
  }
  const revision = bumpRevision(config, slug);
  writeConfig(config);

  const afterRecord = readRoleRecord(slug, config)!;
  const afterFields = pickFields(afterRecord);
  const entry = appendHistory({
    slug,
    source: options.source ?? "manual",
    action: "reset",
    fields: diffRoleFields(before.fields, afterFields),
    reason: options.reason ?? null,
    threadId: null,
    of: null,
    beforeRaw: before.raw,
    beforeDisabled: before.disabled,
    afterRaw: null,
    afterDisabled: false,
    beforeFields: before.fields,
    afterFields,
  });

  return done(entry.id, revision);
}

/** Disables a bundled starter role while preserving any local edits. */
export function disableLocalRole(
  slug: string,
  options: {
    source?: "manual" | "review";
    reason?: string | null;
    threadId?: string | null;
    auto?: boolean;
  } = {},
) {
  if (!ROLE_SLUG.test(slug)) return refuse("gone", null);
  const starterFile = bundledPath(slug);
  const hasStarter = existsSync(starterFile);
  if (!hasStarter) {
    return existsSync(localPath(slug)) ? refuse("blocked", null) : refuse("gone", null);
  }
  const starterRaw = readFileSync(starterFile, "utf8");
  if (isStarterSystem(slug, starterRaw)) return refuse("system", null);

  const config = readConfig();
  const actualBase = currentBase(slug, config);
  const before = localStateOf(slug, config);
  if (before.disabled) return done(null, actualBase);

  config.disabledStarters = [...config.disabledStarters, slug].sort();
  const revision = bumpRevision(config, slug);
  writeConfig(config);

  const entry = appendHistory({
    slug,
    source: options.source ?? "manual",
    action: "disable",
    fields: [],
    reason: options.reason ?? null,
    threadId: options.threadId ?? null,
    of: null,
    ...(options.auto ? { auto: true } : {}),
    beforeRaw: before.raw,
    beforeDisabled: false,
    afterRaw: before.raw,
    afterDisabled: true,
    beforeFields: before.fields,
    afterFields: before.fields,
  });

  return done(entry.id, revision);
}

/** Re-enables a disabled starter role, restoring any local edits preserved during disable. */
export function enableLocalRole(slug: string) {
  if (!ROLE_SLUG.test(slug)) return refuse("gone", null);
  const config = readConfig();
  const record = readRoleRecord(slug, config);
  if (!record) return refuse("gone", null);
  if (record.kind === "system") return refuse("system", null);
  if (record.origin !== "disabled") return refuse("blocked", null);

  const before = localStateOf(slug, config);
  config.disabledStarters = config.disabledStarters.filter((item) => item !== slug);
  const revision = bumpRevision(config, slug);
  writeConfig(config);

  const entry = appendHistory({
    slug,
    source: "manual",
    action: "restore",
    fields: [],
    reason: null,
    threadId: null,
    of: null,
    beforeRaw: before.raw,
    beforeDisabled: true,
    afterRaw: before.raw,
    afterDisabled: false,
    beforeFields: before.fields,
    afterFields: before.fields,
  });

  return done(entry.id, revision);
}

/** Permanently deletes a custom role with optimistic revision check and reversible history. */
export function removeLocalRole(
  slug: string,
  options: {
    base?: number | null;
    source?: "manual" | "review";
    reason?: string | null;
    threadId?: string | null;
    auto?: boolean;
  } = {},
) {
  if (!ROLE_SLUG.test(slug)) return refuse("gone", null);
  const starterFile = bundledPath(slug);
  if (existsSync(starterFile)) {
    return isStarterSystem(slug, readFileSync(starterFile, "utf8"))
      ? refuse("system", null)
      : refuse("blocked", null);
  }
  const config = readConfig();
  const actualBase = currentBase(slug, config);
  if (actualBase === null) return refuse("gone", null);
  if (options.base !== undefined && options.base !== actualBase) return refuse("conflict", null);

  const before = localStateOf(slug, config);
  rmSync(localPath(slug), { force: true });
  bumpRevision(config, slug);
  writeConfig(config);

  const entry = appendHistory({
    slug,
    source: options.source ?? "manual",
    action: "delete",
    fields: [],
    reason: options.reason ?? null,
    threadId: options.threadId ?? null,
    of: null,
    ...(options.auto ? { auto: true } : {}),
    beforeRaw: before.raw,
    beforeDisabled: false,
    afterRaw: null,
    afterDisabled: false,
    beforeFields: before.fields,
    afterFields: null,
  });

  return done(entry.id, null);
}

/** Updates role evolution cadence and/or apply mode in `state/roles-config.json`. */
export function setEvolutionConfig(next: { schedule?: EvolutionCadence; mode?: EvolutionMode }) {
  const config = readConfig();
  if (next.schedule) config.evolution.cadence = next.schedule;
  if (next.mode) config.evolution.mode = next.mode;
  writeConfig(config);
  return done();
}

/** Checks whether scheduled role evolution is due based on cadence, active run and recent dispatches. */
export function evolutionDue(now = Date.now()) {
  const config = readConfig();
  if (config.evolution.cadence === "off") return { due: false, reason: "off" };
  const state = readEvolutionState();
  if (state.active && now - state.active.startedAt < STALE_RUN_MS) {
    return { due: false, reason: "active-run" };
  }
  const period = config.evolution.cadence === "daily" ? DAY_MS : 7 * DAY_MS;
  const lastAt = state.lastRun?.at ?? 0;
  if (lastAt && now - lastAt < period) return { due: false, reason: "interval-not-elapsed" };
  const hasNewDispatches = readDispatchLog().some((entry) => {
    const atMs = Date.parse(entry.at);
    return Number.isFinite(atMs) && atMs > lastAt;
  });
  if (!hasNewDispatches) return { due: false, reason: "no-new-dispatches" };
  return { due: true, reason: "due" };
}

/** Records a proposed role change, or applies it immediately when evolution mode is `apply`. */
export function proposeRoleChange(input: {
  action: StoredProposal["action"];
  role: string;
  reason: string;
  evidence?: string[];
  runId?: string | null;
  threadId?: string | null;
  raw?: string | null;
}) {
  if (!ROLE_SLUG.test(input.role)) throw new Error(`Некорректное имя роли: ${input.role}`);
  const reason = input.reason.trim();
  if (!reason) throw new Error("Укажите причину предложения");
  const config = readConfig();
  const current = readRoleRecord(input.role, config);
  if (
    current?.kind === "system" ||
    (current?.hasStarter &&
      isStarterSystem(input.role, readFileSync(bundledPath(input.role), "utf8")))
  ) {
    throw new Error(`Системную роль «${input.role}» через предложения менять нельзя`);
  }
  if (input.action === "delete" && (!current || current.hasStarter)) {
    throw new Error(
      "Удалить можно только пользовательскую роль (для стартовой используйте disable)",
    );
  }
  if (
    input.action === "disable" &&
    (!current || !current.hasStarter || current.origin === "disabled")
  ) {
    throw new Error("Отключить можно только активную стартовую роль");
  }
  if ((input.action === "create" || input.action === "update") && input.raw == null) {
    throw new Error("Для create/update нужен текст роли");
  }
  if (input.action === "create" && current) {
    throw new Error(`Роль «${input.role}» уже существует (используйте update)`);
  }
  if (input.action === "update" && (!current || current.origin === "disabled")) {
    throw new Error(`Роль «${input.role}» не найдена (используйте create)`);
  }

  let after: RoleFields | null = null;
  if (input.action === "create" || input.action === "update") {
    const parsed = parseRoleContent(input.raw!);
    if (parsed.kind === "system")
      throw new Error("Нельзя создавать системную роль через предложения");
    const validated = validateFields(parsed, "executor");
    if (!validated.ok) {
      throw new Error(`Неверные поля роли (${validated.refusal.code}: ${validated.refusal.field})`);
    }
    after = validated.fields;
  }

  const runThreadId = input.threadId ?? readEvolutionState().active?.threadId ?? null;
  const proposal: StoredProposal = {
    id: id("prop"),
    at: Date.now(),
    runId: input.runId ?? null,
    threadId: runThreadId,
    action: input.action,
    role: input.role,
    reason,
    evidence: (input.evidence ?? []).filter((item) => item.trim().length > 0),
    status: config.evolution.mode === "apply" ? "applied" : "pending",
    after,
  };

  if (config.evolution.mode === "apply") {
    if (input.action === "create" || input.action === "update") {
      const saved = saveLocalRole(input.role, after!, {
        base: input.action === "create" ? null : current!.revision,
        source: "review",
        reason,
        threadId: runThreadId,
        auto: true,
      });
      if (!saved.ok) throw new Error(`Не удалось применить: ${saved.code}`);
    } else if (input.action === "disable") {
      const res = disableLocalRole(input.role, {
        source: "review",
        reason,
        threadId: runThreadId,
        auto: true,
      });
      if (!res.ok) throw new Error(`Не удалось отключить: ${res.code}`);
    } else {
      const res = removeLocalRole(input.role, {
        base: current!.revision,
        source: "review",
        reason,
        threadId: runThreadId,
        auto: true,
      });
      if (!res.ok) throw new Error(`Не удалось удалить: ${res.code}`);
    }
  }

  const existing = readProposals().filter(
    (item) => !(item.status === "pending" && item.role === input.role),
  );
  writeProposals([proposal, ...existing].slice(0, 100));
  return { proposal, view: listRolesView() };
}

/** Applies one pending proposal with optimistic version check. */
export function applyProposal(proposalId: string, base?: number | null) {
  const proposals = readProposals();
  const target = proposals.find((item) => item.id === proposalId);
  if (!target) return refuse("gone", null);
  if (target.status !== "pending") return refuse("blocked", null);

  const config = readConfig();
  const current = readRoleRecord(target.role, config);
  const blocked =
    target.action === "create"
      ? current
        ? ("exists" as const)
        : null
      : !current || current.origin === "disabled"
        ? ("missing" as const)
        : null;
  if (blocked) return refuse("blocked", null);

  if (base !== undefined) {
    const actualBase = currentBase(target.role, config);
    if (actualBase !== base) return refuse("conflict", null);
  }

  let res: ReturnType<typeof refuse> | ReturnType<typeof done>;
  if (target.action === "create" || target.action === "update") {
    if (!target.after) return refuse("blocked", null);
    res = saveLocalRole(target.role, target.after, {
      base: target.action === "create" ? null : current!.revision,
      source: "review",
      reason: target.reason,
      threadId: target.threadId,
    });
  } else if (target.action === "disable") {
    res = disableLocalRole(target.role, {
      source: "review",
      reason: target.reason,
      threadId: target.threadId,
    });
  } else {
    res = removeLocalRole(target.role, {
      base: current!.revision,
      source: "review",
      reason: target.reason,
      threadId: target.threadId,
    });
  }

  if (!res.ok) return res;
  writeProposals(
    proposals.map((item) => (item.id === proposalId ? { ...item, status: "applied" } : item)),
  );
  return res;
}

/** Rejects one pending proposal without modifying roles. */
export function rejectProposal(proposalId: string) {
  const proposals = readProposals();
  const target = proposals.find((item) => item.id === proposalId);
  if (!target) return refuse("gone", null);
  if (target.status !== "pending") return refuse("blocked", null);
  writeProposals(
    proposals.map((item) => (item.id === proposalId ? { ...item, status: "dismissed" } : item)),
  );
  return done();
}

/** Reopens a dismissed proposal when no newer pending proposal exists for that role. */
export function reopenProposal(proposalId: string) {
  const proposals = readProposals();
  const target = proposals.find((item) => item.id === proposalId);
  if (!target) return refuse("gone", null);
  if (target.status !== "dismissed") return refuse("blocked", null);
  const hasNewerPending = proposals.some(
    (item) => item.id !== proposalId && item.status === "pending" && item.role === target.role,
  );
  if (hasNewerPending) return refuse("blocked", null);
  writeProposals(
    proposals.map((item) => (item.id === proposalId ? { ...item, status: "pending" } : item)),
  );
  return done();
}

/** Reverts a role to its state before a history entry when `base` matches the current revision. */
export function rollbackRoleChange(historyId: string, base?: number | null) {
  const entries = readHistory();
  const target = entries.find((item) => item.id === historyId);
  if (!target) return refuse("gone", null);
  if (target.undone) return refuse("undone", null);

  const config = readConfig();
  const actualBase = currentBase(target.slug, config);
  if (base !== undefined && actualBase !== base) return refuse("conflict", null);

  const current = localStateOf(target.slug, config);
  if (target.beforeRaw === null) rmSync(localPath(target.slug), { force: true });
  else write(localPath(target.slug), target.beforeRaw);

  const disabled = new Set(config.disabledStarters);
  if (target.beforeDisabled) disabled.add(target.slug);
  else disabled.delete(target.slug);
  config.disabledStarters = [...disabled].sort();
  bumpRevision(config, target.slug);
  writeConfig(config);

  const hasStarter = existsSync(bundledPath(target.slug));
  const afterRecord = readRoleRecord(target.slug, config);
  const afterFields = afterRecord ? pickFields(afterRecord) : null;
  const action: StoredHistoryEntry["action"] =
    target.beforeFields === null
      ? "delete"
      : !current.fields
        ? "create"
        : target.beforeDisabled && !current.disabled
          ? "disable"
          : !target.beforeDisabled && current.disabled
            ? "restore"
            : target.beforeRaw === null && hasStarter
              ? "reset"
              : "update";

  const updated = entries.map((item) => (item.id === historyId ? { ...item, undone: true } : item));
  const rollbackEntry: StoredHistoryEntry = {
    id: id("rhist"),
    at: nextHistoryTimestamp(updated),
    slug: target.slug,
    source: "rollback",
    action,
    fields: diffRoleFields(current.fields, afterFields),
    reason: null,
    threadId: null,
    of: { id: target.id, at: target.at },
    undone: false,
    beforeRaw: current.raw,
    beforeDisabled: current.disabled,
    afterRaw: target.beforeRaw,
    afterDisabled: target.beforeDisabled,
    beforeFields: current.fields,
    afterFields,
  };
  write(
    ROLE_HISTORY(),
    [...updated, rollbackEntry].map((item) => JSON.stringify(item)).join("\n") + "\n",
  );
  return { ok: true, change: rollbackEntry.id, revision: currentBase(target.slug, config) };
}

/** Finalizes an active role evolution run and computes its summary outcome. */
export function finishEvolutionRun(
  runId: string,
  status: "done" | "failed" = "done",
  summary?: string,
) {
  const state = readEvolutionState();
  if (state.active?.runId !== runId) return { ok: false, view: listRolesView() };
  const byRun = readProposals().filter((item) => item.runId === runId);
  const applied = byRun.filter((item) => item.status === "applied").length;
  const proposed = byRun.filter((item) => item.status === "pending").length;
  const outcome: ReviewOutcome =
    status === "failed"
      ? "failed"
      : applied > 0
        ? "applied"
        : proposed > 0
          ? "proposed"
          : "nothing";
  const count = outcome === "applied" ? applied : outcome === "proposed" ? proposed : 0;
  writeEvolutionState({
    active: null,
    lastRun: {
      runId: state.active.runId,
      threadId: state.active.threadId,
      at: Date.now(),
      outcome,
      count,
      summary:
        summary?.trim() || (status === "failed" ? "Пересмотр прерван." : "Пересмотр завершён."),
    },
  });
  return { ok: true, view: listRolesView() };
}

/** Lists paginated history entries, filtered optionally by slug and timestamp cursor. */
export function listRoleHistory(options: { slug?: string; before?: number; limit?: number } = {}) {
  const all = readHistory();
  const laterCounts = new Map<string, number>();
  const laterMap = new Map<string, number>();
  for (let i = all.length - 1; i >= 0; i--) {
    const item = all[i]!;
    const later = laterCounts.get(item.slug) ?? 0;
    laterMap.set(item.id, later);
    laterCounts.set(item.slug, later + 1);
  }
  const limit = Math.max(1, Math.min(200, options.limit ?? 40));
  const filtered = all
    .toReversed()
    .filter(
      (entry) =>
        (!options.slug || entry.slug === options.slug) &&
        (!options.before || entry.at < options.before),
    );
  const slice = filtered.slice(0, limit).map((entry) => ({
    id: entry.id,
    at: entry.at,
    slug: entry.slug,
    source: entry.source,
    action: entry.action,
    fields: entry.fields,
    reason: entry.reason,
    threadId: entry.threadId,
    of: entry.of,
    undone: entry.undone,
    later: laterMap.get(entry.id) ?? 0,
  }));
  return { entries: slice, more: filtered.length > limit };
}

/** Reads before/after field snapshots for one history entry. */
export function readRoleChange(historyId: string) {
  const entry = readHistory().find((item) => item.id === historyId);
  if (!entry) throw new Error(`Запись истории ${historyId} не найдена`);
  return { before: entry.beforeFields, after: entry.afterFields };
}

const sameCalendarDay = (a: number, b: number) =>
  new Date(a).toDateString() === new Date(b).toDateString();

/** Returns the full roles catalog, 30-day telemetry, known models, review state and pending proposals. */
export function listRolesView(now = Date.now()) {
  const config = readConfig();
  const { counts, unassigned30 } = roleStats(now);
  const history = readHistory();
  const changesBySlug = new Map<string, number>();
  const latestChangeBySlug = new Map<string, number>();
  let appliedToday = 0;

  for (const entry of history) {
    changesBySlug.set(entry.slug, (changesBySlug.get(entry.slug) ?? 0) + 1);
    latestChangeBySlug.set(entry.slug, entry.at);
    if (entry.auto && !entry.undone && sameCalendarDay(entry.at, now)) appliedToday++;
  }

  const all = allRoles(config);
  const bySlug = new Map(all.map((role) => [role.slug, role]));
  const roles = all.map((role) => {
    const stat = counts.get(role.slug) ?? { runs30: 0, overrides30: 0 };
    return {
      slug: role.slug,
      kind: role.kind,
      origin: role.origin,
      revision: role.revision,
      description: role.description,
      model: role.model,
      fallback: role.fallback,
      other: role.other,
      worktree: role.worktree,
      readonly: role.readonly,
      canDelegate: role.canDelegate,
      text: role.text,
      starter: role.starter,
      runs30: stat.runs30,
      overrides30: stat.overrides30,
      changes: changesBySlug.get(role.slug) ?? 0,
    };
  });

  const modelSet = new Set<string>();
  for (const role of all) {
    if (role.model) modelSet.add(role.model);
    if (role.fallback) modelSet.add(role.fallback);
    if (role.other) modelSet.add(role.other);
  }
  for (const entry of readDispatchLog().slice(-100)) {
    if (entry.model && ROLE_MODEL.test(entry.model)) modelSet.add(entry.model);
  }
  const models = [...modelSet].sort();

  const state = readEvolutionState();
  const cadence = config.evolution.cadence;
  const period = cadence === "daily" ? DAY_MS : cadence === "weekly" ? 7 * DAY_MS : 0;
  const nextAt =
    cadence === "off"
      ? null
      : Math.max(now, (state.lastRun?.at ?? state.active?.startedAt ?? now) + period);

  const proposals = readProposals()
    .filter((item) => item.status === "pending")
    .map((item) => {
      const cur = bySlug.get(item.role);
      const blocked =
        item.action === "create"
          ? cur
            ? ("exists" as const)
            : null
          : !cur || cur.origin === "disabled"
            ? ("missing" as const)
            : null;
      const latestAt = latestChangeBySlug.get(item.role);
      const changedAfter = latestAt && latestAt > item.at ? latestAt : null;
      return {
        id: item.id,
        at: item.at,
        action: item.action,
        slug: item.role,
        reason: item.reason,
        threads: item.evidence
          .filter((tid) => THREAD_ID.test(tid))
          .map((tid) => ({ id: tid, title: null as string | null })),
        after: item.after,
        changedAfter,
        blocked,
      };
    });

  return {
    roles,
    unassigned30,
    models,
    review: {
      schedule: cadence,
      mode: config.evolution.mode,
      nextAt,
      running: state.active
        ? {
            threadId: state.active.threadId,
            startedAt: state.active.startedAt,
            focus: state.active.focus,
          }
        : null,
      last: state.lastRun
        ? {
            at: state.lastRun.at,
            threadId: state.lastRun.threadId,
            outcome: state.lastRun.outcome,
            count: state.lastRun.count,
            summary: state.lastRun.summary,
          }
        : null,
      appliedToday,
    },
    proposals,
  };
}
