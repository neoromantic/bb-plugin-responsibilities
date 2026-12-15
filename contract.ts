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
export const ROLE_SLUG = /^[a-z][a-z0-9-]{0,31}$/;
export const ROLE_MODEL = /^[^/\s]+\/[^/\s]+(\/[^/\s]+)?$/;
export const ROLE_FIELDS = [
  "description",
  "model",
  "fallback",
  "other",
  "worktree",
  "readonly",
  "canDelegate",
  "text",
] as const;
export type RoleFieldKey = (typeof ROLE_FIELDS)[number];

const slug = z.string().regex(ROLE_SLUG);
const model = z.string().regex(ROLE_MODEL).nullable();
const roleOrigin = z.enum(["starter", "modified", "custom", "disabled"]);
const roleKind = z.enum(["executor", "system"]);
const evolutionCadence = z.enum(["off", "daily", "weekly"]);
const evolutionMode = z.enum(["propose", "apply"]);

export const roleFieldsSchema = z.object({
  description: z.string(),
  model,
  fallback: model,
  other: model,
  worktree: z.boolean(),
  readonly: z.boolean(),
  canDelegate: z.boolean(),
  text: z.string(),
});
export type RoleFields = z.infer<typeof roleFieldsSchema>;

const roleSchema = roleFieldsSchema.extend({
  slug,
  kind: roleKind,
  origin: roleOrigin,
  revision: z.number(),
  starter: roleFieldsSchema.nullable(),
  runs30: z.number(),
  overrides30: z.number(),
  changes: z.number(),
});
export type Role = z.infer<typeof roleSchema>;

const roleProposalSchema = z.object({
  id: z.string(),
  at: z.number(),
  action: z.enum(["create", "update", "delete", "disable"]),
  slug,
  reason: z.string(),
  threads: z.array(
    z.object({ id: z.string().regex(/^thr_[\w-]+$/), title: z.string().nullable() }),
  ),
  after: roleFieldsSchema.nullable(),
  changedAfter: z.number().nullable(),
  blocked: z.enum(["exists", "missing"]).nullable(),
});
export type RoleProposal = z.infer<typeof roleProposalSchema>;

export const rolesView = z.object({
  roles: z.array(roleSchema),
  unassigned30: z.number(),
  models: z.array(z.string()),
  review: z.object({
    schedule: evolutionCadence,
    mode: evolutionMode,
    nextAt: z.number().nullable(),
    running: z
      .object({ threadId: z.string(), startedAt: z.number(), focus: z.string().nullable() })
      .nullable(),
    last: z
      .object({
        at: z.number(),
        threadId: z.string().nullable(),
        outcome: z.enum(["proposed", "applied", "nothing", "failed"]),
        count: z.number(),
        summary: z.string(),
      })
      .nullable(),
    appliedToday: z.number(),
  }),
  proposals: z.array(roleProposalSchema),
});
export type RolesView = z.infer<typeof rolesView>;

export const roleChangeSchema = z.object({
  id: z.string(),
  at: z.number(),
  slug,
  source: z.enum(["manual", "review", "rollback"]),
  action: z.enum(["create", "update", "reset", "disable", "restore", "delete"]),
  fields: z.array(z.enum(ROLE_FIELDS)),
  reason: z.string().nullable(),
  threadId: z.string().nullable(),
  of: z.object({ id: z.string(), at: z.number() }).nullable(),
  undone: z.boolean(),
  later: z.number(),
});
export type RoleChange = z.infer<typeof roleChangeSchema>;

export const roleHistoryView = z.object({
  entries: z.array(roleChangeSchema),
  more: z.boolean(),
});
export type RoleHistoryView = z.infer<typeof roleHistoryView>;

export const roleSnapshotDiff = z.object({
  before: roleFieldsSchema.nullable(),
  after: roleFieldsSchema.nullable(),
});
export type RoleSnapshotDiff = z.infer<typeof roleSnapshotDiff>;

const roleRefusalCode = z.enum([
  "empty",
  "format",
  "long",
  "taken",
  "system",
  "disabled-starter",
  "same-provider",
  "conflict",
  "gone",
  "blocked",
  "undone",
]);
export type RoleRefusalCode = z.infer<typeof roleRefusalCode>;

const roleDone = z.object({
  ok: z.literal(true),
  change: z.string().nullable(),
  revision: z.number().nullable(),
});
const roleRefused = z.object({
  ok: z.literal(false),
  code: roleRefusalCode,
  field: z.enum(["slug", ...ROLE_FIELDS]).nullable(),
});
export const roleResult = z.discriminatedUnion("ok", [roleDone, roleRefused]);
export type RoleResult = z.infer<typeof roleResult>;

const base = z.number().nullable();
const roleSaveInput = z.object({
  slug: z.string(),
  base,
  description: z.string(),
  model: z.string().nullable(),
  fallback: z.string().nullable(),
  other: z.string().nullable(),
  worktree: z.boolean(),
  readonly: z.boolean(),
  canDelegate: z.boolean(),
  text: z.string(),
});
export type RoleSaveInput = z.infer<typeof roleSaveInput>;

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
  roleHistory: {
    input: z.object({ slug: slug.optional(), before: z.number().optional() }),
    output: roleHistoryView,
    tags: () => ["roles"],
  },
  roleChange: { input: z.object({ id: z.string().min(1) }), output: roleSnapshotDiff },
  saveRole: { input: roleSaveInput, output: roleResult },
  resetRole: { input: z.object({ slug, base }), output: roleResult },
  disableRole: { input: z.object({ slug }), output: roleResult },
  enableRole: { input: z.object({ slug }), output: roleResult },
  removeRole: { input: z.object({ slug, base }), output: roleResult },
  setRoleReview: {
    input: z.object({
      schedule: evolutionCadence.optional(),
      mode: evolutionMode.optional(),
    }),
    output: roleResult,
  },
  startRoleReview: {
    input: z.object({ focus: z.string().trim().max(200) }),
    output: z.object({ threadId: z.string(), already: z.boolean() }),
  },
  applyProposal: { input: z.object({ id: z.string().min(1), base }), output: roleResult },
  rejectProposal: { input: z.object({ id: z.string().min(1) }), output: roleResult },
  reopenProposal: { input: z.object({ id: z.string().min(1) }), output: roleResult },
  rollbackRole: { input: z.object({ id: z.string().min(1), base }), output: roleResult },
};
