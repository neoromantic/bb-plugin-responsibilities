import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { at, BUNDLED, id, readJson, splitFront, write, writeJson } from "./home";

export type ModelSpec = { provider: string; model: string; effort?: string };
export type RoleKind = "executor" | "system";
export type RoleOrigin = "starter" | "modified" | "custom" | "disabled";
export type EvolutionCadence = "off" | "daily" | "weekly";
export type EvolutionMode = "propose" | "apply";

export type RoleMeta = {
  kind: RoleKind;
  description: string;
  model: string | null;
  fallback: string | null;
  other: string | null;
  worktree: boolean;
  readonly: boolean;
  canDelegate: boolean;
  body: string;
};

export type RoleRecord = RoleMeta & {
  slug: string;
  title: string;
  origin: RoleOrigin;
  hasStarter: boolean;
  starter: Omit<RoleMeta, "kind"> | null;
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

export type EvolutionRun = {
  runId: string;
  threadId: string;
  startedAt: string;
  endedAt: string | null;
  trigger: "manual" | "scheduled";
  status: "running" | "done" | "failed";
  summary: string | null;
  note: string | null;
};

export type EvolutionState = {
  active: EvolutionRun | null;
  lastRun: EvolutionRun | null;
};

export type RoleProposal = {
  id: string;
  at: string;
  runId: string | null;
  action: "create" | "update" | "delete" | "disable";
  role: string;
  reason: string;
  evidence: string[];
  status: "pending" | "applied" | "dismissed";
  before: string | null;
  after: string | null;
  beforeMeta: Omit<RoleMeta, "kind"> | null;
  afterMeta: Omit<RoleMeta, "kind"> | null;
};

export type RoleHistoryEntry = {
  id: string;
  at: string;
  actor: "manual" | "evolution" | "revert";
  role: string;
  action: "create" | "update" | "reset" | "delete" | "disable" | "revert";
  reason: string;
  before: string | null;
  beforeDisabled: boolean;
  after: string | null;
  afterDisabled: boolean;
  reverted: boolean;
};

type RolesConfig = {
  disabledStarters: string[];
  evolution: { cadence: EvolutionCadence; mode: EvolutionMode };
};

export const ROLE_SLUG = /^[a-z][a-z0-9-]{0,31}$/;
const MODEL_SPEC = /^([^/\s]+)\/([^/\s]+)(?:\/([^/\s]+))?$/;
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

/** Parses `provider/model` or `provider/model/effort` into parts. */
export function parseModelSpec(raw: unknown) {
  if (typeof raw !== "string") return null;
  const match = raw.trim().match(MODEL_SPEC);
  if (!match) return null;
  const [, provider, model, effort] = match;
  return effort ? ({ provider, model, effort } satisfies ModelSpec) : { provider, model };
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

function serializeRole(meta: Partial<RoleMeta>, body: string) {
  const entries: [string, string | boolean][] = [];
  if (meta.kind === "system") entries.push(["kind", "system"]);
  if (meta.description?.trim()) entries.push(["description", meta.description.trim()]);
  if (meta.model) entries.push(["model", meta.model]);
  if (meta.fallback) entries.push(["fallback", meta.fallback]);
  if (meta.other) entries.push(["other", meta.other]);
  if (meta.worktree) entries.push(["worktree", true]);
  if (meta.readonly) entries.push(["readonly", true]);
  if (meta.canDelegate) entries.push(["can_delegate", true]);
  const text = body.replace(/\r\n?/g, "\n").trim();
  if (!entries.length) return `${text}\n`;
  const front = entries.map(
    ([key, value]) => `${key}: ${typeof value === "boolean" ? String(value) : yamlScalar(value)}`,
  );
  return `---\n${front.join("\n")}\n---\n${text}\n`;
}

function readConfig() {
  const raw = readJson<Partial<RolesConfig>>(ROLES_CONFIG(), {});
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
    body: body.replace(/\r\n?/g, "\n").trim(),
  };
}

const toSnapshotMeta = (meta: RoleMeta) => ({
  description: meta.description,
  model: meta.model,
  fallback: meta.fallback,
  other: meta.other,
  worktree: meta.worktree,
  readonly: meta.readonly,
  canDelegate: meta.canDelegate,
  body: meta.body,
});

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
  const disabled = hasStarter && !hasLocal && config.disabledStarters.includes(slug);
  const origin: RoleOrigin = disabled
    ? "disabled"
    : !hasStarter
      ? "custom"
      : hasLocal
        ? "modified"
        : "starter";
  const heading = activeParsed.body.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return {
    slug,
    title: heading || slug,
    origin,
    hasStarter,
    starter: starterParsed ? toSnapshotMeta(starterParsed) : null,
    ...activeParsed,
    kind,
  };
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
  const counts = new Map<
    string,
    { runs30d: number; runsTotal: number; modelOverrides30d: number; lastUsedAt: string | null }
  >();
  let unassigned30d = 0;
  for (const entry of readDispatchLog()) {
    const atMs = Date.parse(entry.at);
    const recent = Number.isFinite(atMs) && atMs >= since;
    if (!entry.role) {
      if (recent) unassigned30d++;
      continue;
    }
    const cur = counts.get(entry.role) ?? {
      runs30d: 0,
      runsTotal: 0,
      modelOverrides30d: 0,
      lastUsedAt: null,
    };
    cur.runsTotal++;
    if (recent) {
      cur.runs30d++;
      if (entry.modelOverride) cur.modelOverrides30d++;
    }
    if (!cur.lastUsedAt || entry.at > cur.lastUsedAt) cur.lastUsedAt = entry.at;
    counts.set(entry.role, cur);
  }
  return { counts, unassigned30d };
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
  const raw = readJson<RoleProposal[]>(ROLE_PROPOSALS(), []);
  return Array.isArray(raw) ? raw : [];
}

const writeProposals = (proposals: RoleProposal[]) => writeJson(ROLE_PROPOSALS(), proposals);
const readHistory = () => readJsonl<RoleHistoryEntry>(ROLE_HISTORY());

function localStateOf(slug: string, config = readConfig()) {
  const path = localPath(slug);
  return {
    raw: existsSync(path) ? readFileSync(path, "utf8") : null,
    disabled: config.disabledStarters.includes(slug),
  };
}

function appendHistory(entry: RoleHistoryEntry) {
  appendJsonl(ROLE_HISTORY(), entry);
}

function validateModelField(label: string, value: string | null | undefined) {
  if (value == null || value.trim() === "") return null;
  const parsed = parseModelSpec(value);
  if (!parsed) throw new Error(`${label}: нужен формат provider/model или provider/model/effort`);
  return formatModelSpec(parsed);
}

export type RoleSaveInput = {
  kind?: RoleKind;
  description?: string;
  model?: string | null;
  fallback?: string | null;
  other?: string | null;
  worktree?: boolean;
  readonly?: boolean;
  canDelegate?: boolean;
  body: string;
};

/** Validates and saves a local role file, recording reversible history. */
export function saveLocalRole(
  slug: string,
  input: RoleSaveInput,
  actor: "manual" | "evolution" = "manual",
  reason = "Сохранено вручную",
) {
  if (!ROLE_SLUG.test(slug))
    throw new Error("Имя роли: строчные латинские буквы, цифры и дефис (1–32 символа)");
  const body = input.body.replace(/\r\n?/g, "\n").trim();
  if (!body) throw new Error("Текст инструкции роли не может быть пустым");
  const starterFile = bundledPath(slug);
  const starterRaw = existsSync(starterFile) ? readFileSync(starterFile, "utf8") : null;
  const starterSystem = isStarterSystem(slug, starterRaw);
  const kind: RoleKind = starterSystem ? "system" : (input.kind ?? "executor");
  const model = validateModelField("model", input.model);
  const fallback = validateModelField("fallback", input.fallback);
  const other = validateModelField("other", input.other);
  const after = serializeRole(
    {
      kind,
      description: (input.description ?? "").trim(),
      model,
      fallback,
      other,
      worktree: Boolean(input.worktree),
      readonly: Boolean(input.readonly),
      canDelegate: Boolean(input.canDelegate),
    },
    body,
  );
  const config = readConfig();
  const before = localStateOf(slug, config);
  const existed = before.raw !== null || existsSync(starterFile);
  write(localPath(slug), after);
  if (before.disabled) {
    config.disabledStarters = config.disabledStarters.filter((item) => item !== slug);
    writeConfig(config);
  }
  appendHistory({
    id: id("rhist"),
    at: new Date().toISOString(),
    actor,
    role: slug,
    action: existed && !before.disabled ? "update" : "create",
    reason,
    before: before.raw,
    beforeDisabled: before.disabled,
    after,
    afterDisabled: false,
    reverted: false,
  });
  return listRolesView();
}

/** Resets a modified or disabled starter role back to the bundled starter definition. */
export function resetLocalRole(slug: string, actor: "manual" | "evolution" = "manual") {
  if (!ROLE_SLUG.test(slug)) throw new Error(`Неизвестная роль: ${slug}`);
  if (!existsSync(bundledPath(slug)))
    throw new Error(`У роли «${slug}» нет стартового шаблона — сбросить нельзя`);
  const config = readConfig();
  const before = localStateOf(slug, config);
  if (before.raw === null && !before.disabled) return listRolesView();
  if (before.raw !== null) rmSync(localPath(slug), { force: true });
  if (before.disabled) {
    config.disabledStarters = config.disabledStarters.filter((item) => item !== slug);
    writeConfig(config);
  }
  appendHistory({
    id: id("rhist"),
    at: new Date().toISOString(),
    actor,
    role: slug,
    action: "reset",
    reason: "Сброс к стартовой версии",
    before: before.raw,
    beforeDisabled: before.disabled,
    after: null,
    afterDisabled: false,
    reverted: false,
  });
  return listRolesView();
}

/** Deletes a custom role or disables a bundled starter role, refusing bundled system roles. */
export function deleteLocalRole(
  slug: string,
  actor: "manual" | "evolution" = "manual",
  reason?: string,
) {
  if (!ROLE_SLUG.test(slug)) throw new Error(`Неизвестная роль: ${slug}`);
  const starterFile = bundledPath(slug);
  const hasStarter = existsSync(starterFile);
  const starterRaw = hasStarter ? readFileSync(starterFile, "utf8") : null;
  if (isStarterSystem(slug, starterRaw))
    throw new Error(`Системную роль «${slug}» удалить или отключить нельзя`);
  const config = readConfig();
  const before = localStateOf(slug, config);
  if (!hasStarter && before.raw === null) throw new Error(`Роль «${slug}» не найдена`);
  if (before.raw !== null) rmSync(localPath(slug), { force: true });
  const afterDisabled = hasStarter;
  if (hasStarter && !config.disabledStarters.includes(slug)) {
    config.disabledStarters = [...config.disabledStarters, slug].sort();
    writeConfig(config);
  }
  appendHistory({
    id: id("rhist"),
    at: new Date().toISOString(),
    actor,
    role: slug,
    action: hasStarter ? "disable" : "delete",
    reason: reason ?? (hasStarter ? "Стартовая роль отключена" : "Роль удалена"),
    before: before.raw,
    beforeDisabled: before.disabled,
    after: null,
    afterDisabled,
    reverted: false,
  });
  return listRolesView();
}

/** Updates role evolution cadence and/or apply mode in `state/roles-config.json`. */
export function setEvolutionConfig(next: { cadence?: EvolutionCadence; mode?: EvolutionMode }) {
  const config = readConfig();
  if (next.cadence) config.evolution.cadence = next.cadence;
  if (next.mode) config.evolution.mode = next.mode;
  writeConfig(config);
  return listRolesView();
}

/** Checks whether scheduled role evolution is due based on cadence, active run and recent dispatches. */
export function evolutionDue(now = Date.now()) {
  const config = readConfig();
  if (config.evolution.cadence === "off") return { due: false, reason: "off" };
  const state = readEvolutionState();
  if (state.active) {
    const age = now - Date.parse(state.active.startedAt);
    if (Number.isFinite(age) && age < STALE_RUN_MS) return { due: false, reason: "active-run" };
  }
  const period = config.evolution.cadence === "daily" ? DAY_MS : 7 * DAY_MS;
  const lastAt = state.lastRun ? Date.parse(state.lastRun.startedAt) : 0;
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
  action: RoleProposal["action"];
  role: string;
  reason: string;
  evidence?: string[];
  runId?: string | null;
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
  )
    throw new Error(`Системную роль «${input.role}» через предложения менять нельзя`);
  if (input.action === "delete" && (!current || current.hasStarter))
    throw new Error(
      `Удалить можно только пользовательскую роль (для стартовой используйте disable)`,
    );
  if (
    input.action === "disable" &&
    (!current || !current.hasStarter || current.origin === "disabled")
  )
    throw new Error(`Отключить можно только активную стартовую роль`);
  if ((input.action === "create" || input.action === "update") && !input.raw?.trim())
    throw new Error("Для create/update нужен текст роли");
  if (input.action === "create" && current && current.origin !== "disabled")
    throw new Error(`Роль «${input.role}» уже существует (используйте update)`);
  if (input.action === "update" && (!current || current.origin === "disabled"))
    throw new Error(`Роль «${input.role}» не найдена (используйте create)`);

  let after: string | null = null;
  let afterMeta: Omit<RoleMeta, "kind"> | null = null;
  let parsedInput: RoleMeta | null = null;
  if (input.action === "create" || input.action === "update") {
    const { front } = splitFront(input.raw!);
    validateModelField("model", typeof front.model === "string" ? front.model : null);
    validateModelField("fallback", typeof front.fallback === "string" ? front.fallback : null);
    validateModelField("other", typeof front.other === "string" ? front.other : null);
    parsedInput = parseRoleContent(input.raw!);
    if (!parsedInput.body) throw new Error("Текст роли не может быть пустым");
    if (parsedInput.kind === "system")
      throw new Error("Нельзя создавать системную роль через предложения");
    after = serializeRole(parsedInput, parsedInput.body);
    afterMeta = toSnapshotMeta(parsedInput);
  }

  const before = current ? serializeRole(current, current.body) : null;
  const beforeMeta = current ? toSnapshotMeta(current) : null;
  const proposal: RoleProposal = {
    id: id("prop"),
    at: new Date().toISOString(),
    runId: input.runId ?? null,
    action: input.action,
    role: input.role,
    reason,
    evidence: (input.evidence ?? []).filter(Boolean),
    status: config.evolution.mode === "apply" ? "applied" : "pending",
    before,
    after,
    beforeMeta,
    afterMeta,
  };

  if (config.evolution.mode === "apply") {
    if (input.action === "create" || input.action === "update") {
      saveLocalRole(input.role, parsedInput!, "evolution", reason);
    } else {
      deleteLocalRole(input.role, "evolution", reason);
    }
  }

  const existing = readProposals().filter(
    (item) =>
      !(item.status === "pending" && item.role === input.role && item.action === input.action),
  );
  writeProposals([proposal, ...existing].slice(0, 100));
  return { proposal, view: listRolesView() };
}

/** Applies one pending proposal and records a reversible history entry. */
export function applyProposal(proposalId: string) {
  const proposals = readProposals();
  const target = proposals.find((item) => item.id === proposalId);
  if (!target) throw new Error(`Предложение ${proposalId} не найдено`);
  if (target.status !== "pending") throw new Error(`Предложение ${proposalId} уже обработано`);
  if (target.action === "create" || target.action === "update") {
    if (!target.afterMeta) throw new Error("В предложении нет нового текста роли");
    saveLocalRole(target.role, target.afterMeta, "evolution", target.reason);
  } else {
    deleteLocalRole(target.role, "evolution", target.reason);
  }
  writeProposals(
    proposals.map((item) => (item.id === proposalId ? { ...item, status: "applied" } : item)),
  );
  return listRolesView();
}

/** Dismisses one pending proposal without modifying roles. */
export function dismissProposal(proposalId: string) {
  const proposals = readProposals();
  const target = proposals.find((item) => item.id === proposalId);
  if (!target) throw new Error(`Предложение ${proposalId} не найдено`);
  if (target.status !== "pending") throw new Error(`Предложение ${proposalId} уже обработано`);
  writeProposals(
    proposals.map((item) => (item.id === proposalId ? { ...item, status: "dismissed" } : item)),
  );
  return listRolesView();
}

/** Reverts a role history change if the role still matches that entry's resulting state. */
export function revertHistory(historyId: string) {
  const entries = readHistory();
  const target = entries.find((item) => item.id === historyId);
  if (!target) throw new Error(`Запись истории ${historyId} не найдена`);
  if (target.reverted || target.action === "revert")
    throw new Error(`Запись ${historyId} уже отменена`);
  const config = readConfig();
  const current = localStateOf(target.role, config);
  if (current.raw !== target.after || current.disabled !== target.afterDisabled)
    throw new Error(`Роль «${target.role}» изменилась позже — откатите сначала более новую правку`);

  if (target.before === null) rmSync(localPath(target.role), { force: true });
  else write(localPath(target.role), target.before);

  const disabled = new Set(config.disabledStarters);
  if (target.beforeDisabled) disabled.add(target.role);
  else disabled.delete(target.role);
  config.disabledStarters = [...disabled].sort();
  writeConfig(config);

  const updated = entries.map((item) =>
    item.id === historyId ? { ...item, reverted: true } : item,
  );
  const revertEntry: RoleHistoryEntry = {
    id: id("rhist"),
    at: new Date().toISOString(),
    actor: "revert",
    role: target.role,
    action: "revert",
    reason: `Откат: ${target.reason}`,
    before: current.raw,
    beforeDisabled: current.disabled,
    after: target.before,
    afterDisabled: target.beforeDisabled,
    reverted: false,
  };
  write(
    ROLE_HISTORY(),
    [...updated, revertEntry].map((item) => JSON.stringify(item)).join("\n") + "\n",
  );
  return listRolesView();
}

/** Returns the full view of roles, 30-day usage stats, evolution settings, proposals and reversible history. */
export function listRolesView(now = Date.now()) {
  const config = readConfig();
  const { counts, unassigned30d } = roleStats(now);
  const roles = allRoles(config).map((role) => {
    const stat = counts.get(role.slug) ?? {
      runs30d: 0,
      runsTotal: 0,
      modelOverrides30d: 0,
      lastUsedAt: null,
    };
    return { ...role, ...stat };
  });
  const historyRaw = readHistory().slice(-50).reverse();
  const currentStates = new Map<string, { raw: string | null; disabled: boolean }>();
  const currentOf = (slug: string) => {
    if (!currentStates.has(slug)) currentStates.set(slug, localStateOf(slug, config));
    return currentStates.get(slug)!;
  };
  const history = historyRaw.map((entry) => {
    const cur = currentOf(entry.role);
    const undoable =
      !entry.reverted &&
      entry.action !== "revert" &&
      cur.raw === entry.after &&
      cur.disabled === entry.afterDisabled;
    return {
      id: entry.id,
      at: entry.at,
      actor: entry.actor,
      role: entry.role,
      action: entry.action,
      reason: entry.reason,
      before: entry.before,
      after: entry.after,
      reverted: entry.reverted,
      undoable,
    };
  });
  return {
    roles,
    unassigned30d,
    evolution: {
      cadence: config.evolution.cadence,
      mode: config.evolution.mode,
      ...readEvolutionState(),
    },
    proposals: readProposals(),
    history,
  };
}
