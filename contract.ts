import { z } from "zod";
import { boardSchema, levelSchema, reviewSchema, rhythmSchema } from "./board";
import { needContract } from "./needs";

/** One thread's attention record (epoch ms, null when never); the shape Model & Effort Badges served. */
export const attentionRow = z.object({
  threadId: z.string(),
  resultAt: z.number().nullable(),
  quietAttentionAt: z.number().nullable(),
  seenAt: z.number().nullable(),
  recentHiddenAt: z.number().nullable(),
});

export const CHANGES = ["created", "modified", "deleted", "moved"] as const;
export const JEV_CONTEXT = ["none", "path", "excerpt"] as const;
/** The built-in folder: the Nodes notes folder, read with the Markdown rules of the `vault` source. */
export const NOTES = "vault";

export const folderSchema = z.object({
  source: z.string(),
  name: z.string(),
  root: z.string(),
  enabled: z.boolean(),
  types: z.array(z.string()),
  changes: z.array(z.enum(CHANGES)),
  jevContext: z.enum(JEV_CONTEXT),
});
export type Folder = z.infer<typeof folderSchema>;

const name = z.string().regex(/^\w[\w-]*$/);
const pair = z.string().regex(/^\w[\w~>-]*$/);
const roleSlug = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
const roleOrigin = z.enum(["starter", "modified", "custom", "disabled"]);
const roleKind = z.enum(["executor", "system"]);
const evolutionCadence = z.enum(["off", "daily", "weekly"]);
const evolutionMode = z.enum(["propose", "apply"]);

const roleSnapshot = z.object({
  description: z.string(),
  model: z.string().nullable(),
  fallback: z.string().nullable(),
  other: z.string().nullable(),
  worktree: z.boolean(),
  readonly: z.boolean(),
  canDelegate: z.boolean(),
  body: z.string(),
});

const roleSchema = z.object({
  slug: z.string(),
  title: z.string(),
  kind: roleKind,
  origin: roleOrigin,
  hasStarter: z.boolean(),
  description: z.string(),
  model: z.string().nullable(),
  fallback: z.string().nullable(),
  other: z.string().nullable(),
  worktree: z.boolean(),
  readonly: z.boolean(),
  canDelegate: z.boolean(),
  body: z.string(),
  runs30d: z.number(),
  runsTotal: z.number(),
  modelOverrides30d: z.number(),
  lastUsedAt: z.string().nullable(),
  starter: roleSnapshot.nullable(),
});

const evolutionRun = z.object({
  runId: z.string(),
  threadId: z.string(),
  startedAt: z.string(),
  endedAt: z.string().nullable(),
  trigger: z.enum(["manual", "scheduled"]),
  status: z.enum(["running", "done", "failed"]),
  summary: z.string().nullable(),
  note: z.string().nullable(),
});

const roleProposalSchema = z.object({
  id: z.string(),
  at: z.string(),
  runId: z.string().nullable(),
  action: z.enum(["create", "update", "delete", "disable"]),
  role: z.string(),
  reason: z.string(),
  evidence: z.array(z.string()),
  status: z.enum(["pending", "applied", "dismissed"]),
  before: z.string().nullable(),
  after: z.string().nullable(),
  beforeMeta: roleSnapshot.nullable(),
  afterMeta: roleSnapshot.nullable(),
});

const roleHistorySchema = z.object({
  id: z.string(),
  at: z.string(),
  actor: z.enum(["manual", "evolution", "revert"]),
  role: z.string(),
  action: z.enum(["create", "update", "reset", "delete", "disable", "revert"]),
  reason: z.string(),
  before: z.string().nullable(),
  after: z.string().nullable(),
  reverted: z.boolean(),
  undoable: z.boolean(),
});

export const rolesView = z.object({
  roles: z.array(roleSchema),
  unassigned30d: z.number(),
  evolution: z.object({
    cadence: evolutionCadence,
    mode: evolutionMode,
    active: evolutionRun.nullable(),
    lastRun: evolutionRun.nullable(),
  }),
  proposals: z.array(roleProposalSchema),
  history: z.array(roleHistorySchema),
});

const roleSaveInput = z.object({
  slug: roleSlug,
  kind: roleKind.optional(),
  description: z.string().max(240).optional(),
  model: z.string().nullable().optional(),
  fallback: z.string().nullable().optional(),
  other: z.string().nullable().optional(),
  worktree: z.boolean().optional(),
  readonly: z.boolean().optional(),
  canDelegate: z.boolean().optional(),
  body: z.string().trim().min(1),
});

/** The «Узлы» screen: off, not set up yet (with the reason), or the export with what the plugin adds. */
export const nodesView = z.discriminatedUnion("state", [
  z.object({ state: z.literal("off") }),
  z.object({ state: z.literal("setup"), reason: z.string() }),
  z.object({ state: z.literal("failed"), reason: z.string() }),
  z.object({ state: z.literal("ready"), board: boardSchema }),
]);
export type NodesView = z.infer<typeof nodesView>;
const fresh = nodesView;

const revision = z.object({
  revision: z.number(),
  at: z.number(),
  scope: z.string(),
  tier: z.enum(["immediate", "digest", "pull"]),
  sources: z.array(z.string()),
  exact: z.boolean(),
});
export type SubscriptionRevision = z.infer<typeof revision>;

const tone = z.enum(["muted", "normal", "warning", "destructive"]);
/** One line of the Status section: what a feature does now, in words. */
export const statusRow = z.object({
  id: z.enum(["managers", "nodes", "collector", "jev", "sender", "files"]),
  label: z.string(),
  text: z.string(),
  tone,
  thread: z.string().nullable(),
});
export const statusView = z.object({
  rows: z.array(statusRow),
  tools: z.array(z.object({ name: z.string(), found: z.boolean() })),
});
export type StatusView = z.infer<typeof statusView>;

export const filesView = z.object({
  notice: z.string().nullable(),
  folders: z.array(folderSchema.extend({ builtIn: z.boolean(), state: z.string(), tone })),
});
export type FilesView = z.infer<typeof filesView>;

const refusal = z.object({
  ok: z.literal(false),
  field: z.enum(["name", "root", "types", "changes"]),
  message: z.string(),
});
const saved = z.discriminatedUnion("ok", [z.object({ ok: z.literal(true) }), refusal]);
export type Saved = z.infer<typeof saved>;

/** Shared by the server and the app. Subthread Columns reads `list` and writes `seen` through `pluginId: "responsibilities"`. */
export const contract = {
  ...needContract,
  list: { input: z.object({}), output: z.array(attentionRow), tags: () => ["attention"] },
  seen: { input: z.object({ threadId: z.string(), resultAt: z.number() }), output: z.null() },
  hideRecent: { input: z.object({ threadId: z.string() }), output: z.null() },
  managers: { input: z.object({}), output: z.array(z.string()), tags: () => ["managers"] },
  board: { input: z.object({}), output: nodesView, tags: () => ["board"] },
  subscriptionHistory: {
    input: z.object({ thread: z.string().regex(/^thr_[\w-]+$/), name: z.string().min(1) }),
    output: z.array(revision),
  },
  createRoot: { input: z.object({ title: z.string().trim().min(1).max(120) }), output: fresh },
  setLevel: { input: z.object({ key: name, level: levelSchema }), output: fresh },
  setRhythm: { input: z.object({ key: name, rhythm: rhythmSchema.nullable() }), output: fresh },
  keepSprout: { input: z.object({ key: name }), output: fresh },
  removeSprout: { input: z.object({ key: name }), output: fresh },
  undo: { input: z.object({ id: name, words: z.string().trim() }), output: fresh },
  thread: { input: z.object({ key: name }), output: z.object({ threadId: z.string() }) },
  assess: { input: z.object({ key: name, s: z.number().int().min(-2).max(2) }), output: fresh },
  setStrength: {
    input: z.object({ id: pair, strength: z.number().int().min(0).max(3) }),
    output: fresh,
  },
  keepTitle: { input: z.object({ key: name }), output: fresh },
  reopenDispute: { input: z.object({ id: pair }), output: fresh },
  focus: { input: z.object({ key: name, on: z.boolean() }), output: fresh },
  review: {
    input: z.object({
      focus: z.array(name).max(3),
      states: z.array(z.tuple([name, z.number().int().min(-2).max(2)])),
    }),
    output: fresh,
  },
  reviewUndo: { input: z.object({}), output: fresh },
  place: {
    input: z.object({
      key: name,
      x: z.number().min(0).max(20000),
      y: z.number().min(0).max(20000),
    }),
    output: fresh,
  },
  guide: {
    input: z.union([
      z.object({ key: name, split: z.boolean().optional() }),
      z.object({ review: reviewSchema }),
    ]),
    output: z.object({ threadId: z.string() }),
  },
  status: { input: z.object({}), output: statusView, tags: () => ["status"] },
  checkTools: { input: z.object({}), output: statusView },
  files: { input: z.object({}), output: filesView, tags: () => ["files"] },
  addFolder: { input: z.object({ name: z.string(), root: z.string() }), output: saved },
  updateFolder: {
    input: z.object({
      source: z.string(),
      enabled: z.boolean().optional(),
      root: z.string().optional(),
      types: z.string().optional(),
      changes: z.array(z.enum(CHANGES)).optional(),
      jevContext: z.enum(JEV_CONTEXT).optional(),
    }),
    output: saved,
  },
  removeFolder: { input: z.object({ source: z.string() }), output: saved },
  roles: { input: z.object({}), output: rolesView, tags: () => ["roles"] },
  saveRole: { input: roleSaveInput, output: rolesView },
  resetRole: { input: z.object({ slug: roleSlug }), output: rolesView },
  deleteRole: { input: z.object({ slug: roleSlug }), output: rolesView },
  setRoleEvolution: {
    input: z.object({
      cadence: evolutionCadence.optional(),
      mode: evolutionMode.optional(),
    }),
    output: rolesView,
  },
  runRoleEvolution: {
    input: z.object({ note: z.string().max(1000).optional() }),
    output: z.object({
      alreadyRunning: z.boolean(),
      runId: z.string(),
      threadId: z.string(),
      view: rolesView,
    }),
  },
  applyRoleProposal: { input: z.object({ id: z.string().min(1) }), output: rolesView },
  dismissRoleProposal: { input: z.object({ id: z.string().min(1) }), output: rolesView },
  revertRoleChange: { input: z.object({ id: z.string().min(1) }), output: rolesView },
};
