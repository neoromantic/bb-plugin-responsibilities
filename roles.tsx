import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { counted } from "./board";
import type { Role, RoleFieldKey, RoleFields, RoleProposal } from "./contract";
import type { Threads } from "./duties";
import { ModelId, RoleDiff } from "./role-diff";
import {
  changedFields,
  deleteDraft,
  descriptionError,
  FIELD,
  FLAG_INFO,
  getDraft,
  hasDraft,
  modelError,
  NEW_DRAFT_KEY,
  ORIGIN,
  otherModelError,
  parseModelParts,
  refusalText,
  setDraft,
  slugError,
  type NotifyFn,
  type RoleActions,
  type RolesQuery,
} from "./role-labels";
import { HistoryTab, ReviewTab } from "./roles-review";
import { Failure, Head, I, message, useRun, type Route } from "./screen";

type RolesRoute = Extract<Route, { page: "roles" }>;
type ToastState = {
  seq: number;
  text: string;
  action?: { label: string; onClick: () => void | Promise<void> };
};
type FormState = RoleFields & { slug: string };

const CLOSED_GROUPS_KEY = "responsibilities.roles.closedGroups";

function readClosedGroups() {
  try {
    const raw = globalThis.localStorage?.getItem(CLOSED_GROUPS_KEY);
    if (!raw) return new Set(["system"]);
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((item): item is string => typeof item === "string"));
    }
  } catch {}
  return new Set(["system"]);
}

function writeClosedGroups(groups: ReadonlySet<string>) {
  try {
    globalThis.localStorage?.setItem(CLOSED_GROUPS_KEY, JSON.stringify([...groups]));
  } catch {}
}

function emptyFormState() {
  return {
    slug: "",
    description: "",
    model: null,
    fallback: null,
    other: null,
    worktree: false,
    readonly: false,
    canDelegate: false,
    text: "",
  } satisfies FormState;
}

function roleToForm(role: Role) {
  return {
    slug: role.slug,
    description: role.description,
    model: role.model,
    fallback: role.fallback,
    other: role.other,
    worktree: role.worktree,
    readonly: role.readonly,
    canDelegate: role.canDelegate,
    text: role.text,
  } satisfies FormState;
}

function roleSearchText(role: Role) {
  const flags = FLAG_INFO.filter((item) => role[item.field]).map((item) => item.key);
  return [
    role.slug,
    role.description,
    role.model ?? "",
    role.fallback ?? "",
    role.other ?? "",
    ORIGIN[role.origin].label,
    ...flags,
  ]
    .join(" ")
    .toLocaleLowerCase("ru");
}

function Confirm({
  questionId,
  question,
  consequence,
  confirmLabel,
  busy,
  onCancel,
  onConfirm,
  cancelRef,
  triggerRef,
}: {
  questionId: string;
  question: string;
  consequence: ReactNode;
  confirmLabel: string;
  busy: boolean;
  onCancel(): void;
  onConfirm(): void;
  cancelRef: React.RefObject<HTMLButtonElement | null>;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
}) {
  useEffect(() => {
    cancelRef.current?.focus();
  }, [cancelRef]);

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape bubbles here from the buttons of the question, and Cancel does the same
    <div
      className="rl-confirm"
      role="group"
      aria-labelledby={questionId}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
        requestAnimationFrame(() => triggerRef.current?.focus());
      }}
    >
      <b id={questionId}>{question}</b>
      <p>{consequence}</p>
      <div className="rl-acts">
        <button
          ref={cancelRef}
          type="button"
          className="btn sm"
          disabled={busy}
          onClick={() => {
            onCancel();
            requestAnimationFrame(() => triggerRef.current?.focus());
          }}
        >
          Отмена
        </button>
        <button type="button" className="btn sm bad long" disabled={busy} onClick={onConfirm}>
          {busy ? "Удаляю…" : confirmLabel}
        </button>
      </div>
    </div>
  );
}

function RoleRow({
  role,
  current,
  hasProposal,
  hasRoleDraft,
  buttonRef,
  onSelect,
  onRestore,
}: {
  role: Role;
  current: boolean;
  hasProposal: boolean;
  hasRoleDraft: boolean;
  buttonRef(el: HTMLButtonElement | null): void;
  onSelect(): void;
  onRestore(): void;
}) {
  const originMeta = ORIGIN[role.origin];
  const disabled = role.origin === "disabled";
  const flags =
    role.kind === "executor" && !disabled ? FLAG_INFO.filter((item) => role[item.field]) : [];
  const runsText =
    role.runs30 > 0
      ? `${counted(role.runs30, "запуск", "запуска", "запусков")}${role.overrides30 > 0 ? ` · ${role.overrides30} с другой моделью` : ""}`
      : "не запускали";

  return (
    <li className={`rl-item${current ? " cur" : ""}${disabled ? " off" : ""}`}>
      <button
        ref={buttonRef}
        type="button"
        className="rl-open"
        aria-current={current ? "true" : undefined}
        onClick={onSelect}
      >
        <span className="rl-top">
          <span className="rl-name">{role.slug}</span>
          <span className={`chip ${originMeta.cls}`}>{originMeta.label}</span>
        </span>
        <span className="rl-mid">
          <ModelId value={role.model} />
        </span>
        {!disabled && (
          <span className="rl-meta">
            {flags.map((item) => (
              <span key={item.key} className="rl-flag" title={item.title}>
                {item.key}
              </span>
            ))}
            <span>{runsText}</span>
            {hasProposal && <span className="rl-mark">есть предложение</span>}
            {hasRoleDraft && <span className="rl-mark">черновик</span>}
          </span>
        )}
      </button>
      {disabled && (
        <button
          type="button"
          className="btn sm"
          aria-label={`Вернуть роль ${role.slug}`}
          onClick={onRestore}
        >
          Вернуть
        </button>
      )}
    </li>
  );
}

function RoleZone({
  role,
  onDeleted,
  actions,
  notify,
}: {
  role: Role;
  onDeleted(): void;
  actions: RoleActions;
  notify: NotifyFn;
}) {
  const [confirming, setConfirming] = useState(false);
  const { busy, error, run } = useRun();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  if (role.kind === "system" || role.origin === "disabled") return null;

  const undoByRollback = async (changeId: string, rev: number | null) => {
    const res = await actions.rollbackRole(changeId, rev);
    if (!res.ok && (res.code === "conflict" || res.code === "gone")) {
      notify("Не отменено: роль уже изменилась.", {
        label: "История",
        onClick: () => actions.go("roles/history"),
      });
    }
  };

  if (role.origin === "custom") {
    return (
      <div className="rl-zone">
        {confirming ? (
          <Confirm
            questionId={`rl-del-q-${role.slug}`}
            question={`Удалить роль «${role.slug}»?`}
            consequence={
              <>
                Менеджеры больше не смогут запускать задачи с <code>--as {role.slug}</code>. Уже
                идущие задачи доработают.
                {role.runs30 > 0
                  ? ` За 30 дней её запускали ${counted(role.runs30, "раз", "раза", "раз")}.`
                  : ""}{" "}
                Вернуть роль можно из истории.
              </>
            }
            confirmLabel={`Удалить роль «${role.slug}»`}
            busy={busy}
            onCancel={() => setConfirming(false)}
            onConfirm={() => {
              void run(async () => {
                const res = await actions.removeRole(role.slug, role.revision);
                if (!res.ok) throw new Error(refusalText(res.code, res.field, { slug: role.slug }));
                deleteDraft(role.slug);
                onDeleted();
                const changeId = res.change;
                notify(
                  `Роль «${role.slug}» удалена.`,
                  changeId
                    ? {
                        label: "Вернуть",
                        onClick: () => void undoByRollback(changeId, res.revision),
                      }
                    : undefined,
                );
              });
            }}
            cancelRef={cancelRef}
            triggerRef={triggerRef}
          />
        ) : (
          <>
            <button
              ref={triggerRef}
              type="button"
              className="btn sm bad"
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              Удалить роль…
            </button>
            <p>Своя роль удаляется целиком. Вернуть можно из истории.</p>
          </>
        )}
        <Failure error={error} />
      </div>
    );
  }

  return (
    <div className="rl-zone">
      <button
        type="button"
        className="btn sm"
        disabled={busy}
        onClick={() => {
          void run(async () => {
            const res = await actions.disableRole(role.slug);
            if (!res.ok) throw new Error(refusalText(res.code, res.field, { slug: role.slug }));
            const changeId = res.change;
            notify(
              `Роль «${role.slug}» отключена.`,
              changeId
                ? {
                    label: "Вернуть",
                    onClick: () => void undoByRollback(changeId, res.revision),
                  }
                : undefined,
            );
          });
        }}
      >
        Отключить роль
      </button>
      <p>Менеджеры перестанут её выбирать. Вернуть — одним нажатием в группе «Отключённые».</p>
      <Failure error={error} />
    </div>
  );
}

function RoleView({
  role,
  proposal,
  backRef,
  editBtnRef,
  onBack,
  onDeleted,
  onDraftChange,
  onRestored,
  actions,
  notify,
}: {
  role: Role;
  proposal: RoleProposal | undefined;
  backRef: React.RefObject<HTMLButtonElement | null>;
  editBtnRef: React.RefObject<HTMLButtonElement | null>;
  onBack(): void;
  onDeleted(): void;
  onDraftChange(): void;
  onRestored(slug: string): void;
  actions: RoleActions;
  notify: NotifyFn;
}) {
  const [compare, setCompare] = useState(false);
  const { busy, error, run } = useRun();
  const originMeta = ORIGIN[role.origin];
  const flags = role.kind === "executor" ? FLAG_INFO.filter((item) => role[item.field]) : [];
  const starterDiffs =
    role.origin === "modified" && role.starter ? changedFields(role.starter, role) : [];
  const hasRoleDraft = hasDraft(role.slug);

  const proposalSummary = proposal
    ? proposal.action === "update" && proposal.after
      ? `Обновить: ${
          changedFields(role, proposal.after)
            .map((f) => FIELD[f].lower)
            .join(", ") || "роль"
        }.`
      : proposal.action === "disable"
        ? "Отключить роль."
        : "Удалить роль."
    : "";

  const runsLabel =
    role.runs30 > 0
      ? `${counted(role.runs30, "запуск", "запуска", "запусков")}${role.overrides30 > 0 ? ` · в ${role.overrides30} модель заменили через --model` : ""}`
      : "Не запускали";

  const undoByRollback = async (changeId: string, rev: number | null) => {
    const res = await actions.rollbackRole(changeId, rev);
    if (!res.ok && (res.code === "conflict" || res.code === "gone")) {
      notify("Не отменено: роль уже изменилась.", {
        label: "История",
        onClick: () => actions.go("roles/history"),
      });
    }
  };

  return (
    <div className="rl-body">
      <button ref={backRef} className="monitor-back btn sm" type="button" onClick={onBack}>
        ← Роли
      </button>
      <header className="task-heading">
        <h2>{role.slug}</h2>
        <div className="rl-acts">
          <button
            ref={editBtnRef}
            type="button"
            className="btn sm"
            onClick={() => actions.go(`roles/catalog/${role.slug}/edit`)}
          >
            Изменить
          </button>
        </div>
      </header>
      <div className="rl-kind">
        <span className={`chip ${originMeta.cls}`}>{originMeta.label}</span>
        <span>{role.kind === "system" ? "системная роль" : "исполнитель"}</span>
      </div>
      <p className="rl-desc">{role.description}</p>

      {hasRoleDraft && (
        <div className="banner sleep">
          <div className="bt">
            <b>Есть несохранённые правки.</b>
          </div>
          <button
            type="button"
            className="btn sm"
            onClick={() => actions.go(`roles/catalog/${role.slug}/edit`)}
          >
            Продолжить
          </button>
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              const snapshot = deleteDraft(role.slug);
              onDraftChange();
              notify(
                "Правки отброшены.",
                snapshot
                  ? {
                      label: "Вернуть",
                      onClick: () => {
                        setDraft(role.slug, snapshot);
                        onDraftChange();
                      },
                    }
                  : undefined,
              );
            }}
          >
            Отбросить
          </button>
        </div>
      )}

      {proposal && (
        <div className="banner sleep">
          <div className="bt">
            <b>Есть предложение пересмотра.</b> {proposalSummary}
          </div>
          <button
            type="button"
            className="btn sm"
            onClick={() => actions.go(`roles/review/${proposal.id}`)}
          >
            Открыть предложение
          </button>
        </div>
      )}

      {role.origin === "modified" && role.starter && (
        <div className="banner sleep">
          <div className="bt">
            <b>Изменена.</b> От стартовой отличаются:{" "}
            {starterDiffs.map((f) => FIELD[f].lower).join(", ") || "оформление"}.
          </div>
          <button
            type="button"
            className="btn sm"
            aria-expanded={compare}
            onClick={() => setCompare(!compare)}
          >
            {compare ? "Скрыть сравнение" : "Сравнить со стартовой"}
          </button>
          <button
            type="button"
            className="btn sm"
            disabled={busy}
            onClick={() => {
              void run(async () => {
                const res = await actions.resetRole(role.slug, role.revision);
                if (!res.ok) throw new Error(refusalText(res.code, res.field, { slug: role.slug }));
                const changeId = res.change;
                notify(
                  `Роль «${role.slug}» сброшена к стартовой.`,
                  changeId
                    ? {
                        label: "Отменить",
                        onClick: () => void undoByRollback(changeId, res.revision),
                      }
                    : undefined,
                );
              });
            }}
          >
            Сбросить к стартовой
          </button>
        </div>
      )}

      {role.origin === "disabled" && (
        <div className="banner sleep">
          <div className="bt">
            <b>Отключена.</b> Менеджеры не видят эту роль и не могут её выбрать.
          </div>
          <button
            type="button"
            className="btn sm"
            disabled={busy}
            onClick={() => {
              void run(async () => {
                const res = await actions.enableRole(role.slug);
                if (!res.ok) throw new Error(refusalText(res.code, res.field, { slug: role.slug }));
                onRestored(role.slug);
                const changeId = res.change;
                notify(
                  `Роль «${role.slug}» возвращена.`,
                  changeId
                    ? {
                        label: "Отменить",
                        onClick: () => void undoByRollback(changeId, res.revision),
                      }
                    : undefined,
                );
              });
            }}
          >
            Вернуть
          </button>
        </div>
      )}

      {role.kind === "system" && (
        <div className="banner sleep">
          <div className="bt">
            <b>Системная роль.</b> Её запускает сам плагин; отключить или удалить её нельзя.
          </div>
        </div>
      )}

      <Failure error={error} />

      {compare && role.starter && (
        <>
          <h3 className="monitor-section">Стартовая → сейчас</h3>
          <RoleDiff before={role.starter} after={role} />
        </>
      )}

      <dl className="interest-facts source-facts">
        <div>
          <dt>Модель</dt>
          <dd>
            <span className="rl-mid">
              <ModelId value={role.model} />
            </span>
          </dd>
        </div>
        {role.fallback && (
          <div>
            <dt>Запасная модель</dt>
            <dd>
              <span className="rl-mid">
                <ModelId value={role.fallback} />
              </span>
            </dd>
          </div>
        )}
        {role.other && (
          <div>
            <dt>Модель другого провайдера</dt>
            <dd>
              <span className="rl-mid">
                <ModelId value={role.other} />
              </span>
            </dd>
          </div>
        )}
        {role.kind === "executor" && (
          <div>
            <dt>Флаги</dt>
            <dd>
              {flags.length
                ? flags.map((item) => (
                    <span key={item.key}>
                      {item.title} <span className="rl-flag">{item.key}</span>
                    </span>
                  ))
                : "Все выключены"}
            </dd>
          </div>
        )}
        <div>
          <dt>За 30 дней</dt>
          <dd>{runsLabel}</dd>
        </div>
      </dl>

      <h3 className="monitor-section">Инструкция</h3>
      <div className="rl-text">
        {role.text ? (
          role.text
        ) : (
          <span style={{ color: "var(--mut)" }}>
            Инструкции нет: роль задаёт только модель и флаги.
          </span>
        )}
      </div>

      {role.changes > 0 && (
        <p style={{ marginTop: 12 }}>
          <button
            type="button"
            className="monitor-link"
            onClick={() => actions.go(`roles/history/${role.slug}`)}
          >
            История роли · {counted(role.changes, "изменение", "изменения", "изменений")} {I.chev}
          </button>
        </p>
      )}

      <RoleZone role={role} onDeleted={onDeleted} actions={actions} notify={notify} />
    </div>
  );
}

function FlagSwitch({
  id,
  title,
  code,
  help,
  checked,
  onChange,
}: {
  id: string;
  title: string;
  code: string;
  help: string;
  checked: boolean;
  onChange(next: boolean): void;
}) {
  const helpId = `${id}-help`;
  return (
    <div className="rl-sw-row">
      <label htmlFor={id}>
        <b>
          {title} <code>{code}</code>
        </b>
        <small id={helpId}>{help}</small>
      </label>
      <button
        id={id}
        type="button"
        className="rl-sw"
        role="switch"
        aria-checked={checked}
        aria-describedby={helpId}
        onClick={() => onChange(!checked)}
      />
    </div>
  );
}

function ModelHint({ value }: { value: string | null }) {
  const parsed = value ? parseModelParts(value) : null;
  if (!parsed) return null;
  return (
    <p className="rl-help">
      Провайдер: {parsed.provider} · модель: {parsed.model} · усилие:{" "}
      {parsed.effort ?? "по умолчанию"}
    </p>
  );
}

function RoleForm({
  roles,
  models,
  existing,
  isNew,
  goneMessage,
  clearGoneMessage,
  onGone,
  onDraftChange,
  onSaved,
  onBack,
  actions,
  notify,
}: {
  roles: readonly Role[];
  models: readonly string[];
  existing: Role | null;
  isNew: boolean;
  goneMessage: boolean;
  clearGoneMessage(): void;
  onGone(slug: string): void;
  onDraftChange(): void;
  onSaved(slug: string, created: boolean): void;
  onBack(): void;
  actions: RoleActions;
  notify: NotifyFn;
}) {
  const draftKey = isNew ? NEW_DRAFT_KEY : existing!.slug;
  const baseRevision = useRef<number | null>(isNew ? null : existing!.revision);
  const [hadNewDraftOnOpen] = useState(() => isNew && hasDraft(NEW_DRAFT_KEY));
  const [values, setValues] = useState<FormState>(() => {
    const savedDraft = getDraft(draftKey);
    if (savedDraft) {
      return {
        ...savedDraft,
        slug: isNew ? ((savedDraft as FormState).slug ?? "") : existing!.slug,
      };
    }
    return isNew ? emptyFormState() : roleToForm(existing!);
  });
  const [attempted, setAttempted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Partial<Record<"slug" | RoleFieldKey, string>>>(
    {},
  );
  const [conflict, setConflict] = useState(false);
  const [moreOpen, setMoreOpen] = useState(Boolean(values.fallback || values.other));
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const slugInputRef = useRef<HTMLInputElement>(null);
  const descInputRef = useRef<HTMLInputElement>(null);
  const modelInputRef = useRef<HTMLInputElement>(null);
  const fallbackInputRef = useRef<HTMLInputElement>(null);
  const otherInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const target = isNew ? slugInputRef.current : descInputRef.current;
    target?.focus();
  }, [isNew, existing?.slug]);

  const isSystem = !isNew && existing?.kind === "system";

  const update = (patch: Partial<FormState>) => {
    clearGoneMessage();
    setConflict(false);
    setSubmitError(null);
    setValues((cur) => {
      const next = { ...cur, ...patch };
      setDraft(draftKey, next);
      return next;
    });
    for (const key of Object.keys(patch) as ("slug" | RoleFieldKey)[]) {
      if (serverErrors[key]) {
        setServerErrors((cur) => {
          const copy = { ...cur };
          delete copy[key];
          return copy;
        });
      }
    }
    onDraftChange();
  };

  const slugValidation = attempted ? slugError(values.slug, roles, isNew) : null;
  const descErrText = attempted
    ? (descriptionError(values.description) ?? serverErrors.description ?? null)
    : (serverErrors.description ?? null);
  const modelErrText = attempted
    ? (modelError(values.model ?? "") ?? serverErrors.model ?? null)
    : (serverErrors.model ?? null);
  const fallbackErrText =
    !isSystem && attempted
      ? (modelError(values.fallback ?? "") ?? serverErrors.fallback ?? null)
      : (serverErrors.fallback ?? null);
  const otherErrText =
    !isSystem && attempted
      ? (otherModelError(values.other ?? "", values.model ?? "") ?? serverErrors.other ?? null)
      : (serverErrors.other ?? null);
  const slugErrText = slugValidation?.text ?? serverErrors.slug ?? null;

  const submitWithBase = async (revisionToUse: number | null) => {
    if (saving) return;
    setAttempted(true);
    setSubmitError(null);

    const slugErr = slugError(values.slug, roles, isNew);
    const descErr = descriptionError(values.description);
    const modErr = modelError(values.model ?? "");
    const fallErr = isSystem ? null : modelError(values.fallback ?? "");
    const othErr = isSystem ? null : otherModelError(values.other ?? "", values.model ?? "");

    if (slugErr || descErr || modErr || fallErr || othErr) {
      if (fallErr || othErr) setMoreOpen(true);
      if (slugErr) slugInputRef.current?.focus();
      else if (descErr) descInputRef.current?.focus();
      else if (modErr) modelInputRef.current?.focus();
      else if (fallErr) setTimeout(() => fallbackInputRef.current?.focus(), 0);
      else if (othErr) setTimeout(() => otherInputRef.current?.focus(), 0);
      return;
    }

    const payloadFields: RoleFields = {
      description: values.description.trim(),
      model: values.model?.trim() || null,
      fallback: isSystem ? null : values.fallback?.trim() || null,
      other: isSystem ? null : values.other?.trim() || null,
      worktree: isSystem ? false : values.worktree,
      readonly: isSystem ? false : values.readonly,
      canDelegate: isSystem ? false : values.canDelegate,
      text: values.text.replace(/\r\n?/g, "\n").trim(),
    };

    if (!isNew && existing && changedFields(existing, payloadFields).length === 0) {
      deleteDraft(draftKey);
      onDraftChange();
      onSaved(existing.slug, false);
      notify("Изменений нет.");
      return;
    }

    setSaving(true);
    try {
      const targetSlug = isNew ? values.slug.trim() : existing!.slug;
      const res = await actions.saveRole({
        slug: targetSlug,
        base: revisionToUse,
        ...payloadFields,
      });
      if (!res.ok) {
        if (res.code === "conflict") {
          setConflict(true);
          return;
        }
        if (res.code === "gone") {
          deleteDraft(draftKey);
          setDraft(NEW_DRAFT_KEY, { ...payloadFields, slug: targetSlug } as FormState);
          onGone(targetSlug);
          onDraftChange();
          actions.go("roles/new", true);
          return;
        }
        if (res.field) {
          const text = refusalText(res.code, res.field, {
            slug: targetSlug,
            length: res.field === "slug" ? targetSlug.length : payloadFields.description.length,
            mainProvider: parseModelParts(payloadFields.model ?? "")?.provider ?? null,
          });
          setServerErrors({ [res.field]: text });
          if (res.field === "fallback" || res.field === "other") setMoreOpen(true);
          if (res.field === "slug") slugInputRef.current?.focus();
          else if (res.field === "description") descInputRef.current?.focus();
          else if (res.field === "model") modelInputRef.current?.focus();
          else if (res.field === "fallback") setTimeout(() => fallbackInputRef.current?.focus(), 0);
          else if (res.field === "other") setTimeout(() => otherInputRef.current?.focus(), 0);
          return;
        }
        setSubmitError(refusalText(res.code, null, { slug: targetSlug }));
        return;
      }

      deleteDraft(draftKey);
      onDraftChange();
      onSaved(targetSlug, isNew);
      notify(isNew ? `Роль «${targetSlug}» создана.` : `Роль «${targetSlug}» сохранена.`);
    } catch (cause) {
      setSubmitError(`Не получилось: ${message(cause)}`);
    } finally {
      setSaving(false);
    }
  };

  const onFormKeyDown = (event: ReactKeyboardEvent<HTMLFormElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void submitWithBase(baseRevision.current);
    }
  };

  return (
    <div className="rl-body">
      <button className="monitor-back btn sm" type="button" onClick={onBack}>
        ← Роли
      </button>
      <header className="task-heading">
        <h2>{isNew ? "Новая роль" : existing!.slug}</h2>
      </header>

      {goneMessage && (
        <div className="banner warn" role="alert">
          <div className="bt">
            <b>Роли больше нет.</b> Правки перенесены в форму новой роли.
          </div>
        </div>
      )}

      {isNew && hadNewDraftOnOpen && !goneMessage && (
        <div className="banner sleep">
          <div className="bt">
            <b>Продолжаешь черновик.</b>
          </div>
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              deleteDraft(NEW_DRAFT_KEY);
              setValues(emptyFormState());
              setAttempted(false);
              setServerErrors({});
              onDraftChange();
            }}
          >
            Очистить форму
          </button>
        </div>
      )}

      {conflict && existing && (
        <div className="banner warn" role="alert">
          <div className="bt">
            <b>Роль изменилась, пока форма была открыта.</b> Твои правки на месте.
          </div>
          <button
            type="button"
            className="btn sm"
            disabled={saving}
            onClick={() => void submitWithBase(existing.revision)}
          >
            Сохранить мои правки
          </button>
          <button
            type="button"
            className="btn sm"
            onClick={() => actions.go(`roles/catalog/${existing.slug}`)}
          >
            Открыть текущую версию
          </button>
        </div>
      )}

      <datalist id="rl-models">
        {models.map((item) => (
          <option key={item} value={item} />
        ))}
      </datalist>

      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the save shortcut bubbles here from the fields; the submit button does the same */}
      <form
        ref={formRef}
        className="rl-form"
        noValidate
        onKeyDown={onFormKeyDown}
        onSubmit={(event) => {
          event.preventDefault();
          void submitWithBase(baseRevision.current);
        }}
      >
        {isNew && (
          <div className="rl-field">
            <label htmlFor="rl-f-slug">Имя</label>
            <input
              ref={slugInputRef}
              id="rl-f-slug"
              className="rl-in mono"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={values.slug}
              aria-invalid={slugErrText ? "true" : undefined}
              aria-describedby={slugErrText ? "rl-f-slug-h rl-f-slug-e" : "rl-f-slug-h"}
              onChange={(event) => update({ slug: event.target.value.toLowerCase() })}
            />
            {slugErrText && (
              <p className="rl-err" id="rl-f-slug-e">
                {slugErrText}{" "}
                {slugValidation?.link === "open" && (
                  <button
                    type="button"
                    className="link"
                    onClick={() => actions.go(`roles/catalog/${values.slug.trim()}`)}
                  >
                    Открыть её
                  </button>
                )}
                {slugValidation?.link === "enable" && (
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      const target = values.slug.trim();
                      void actions.enableRole(target).then((res) => {
                        if (!res.ok) return;
                        deleteDraft(NEW_DRAFT_KEY);
                        onDraftChange();
                        actions.go(`roles/catalog/${target}`);
                        notify(`Роль «${target}» возвращена.`);
                      });
                    }}
                  >
                    Вернуть её
                  </button>
                )}
              </p>
            )}
            <p className="rl-help" id="rl-f-slug-h">
              Так роль называют при запуске: <code>--as имя</code>. Потом имя не изменить.
            </p>
          </div>
        )}

        <div className="rl-field">
          <label htmlFor="rl-f-desc">Описание</label>
          <input
            ref={descInputRef}
            id="rl-f-desc"
            className="rl-in"
            value={values.description}
            aria-invalid={descErrText ? "true" : undefined}
            aria-describedby={descErrText ? "rl-f-desc-h rl-f-desc-e" : "rl-f-desc-h"}
            onChange={(event) => update({ description: event.target.value })}
          />
          {descErrText && (
            <p className="rl-err" id="rl-f-desc-e">
              {descErrText}
            </p>
          )}
          <p className="rl-help" id="rl-f-desc-h">
            Одна строка: какие задачи отдавать этой роли.
          </p>
        </div>

        <div className="rl-field">
          <label htmlFor="rl-f-model">Модель</label>
          <input
            ref={modelInputRef}
            id="rl-f-model"
            className="rl-in mono"
            list="rl-models"
            value={values.model ?? ""}
            placeholder="по умолчанию BB"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={modelErrText ? "true" : undefined}
            aria-describedby={modelErrText ? "rl-f-model-h rl-f-model-e" : "rl-f-model-h"}
            onChange={(event) => update({ model: event.target.value || null })}
          />
          <ModelHint value={values.model} />
          {modelErrText && (
            <p className="rl-err" id="rl-f-model-e">
              {modelErrText}
            </p>
          )}
          <p className="rl-help" id="rl-f-model-h">
            Формат: <code>provider/model</code> или <code>provider/model/effort</code>. Пусто —
            модель по умолчанию BB.
          </p>
        </div>

        {!isSystem && (
          <>
            <details
              className="rl-more"
              open={moreOpen}
              onToggle={(event) => setMoreOpen(event.currentTarget.open)}
            >
              <summary>Запасная и другая модель</summary>
              <div className="rl-field">
                <label htmlFor="rl-f-fallback">Запасная модель</label>
                <input
                  ref={fallbackInputRef}
                  id="rl-f-fallback"
                  className="rl-in mono"
                  list="rl-models"
                  value={values.fallback ?? ""}
                  placeholder="по умолчанию BB"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-invalid={fallbackErrText ? "true" : undefined}
                  aria-describedby={
                    fallbackErrText ? "rl-f-fallback-h rl-f-fallback-e" : "rl-f-fallback-h"
                  }
                  onChange={(event) => update({ fallback: event.target.value || null })}
                />
                <ModelHint value={values.fallback} />
                {fallbackErrText && (
                  <p className="rl-err" id="rl-f-fallback-e">
                    {fallbackErrText}
                  </p>
                )}
                <p className="rl-help" id="rl-f-fallback-h">
                  Берётся, когда у провайдера основной модели кончилась квота.
                </p>
              </div>
              <div className="rl-field">
                <label htmlFor="rl-f-other">Модель другого провайдера</label>
                <input
                  ref={otherInputRef}
                  id="rl-f-other"
                  className="rl-in mono"
                  list="rl-models"
                  value={values.other ?? ""}
                  placeholder="по умолчанию BB"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-invalid={otherErrText ? "true" : undefined}
                  aria-describedby={otherErrText ? "rl-f-other-h rl-f-other-e" : "rl-f-other-h"}
                  onChange={(event) => update({ other: event.target.value || null })}
                />
                <ModelHint value={values.other} />
                {otherErrText && (
                  <p className="rl-err" id="rl-f-other-e">
                    {otherErrText}
                  </p>
                )}
                <p className="rl-help" id="rl-f-other-h">
                  Для независимой проверки: если работу делал провайдер основной модели, роль
                  запускается на этой.
                </p>
              </div>
            </details>

            <div className="rl-field" role="group" aria-labelledby="rl-f-flags">
              <span className="rl-legend" id="rl-f-flags">
                Флаги
              </span>
              <div className="rl-flags">
                {FLAG_INFO.map((item) => (
                  <FlagSwitch
                    key={item.key}
                    id={`rl-sw-${item.key}`}
                    title={item.title}
                    code={item.key}
                    help={item.help}
                    checked={values[item.field]}
                    onChange={(next) => update({ [item.field]: next })}
                  />
                ))}
              </div>
            </div>
          </>
        )}

        <div className="rl-field">
          <label htmlFor="rl-f-text">
            Инструкция <small>Markdown</small>
          </label>
          <textarea
            id="rl-f-text"
            className="rl-ta"
            rows={10}
            value={values.text}
            placeholder="Без инструкции роль задаёт только модель и флаги."
            onChange={(event) => update({ text: event.target.value })}
          />
          <p className="rl-help">Этот текст исполнитель получает перед задачей.</p>
        </div>

        <Failure error={submitError} />

        <div className="rl-foot">
          <button
            type="button"
            className="btn"
            disabled={saving}
            onClick={() => actions.go(isNew ? "roles" : `roles/catalog/${existing!.slug}`)}
          >
            Отмена
          </button>
          <button type="submit" className="btn pri" disabled={saving}>
            {saving ? (isNew ? "Создаю…" : "Сохраняю…") : isNew ? "Создать роль" : "Сохранить"}
          </button>
        </div>
      </form>
    </div>
  );
}

function Catalog({
  roles,
  at,
  query,
  setQuery,
  actions,
  notify,
}: {
  roles: RolesQuery;
  at: RolesRoute;
  query: string;
  setQuery(next: string): void;
  actions: RoleActions;
  notify: NotifyFn;
}) {
  const [closedGroups, setClosedGroups] = useState<Set<string>>(readClosedGroups);
  const [, setDraftTick] = useState(0);
  const [goneSlug, setGoneSlug] = useState<string | null>(null);
  const [pendingFocusSlug, setPendingFocusSlug] = useState<string | null>(null);
  const [focusFirstRow, setFocusFirstRow] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const editBtnRef = useRef<HTMLButtonElement>(null);
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const lastSelectedRef = useRef<string | null>(null);

  const isEditing = at.view === "new" || at.edit;
  const hasSelection = at.view === "new" || at.selected !== null;
  const isNarrow = () =>
    Boolean(backRef.current && globalThis.getComputedStyle?.(backRef.current).display !== "none");

  useEffect(() => {
    if (at.view === "catalog" && at.selected) lastSelectedRef.current = at.selected;
  }, [at.view, at.selected]);

  useEffect(() => {
    if (at.view === "catalog" && at.selected && !at.edit && isNarrow()) {
      backRef.current?.focus();
    }
  }, [at.view, at.selected, at.edit]);

  useEffect(() => {
    if (!pendingFocusSlug || !roles.data || at.view !== "catalog" || at.selected !== null) return;
    const frame = requestAnimationFrame(() => {
      const btn = rowRefs.current.get(pendingFocusSlug);
      if (btn && btn.offsetParent !== null) {
        btn.scrollIntoView?.({ block: "nearest" });
        btn.focus();
        setPendingFocusSlug(null);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [pendingFocusSlug, roles.data, at.view, at.selected]);

  useEffect(() => {
    if (!focusFirstRow || !roles.data || at.view !== "catalog" || at.selected !== null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a one-time request to move the focus, spent once the list is on screen
    setFocusFirstRow(false);
    requestAnimationFrame(() => {
      if (isNarrow()) {
        const firstBtn = rowRefs.current.values().next().value;
        if (firstBtn && firstBtn.offsetParent !== null) {
          firstBtn.focus();
          return;
        }
      }
      searchRef.current?.focus();
    });
  }, [focusFirstRow, roles.data, at.view, at.selected]);

  const handleWorkspaceKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName;
    const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

    if (event.key === "/" && !inInput && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      event.stopPropagation();
      searchRef.current?.focus();
      return;
    }

    if (event.key === "Escape") {
      if (isEditing) {
        event.stopPropagation();
        return;
      }
      if (document.activeElement === searchRef.current || query.trim() !== "") {
        if (query !== "") {
          event.preventDefault();
          event.stopPropagation();
          setQuery("");
        }
        return;
      }
      if (at.view === "catalog" && at.selected && isNarrow()) {
        event.preventDefault();
        event.stopPropagation();
        const prevSlug = at.selected;
        actions.go("roles");
        setPendingFocusSlug(prevSlug);
      }
    }
  };

  if (!roles.data && roles.error) {
    return (
      <div className="monitor-workspace">
        <div style={{ padding: 20, maxWidth: 520 }}>
          <p role="alert">Не удалось загрузить роли: {roles.error.message}</p>
          <p style={{ marginTop: 8 }}>
            <button type="button" className="btn sm" onClick={roles.refetch}>
              Повторить
            </button>
          </p>
        </div>
      </div>
    );
  }
  if (!roles.data) {
    return (
      <div className="monitor-workspace">
        <p className="empty" role="status" style={{ padding: 20 }}>
          Загружаю роли…
        </p>
      </div>
    );
  }

  const data = roles.data;
  const proposalBySlug = new Map(data.proposals.map((item) => [item.slug, item]));
  const needle = query.trim().toLocaleLowerCase("ru");
  const activeCount = data.roles.filter((role) => role.origin !== "disabled").length;
  const matching = needle
    ? data.roles.filter((role) => roleSearchText(role).includes(needle))
    : data.roles;
  const matchingActiveCount = matching.filter((role) => role.origin !== "disabled").length;

  const sortBySlug = (items: Role[]) => items.toSorted((a, b) => a.slug.localeCompare(b.slug));
  const executors = sortBySlug(
    matching.filter((role) => role.kind === "executor" && role.origin !== "disabled"),
  );
  const systemRoles = sortBySlug(matching.filter((role) => role.kind === "system"));
  const disabledRoles = sortBySlug(matching.filter((role) => role.origin === "disabled"));
  const allExecutors = sortBySlug(
    data.roles.filter((role) => role.kind === "executor" && role.origin !== "disabled"),
  );
  const allDisabled = data.roles.filter((role) => role.origin === "disabled");
  const hasCustomRoles = data.roles.some((role) => role.origin === "custom");
  const totalRuns30 = data.unassigned30 + data.roles.reduce((sum, role) => sum + role.runs30, 0);

  const selectedRole =
    at.view === "catalog" && at.selected
      ? (data.roles.find((role) => role.slug === at.selected) ?? null)
      : at.view === "catalog"
        ? (allExecutors[0] ?? data.roles[0] ?? null)
        : null;

  const activeSlug = at.view === "catalog" ? (at.selected ?? selectedRole?.slug ?? null) : null;

  const toggleGroup = (key: string) => {
    const next = new Set(closedGroups);
    if (!next.delete(key)) next.add(key);
    setClosedGroups(next);
    writeClosedGroups(next);
  };

  const restoreDisabled = (role: Role) => {
    void actions.enableRole(role.slug).then((res) => {
      if (!res.ok) return;
      setPendingFocusSlug(role.slug);
      const changeId = res.change;
      notify(
        `Роль «${role.slug}» возвращена.`,
        changeId
          ? {
              label: "Отменить",
              onClick: async () => {
                const rb = await actions.rollbackRole(changeId, res.revision);
                if (!rb.ok && (rb.code === "conflict" || rb.code === "gone")) {
                  notify("Не отменено: роль уже изменилась.", {
                    label: "История",
                    onClick: () => actions.go("roles/history"),
                  });
                }
              },
            }
          : undefined,
      );
    });
  };

  const renderGroup = (key: string, label: string, items: Role[], extra?: ReactNode) => {
    if (needle && items.length === 0) return null;
    if (key === "disabled" && items.length === 0) return null;
    const open = needle ? true : !closedGroups.has(key);
    const hasCurrent = activeSlug !== null && items.some((item) => item.slug === activeSlug);
    const hasProp = items.some((item) => proposalBySlug.has(item.slug));
    const ariaLabel = `${label}, ${items.length}${!open && hasProp ? " · есть предложение пересмотра" : ""}`;

    return (
      <Fragment key={key}>
        <button
          type="button"
          className={`rl-group${!open && hasCurrent ? " contains-current" : ""}`}
          aria-expanded={open}
          aria-label={ariaLabel}
          onClick={() => toggleGroup(key)}
        >
          {I.chev}
          <span>{label}</span>
          {!open && hasProp && <i className="dot pri" aria-hidden="true" />}
          <small>{items.length}</small>
        </button>
        {open && (
          <>
            {items.length > 0 && (
              <ul className="rl-list">
                {items.map((role) => (
                  <RoleRow
                    key={role.slug}
                    role={role}
                    current={activeSlug === role.slug}
                    hasProposal={proposalBySlug.has(role.slug)}
                    hasRoleDraft={hasDraft(role.slug)}
                    buttonRef={(el) => {
                      if (el) rowRefs.current.set(role.slug, el);
                      else rowRefs.current.delete(role.slug);
                    }}
                    onSelect={() => {
                      setGoneSlug(null);
                      actions.go(`roles/catalog/${role.slug}`);
                    }}
                    onRestore={() => restoreDisabled(role)}
                  />
                ))}
              </ul>
            )}
            {extra}
          </>
        )}
      </Fragment>
    );
  };

  const noRoleNote =
    data.unassigned30 > 0 ? (
      <div className="rl-norole">
        <b>Без роли · {counted(data.unassigned30, "запуск", "запуска", "запусков")}</b>
        Задачи без <code>--as</code>. Если похожих много, для них может не хватать роли.
      </div>
    ) : totalRuns30 > 0 ? (
      <div className="rl-norole">
        <b>Без роли · 0 запусков</b>
        Каждая задача за 30 дней шла с ролью.
      </div>
    ) : (
      <div className="rl-norole">
        <b>Без роли · 0 запусков</b>
        За 30 дней задач не запускали.
      </div>
    );

  const executorsExtra = !needle ? (
    <>
      {noRoleNote}
      {executors.length === 0 && allDisabled.length > 0 ? (
        <div className="rl-none">
          Все стартовые роли отключены, своих нет. Задачи запускаются без роли.
          <br />
          <button type="button" className="btn sm" onClick={() => actions.go("roles/new")}>
            Новая роль
          </button>
        </div>
      ) : (
        !hasCustomRoles && (
          <div className="rl-none">
            Своих ролей пока нет. Измени стартовую под свои задачи или создай новую.
            <br />
            <button type="button" className="btn sm" onClick={() => actions.go("roles/new")}>
              Новая роль
            </button>
          </div>
        )
      )}
    </>
  ) : null;

  const handleBackFromDetail = () => {
    const prev = at.selected ?? lastSelectedRef.current;
    actions.go("roles");
    if (prev) setPendingFocusSlug(prev);
    else searchRef.current?.focus();
  };

  let detail: ReactNode;
  if (at.view === "new") {
    detail = (
      <RoleForm
        key="new"
        roles={data.roles}
        models={data.models}
        existing={null}
        isNew
        goneMessage={goneSlug !== null}
        clearGoneMessage={() => setGoneSlug(null)}
        onGone={(slug) => setGoneSlug(slug)}
        onDraftChange={() => setDraftTick((n) => n + 1)}
        onSaved={(slug) => {
          setPendingFocusSlug(slug);
          actions.go(`roles/catalog/${slug}`);
          setTimeout(() => editBtnRef.current?.focus(), 0);
        }}
        onBack={handleBackFromDetail}
        actions={actions}
        notify={notify}
      />
    );
  } else if (at.selected && !selectedRole) {
    detail = (
      <div className="rl-body">
        <button
          ref={backRef}
          className="monitor-back btn sm"
          type="button"
          onClick={handleBackFromDetail}
        >
          ← Роли
        </button>
        <p className="lead">Роли «{at.selected}» больше нет.</p>
        <p style={{ marginTop: 10 }}>
          <button type="button" className="btn sm" onClick={() => actions.go("roles")}>
            К каталогу
          </button>
        </p>
      </div>
    );
  } else if (at.edit && selectedRole) {
    detail = (
      <RoleForm
        key={`edit-${selectedRole.slug}`}
        roles={data.roles}
        models={data.models}
        existing={selectedRole}
        isNew={false}
        goneMessage={false}
        clearGoneMessage={() => {}}
        onGone={(slug) => setGoneSlug(slug)}
        onDraftChange={() => setDraftTick((n) => n + 1)}
        onSaved={(slug) => {
          actions.go(`roles/catalog/${slug}`);
          setTimeout(() => editBtnRef.current?.focus(), 0);
        }}
        onBack={handleBackFromDetail}
        actions={actions}
        notify={notify}
      />
    );
  } else if (selectedRole) {
    detail = (
      <RoleView
        role={selectedRole}
        proposal={proposalBySlug.get(selectedRole.slug)}
        backRef={backRef}
        editBtnRef={editBtnRef}
        onBack={handleBackFromDetail}
        onDeleted={() => {
          actions.go("roles");
          setFocusFirstRow(true);
        }}
        onDraftChange={() => setDraftTick((n) => n + 1)}
        onRestored={(slug) => setPendingFocusSlug(slug)}
        actions={actions}
        notify={notify}
      />
    );
  } else {
    detail = (
      <div className="rl-body">
        <p className="empty">Выбери роль или создай новую.</p>
      </div>
    );
  }

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- shortcuts bubble here from the search field, the list and the buttons
    <div className="monitor-workspace" onKeyDown={handleWorkspaceKey}>
      <div className={`monitor-grid rl-grid${hasSelection ? " has-selection" : ""}`}>
        <aside className="monitor-directory">
          <div className="directory-tools">
            <div className="rl-dirhead">
              <h3>
                Роли{" "}
                <span>
                  {needle
                    ? `${matchingActiveCount || matching.length} из ${activeCount}`
                    : activeCount}
                </span>
              </h3>
              <button
                type="button"
                className="btn sm"
                onClick={() => {
                  setGoneSlug(null);
                  actions.go("roles/new");
                }}
              >
                + Новая роль
              </button>
            </div>
            <input
              ref={searchRef}
              type="search"
              className="search"
              placeholder="Найти роль"
              aria-label="Найти роль"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <p className="rl-cap">Запуски — за последние 30 дней.</p>
          </div>
          <nav className="rl-nav" aria-label="Роли">
            {needle && matching.length === 0 ? (
              <div className="rl-none">
                По запросу «{query}» ничего не найдено.
                <br />
                <button type="button" className="btn sm" onClick={() => setQuery("")}>
                  Сбросить поиск
                </button>
              </div>
            ) : (
              <>
                {renderGroup("executors", "Исполнители", executors, executorsExtra)}
                {renderGroup("system", "Системные", systemRoles)}
                {renderGroup("disabled", "Отключённые", disabledRoles)}
              </>
            )}
          </nav>
        </aside>
        <section className={`monitor-detail rl-detail${isEditing ? " rl-editing" : ""}`}>
          {detail}
        </section>
      </div>
    </div>
  );
}

/** Main «Роли» screen with tabs for Catalog, Review and History plus live result toast. */
export function RolesPage({
  roles,
  at,
  threads,
  now,
  actions,
}: {
  roles: RolesQuery;
  at: RolesRoute;
  threads: Threads;
  now: number;
  actions: RoleActions;
}) {
  const [query, setQuery] = useState("");
  const [toast, setToast] = useState<ToastState | null>(null);
  const [paused, setPaused] = useState(false);
  const seqRef = useRef(0);

  const notify: NotifyFn = (text, action) => {
    setToast(null);
    const push = () => {
      seqRef.current += 1;
      setToast({ seq: seqRef.current, text, action });
    };
    if (typeof globalThis.requestAnimationFrame === "function") {
      globalThis.requestAnimationFrame(push);
    } else {
      push();
    }
  };

  useEffect(() => {
    if (!toast || paused) return;
    const timer = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(timer);
  }, [toast, paused]);

  const pending = roles.data?.proposals.length ?? 0;

  return (
    <>
      <Head title={<>{I.roles}Роли</>}>
        <div className="seg gv rl-tabs" role="group" aria-label="Раздел ролей">
          <button
            type="button"
            className={at.view === "catalog" || at.view === "new" ? "on" : ""}
            aria-pressed={at.view === "catalog" || at.view === "new"}
            onClick={() => actions.go("roles")}
          >
            Каталог
          </button>
          <button
            type="button"
            className={at.view === "review" ? "on" : ""}
            aria-pressed={at.view === "review"}
            onClick={() => actions.go("roles/review")}
          >
            Пересмотр
            {pending > 0 && (
              <span className="cnt" aria-label={`ждут решения: ${pending}`}>
                {pending}
              </span>
            )}
          </button>
          <button
            type="button"
            className={at.view === "history" ? "on" : ""}
            aria-pressed={at.view === "history"}
            onClick={() => actions.go("roles/history")}
          >
            История
          </button>
        </div>
      </Head>
      <div className="rl-page">
        {at.view === "review" ? (
          <ReviewTab
            roles={roles}
            selectedId={at.selected}
            threads={threads}
            now={now}
            actions={actions}
            notify={notify}
          />
        ) : at.view === "history" ? (
          <HistoryTab
            roles={roles}
            slugFilter={at.selected}
            threads={threads}
            now={now}
            actions={actions}
            notify={notify}
          />
        ) : (
          <Catalog
            roles={roles}
            at={at}
            query={query}
            setQuery={setQuery}
            actions={actions}
            notify={notify}
          />
        )}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- hover and focus only pause the timer, so the message can be read */}
        <div
          className="rl-toast"
          role="status"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
        >
          {toast && (
            <>
              <span>{toast.text}</span>
              {toast.action && (
                <button
                  type="button"
                  onClick={() => {
                    const fn = toast.action!.onClick;
                    setToast(null);
                    void fn();
                  }}
                >
                  {toast.action.label}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
