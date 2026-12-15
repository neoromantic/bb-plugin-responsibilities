import { clock, days, sameDay } from "./board";
import {
  ROLE_FIELDS,
  ROLE_MODEL,
  ROLE_SLUG,
  type Role,
  type RoleFieldKey,
  type RoleFields,
  type RoleHistoryView,
  type RoleRefusalCode,
  type RoleResult,
  type RoleSaveInput,
  type RoleSnapshotDiff,
  type RolesView,
} from "./contract";

export type RolesQuery = {
  data: RolesView | undefined;
  error: Error | null;
  refetch(): void;
};

export type RoleActions = {
  go(path: string, replace?: boolean): void;
  openThread(threadId: string): void;
  roleHistory(input?: { slug?: string; before?: number }): Promise<RoleHistoryView>;
  roleChange(id: string): Promise<RoleSnapshotDiff>;
  saveRole(input: RoleSaveInput): Promise<RoleResult>;
  resetRole(slug: string, base: number | null): Promise<RoleResult>;
  disableRole(slug: string): Promise<RoleResult>;
  enableRole(slug: string): Promise<RoleResult>;
  removeRole(slug: string, base: number | null): Promise<RoleResult>;
  setRoleReview(input: {
    schedule?: RolesView["review"]["schedule"];
    mode?: RolesView["review"]["mode"];
  }): Promise<RoleResult>;
  startRoleReview(focus: string): Promise<{ threadId: string; already: boolean }>;
  applyProposal(id: string, base: number | null): Promise<RoleResult>;
  rejectProposal(id: string): Promise<RoleResult>;
  reopenProposal(id: string): Promise<RoleResult>;
  rollbackRole(id: string, base: number | null): Promise<RoleResult>;
};

export type NotifyFn = (
  text: string,
  action?: { label: string; onClick: () => void | Promise<void> },
) => void;

export const NEW_DRAFT_KEY = "+new";

export const ORIGIN = {
  starter: { label: "Стартовая", cls: "o-starter" },
  modified: { label: "Изменена", cls: "o-modified" },
  custom: { label: "Своя", cls: "o-custom" },
  disabled: { label: "Отключена", cls: "o-disabled" },
} as const;

export const ACTION = {
  create: { label: "Создать", cls: "a-create", done: "создана" },
  update: { label: "Обновить", cls: "a-update", done: "обновлена" },
  delete: { label: "Удалить", cls: "a-delete", done: "удалена" },
  disable: { label: "Отключить", cls: "a-disable", done: "отключена" },
} as const;

export const CHANGE = {
  create: "создана",
  update: "изменена",
  reset: "сброшена к стартовой",
  disable: "отключена",
  restore: "возвращена",
  delete: "удалена",
} as const;

export const SOURCE = {
  manual: "вручную",
  review: "пересмотр",
  rollback: "откат",
} as const;

export const FIELD: Record<RoleFieldKey, { title: string; lower: string }> = {
  description: { title: "Описание", lower: "описание" },
  model: { title: "Модель", lower: "модель" },
  fallback: { title: "Запасная модель", lower: "запасная модель" },
  other: { title: "Модель другого провайдера", lower: "модель другого провайдера" },
  worktree: { title: "Своя ветка Git", lower: "своя ветка Git" },
  readonly: { title: "Только чтение", lower: "только чтение" },
  canDelegate: { title: "Запускает подтреды", lower: "подтреды" },
  text: { title: "Инструкция", lower: "инструкция" },
};

export const FLAG_INFO = [
  {
    field: "worktree" as const,
    key: "worktree",
    title: "Своя ветка Git",
    help: "Работает в отдельной ветке проекта: правки не задевают основную папку.",
  },
  {
    field: "readonly" as const,
    key: "readonly",
    title: "Только чтение",
    help: "Читает и сообщает, ничего не меняет.",
  },
  {
    field: "canDelegate" as const,
    key: "can_delegate",
    title: "Запускает подтреды",
    help: "Может отдавать части задачи другим исполнителям и получает правила children.md.",
  },
] as const;

const DAY_MS = 86_400_000;
const drafts = new Map<string, RoleFields>();

/** Reads an unsaved form draft for `+new` or a role slug. */
export const getDraft = (key: string) => drafts.get(key) ?? null;

/** Saves an unsaved form draft for `+new` or a role slug. */
export const setDraft = (key: string, value: RoleFields) => {
  drafts.set(key, value);
};

/** Deletes an unsaved form draft and returns what was stored for undo. */
export const deleteDraft = (key: string) => {
  const prev = drafts.get(key) ?? null;
  drafts.delete(key);
  return prev;
};

/** Reports whether an unsaved draft exists for `+new` or a role slug. */
export const hasDraft = (key: string) => drafts.has(key);

/** Parses `provider/model[/effort]` for live display under model fields. */
export function parseModelParts(raw: string) {
  const trimmed = raw.trim();
  if (!ROLE_MODEL.test(trimmed)) return null;
  const [provider, model, effort] = trimmed.split("/");
  if (!provider || !model) return null;
  return { provider, model, effort: effort ?? null };
}

/** Formats all changed fields between two role snapshots in display order. */
export function changedFields(before: RoleFields, after: RoleFields) {
  return ROLE_FIELDS.filter((key) => before[key] !== after[key]);
}

/** Validates a role slug for creation against length, character rules and existing roles. */
export function slugError(raw: string, roles: readonly Role[], isNew: boolean) {
  if (!isNew) return null;
  const value = raw.trim();
  if (!value) return { code: "empty" as const, text: "Дай роли имя.", link: null };
  if (value.length > 32) {
    return {
      code: "long" as const,
      text: `Имя не длиннее 32 символов, сейчас ${value.length}.`,
      link: null,
    };
  }
  if (!ROLE_SLUG.test(value)) {
    return {
      code: "format" as const,
      text: "Только строчные латинские буквы, цифры и дефис; первая — буква. Например: researcher-deep",
      link: null,
    };
  }
  const existing = roles.find((item) => item.slug === value);
  if (existing) {
    if (existing.kind === "system") {
      return {
        code: "system" as const,
        text: `Имя «${value}» занято системной ролью.`,
        link: null,
      };
    }
    if (existing.origin === "disabled") {
      return {
        code: "disabled-starter" as const,
        text: "Так называется отключённая стартовая роль.",
        link: "enable" as const,
      };
    }
    return { code: "taken" as const, text: `Роль «${value}» уже есть.`, link: "open" as const };
  }
  return null;
}

/** Validates the required single-line role description (1–160 chars). */
export function descriptionError(raw: string) {
  const value = raw.trim();
  if (!value) return "Опиши роль одной строкой: по ней выбирают, кому отдать задачу.";
  if (value.length > 160) return `Описание не длиннее 160 символов, сейчас ${value.length}.`;
  return null;
}

/** Validates optional `provider/model[/effort]` syntax. */
export function modelError(raw: string) {
  const value = raw.trim();
  if (!value) return null;
  if (!ROLE_MODEL.test(value)) {
    return "Нужен вид provider/model или provider/model/effort, без пробелов. Например: claude-code/claude-opus-5-5/high";
  }
  return null;
}

/** Validates the cross-provider `other` model field against format and primary provider collision. */
export function otherModelError(otherRaw: string, modelRaw: string) {
  const syntax = modelError(otherRaw);
  if (syntax) return syntax;
  const other = parseModelParts(otherRaw);
  const main = parseModelParts(modelRaw);
  if (other && main && other.provider === main.provider) {
    return `Нужен другой провайдер: основная модель уже на ${main.provider}.`;
  }
  return null;
}

/** Maps a server refusal code and field into the Russian message shown to the user. */
export function refusalText(
  code: RoleRefusalCode,
  field: "slug" | RoleFieldKey | null,
  context: { slug?: string; length?: number; mainProvider?: string | null } = {},
) {
  if (field === "slug") {
    if (code === "empty") return "Дай роли имя.";
    if (code === "long")
      return `Имя не длиннее 32 символов${context.length ? `, сейчас ${context.length}` : ""}.`;
    if (code === "format")
      return "Только строчные латинские буквы, цифры и дефис; первая — буква. Например: researcher-deep";
    if (code === "system") return `Имя «${context.slug ?? ""}» занято системной ролью.`;
    if (code === "disabled-starter") return "Так называется отключённая стартовая роль.";
    if (code === "taken") return `Роль «${context.slug ?? ""}» уже есть.`;
  }
  if (field === "description") {
    if (code === "empty") return "Опиши роль одной строкой: по ней выбирают, кому отдать задачу.";
    if (code === "long")
      return `Описание не длиннее 160 символов${context.length ? `, сейчас ${context.length}` : ""}.`;
  }
  if (field === "other" && code === "same-provider") {
    return `Нужен другой провайдер: основная модель уже на ${context.mainProvider ?? "том же провайдере"}.`;
  }
  if ((field === "model" || field === "fallback" || field === "other") && code === "format") {
    return "Нужен вид provider/model или provider/model/effort, без пробелов. Например: claude-code/claude-opus-5-5/high";
  }
  if (code === "conflict") return "Роль изменилась, пока форма была открыта.";
  if (code === "gone") return "Роли больше нет.";
  if (code === "system") return "Системную роль нельзя отключить или удалить.";
  if (code === "blocked") return "Действие сейчас недоступно для этой роли.";
  if (code === "undone") return "Эта запись уже откачена.";
  return "Не удалось сохранить изменение.";
}

/** Formats epoch ms as «сегодня, 09:14», «вчера, 18:30», or «12 декабря, 09:14». */
export function formatDayTime(ms: number, now: number) {
  if (sameDay(ms, now)) return `сегодня, ${clock.format(ms)}`;
  if (sameDay(ms, now - DAY_MS)) return `вчера, ${clock.format(ms)}`;
  return `${days.format(ms)}, ${clock.format(ms)}`;
}

/** Formats a day header as «Сегодня», «Вчера», or «12 декабря». */
export function formatHistoryDay(ms: number, now: number) {
  if (sameDay(ms, now)) return "Сегодня";
  if (sameDay(ms, now - DAY_MS)) return "Вчера";
  return days.format(ms);
}

/** Formats next scheduled review timestamp for review hints and empty states. */
export function formatNextReview(ms: number, now: number) {
  if (sameDay(ms, now)) return `сегодня, около ${clock.format(ms)}`;
  if (sameDay(ms, now + DAY_MS)) return `завтра, около ${clock.format(ms)}`;
  return `${days.format(ms)}, около ${clock.format(ms)}`;
}
