import { Fragment, useEffect, useRef, useState } from "react";
import { clock, counted } from "./board";
import type { Role, RoleChange, RoleProposal, RoleSnapshotDiff, RolesView } from "./contract";
import type { Threads } from "./duties";
import { ModelId, RoleDiff } from "./role-diff";
import {
  ACTION,
  CHANGE,
  FIELD,
  FLAG_INFO,
  formatDayTime,
  formatHistoryDay,
  formatNextReview,
  refusalText,
  type NotifyFn,
  type RoleActions,
  type RolesQuery,
} from "./role-labels";
import { Failure, I, message, useRun } from "./screen";

const SCHEDULE_OPTIONS = [
  { id: "off" as const, label: "Выкл", toast: "Автопересмотр выключен." },
  { id: "daily" as const, label: "Раз в день", toast: "Автопересмотр: раз в день." },
  { id: "weekly" as const, label: "Раз в неделю", toast: "Автопересмотр: раз в неделю." },
];

const MODE_OPTIONS = [
  { id: "propose" as const, label: "Предлагать правки", toast: "Правки пересмотра: предлагать." },
  {
    id: "apply" as const,
    label: "Применять с откатом",
    toast: "Правки пересмотра: применять с откатом.",
  },
];

function ThreadChip({
  threadId,
  title,
  threads,
  onOpen,
}: {
  threadId: string;
  title: string | null;
  threads: Threads;
  onOpen(threadId: string): void;
}) {
  const known =
    title ??
    (threads.status === "ready"
      ? ((threads.byId.get(threadId) as { displayTitle?: string } | undefined)?.displayTitle ??
        null)
      : null);
  const label = known || threadId;
  return (
    <button
      type="button"
      className="rl-thr"
      title={label}
      aria-label={`Открыть тред: ${label}`}
      onClick={() => onOpen(threadId)}
    >
      {I.out}
      <span style={known ? undefined : { maxWidth: "none" }}>{label}</span>
    </button>
  );
}

function CreateSummary({ after }: { after: NonNullable<RoleProposal["after"]> }) {
  const flags = FLAG_INFO.filter((item) => after[item.field]);
  return (
    <>
      <p className="rl-desc" style={{ marginTop: 4 }}>
        {after.description}
      </p>
      <dl className="interest-facts" style={{ marginBlock: "10px 6px" }}>
        <div>
          <dt>Модель</dt>
          <dd>
            <span className="rl-mid">
              <ModelId value={after.model} />
            </span>
          </dd>
        </div>
        {after.fallback && (
          <div>
            <dt>Запасная модель</dt>
            <dd>
              <span className="rl-mid">
                <ModelId value={after.fallback} />
              </span>
            </dd>
          </div>
        )}
        {after.other && (
          <div>
            <dt>Модель другого провайдера</dt>
            <dd>
              <span className="rl-mid">
                <ModelId value={after.other} />
              </span>
            </dd>
          </div>
        )}
        <div>
          <dt>Флаги</dt>
          <dd>
            {flags.length
              ? flags.map((item) => (
                  <Fragment key={item.key}>
                    {item.title} <span className="rl-flag">{item.key}</span>
                  </Fragment>
                ))
              : "Все выключены"}
          </dd>
        </div>
      </dl>
      {after.text && (
        <div className="rl-text" style={{ marginTop: 8 }}>
          {after.text}
        </div>
      )}
    </>
  );
}

function ProposalCard({
  proposal,
  currentRole,
  selected,
  threads,
  now,
  headingRef,
  onAfterResolve,
  actions,
  notify,
}: {
  proposal: RoleProposal;
  currentRole: Role | undefined;
  selected: boolean;
  threads: Threads;
  now: number;
  headingRef(el: HTMLHeadingElement | null): void;
  onAfterResolve(proposalId: string): void;
  actions: RoleActions;
  notify: NotifyFn;
}) {
  const [busy, setBusy] = useState<"apply" | "reject" | null>(null);
  const [allThreads, setAllThreads] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shownThreads = allThreads ? proposal.threads : proposal.threads.slice(0, 6);
  const actMeta = ACTION[proposal.action];
  const baseRevision = currentRole ? currentRole.revision : null;

  const undoApplied = async (changeId: string, revision: number | null) => {
    const res = await actions.rollbackRole(changeId, revision);
    if (!res.ok) {
      if (res.code === "conflict" || res.code === "gone") {
        notify("Не отменено: роль уже изменилась.", {
          label: "История",
          onClick: () => actions.go("roles/history"),
        });
      }
      return;
    }
    notify(`Откат выполнен: «${proposal.slug}».`);
  };

  const handleApply = async () => {
    if (busy) return;
    setBusy("apply");
    setError(null);
    try {
      const res = await actions.applyProposal(proposal.id, baseRevision);
      if (!res.ok) {
        setError(
          res.code === "conflict"
            ? "Роль только что изменилась. Сравнение обновлено — проверь и примени ещё раз."
            : refusalText(res.code, res.field, { slug: proposal.slug }),
        );
        return;
      }
      onAfterResolve(proposal.id);
      const changeId = res.change;
      notify(
        `Применено: роль «${proposal.slug}» ${actMeta.done}.`,
        changeId
          ? {
              label: "Откатить",
              onClick: () => void undoApplied(changeId, res.revision),
            }
          : undefined,
      );
    } catch (cause) {
      setError(`Не получилось: ${message(cause)}`);
    } finally {
      setBusy(null);
    }
  };

  const handleReject = async () => {
    if (busy) return;
    setBusy("reject");
    setError(null);
    try {
      const res = await actions.rejectProposal(proposal.id);
      if (!res.ok) {
        setError(refusalText(res.code, res.field, { slug: proposal.slug }));
        return;
      }
      onAfterResolve(proposal.id);
      notify("Предложение отклонено.", {
        label: "Вернуть",
        onClick: () => {
          void actions.reopenProposal(proposal.id);
        },
      });
    } catch (cause) {
      setError(`Не получилось: ${message(cause)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <article id={`prop-${proposal.id}`} className={`rl-prop${selected ? " sel" : ""}`}>
      <div className="rl-prop-h">
        <span className={`chip ${actMeta.cls}`}>{actMeta.label}</span>
        <h4 tabIndex={-1} ref={headingRef}>
          {currentRole ? (
            <button
              type="button"
              className="link"
              style={{ fontSize: "inherit" }}
              onClick={() => actions.go(`roles/catalog/${proposal.slug}`)}
            >
              {proposal.slug}
            </button>
          ) : (
            proposal.slug
          )}
        </h4>
        <time>{formatDayTime(proposal.at, now)}</time>
      </div>
      <p className="rl-why">{proposal.reason}</p>
      {proposal.threads.length > 0 && (
        <div className="rl-basis">
          <span>Основания</span>
          {shownThreads.map((item) => (
            <ThreadChip
              key={item.id}
              threadId={item.id}
              title={item.title}
              threads={threads}
              onOpen={actions.openThread}
            />
          ))}
          {!allThreads && proposal.threads.length > 6 && (
            <button type="button" className="link" onClick={() => setAllThreads(true)}>
              ещё {proposal.threads.length - 6}
            </button>
          )}
        </div>
      )}
      {proposal.changedAfter !== null && (
        <p className="hint" style={{ marginBottom: 8 }}>
          После этого предложения роль меняли вручную ({formatDayTime(proposal.changedAfter, now)}).
          Применение заменит и эти правки — они видны в сравнении.
        </p>
      )}
      {proposal.action === "create" && proposal.after && <CreateSummary after={proposal.after} />}
      {proposal.action === "update" && proposal.after && currentRole && (
        <RoleDiff before={currentRole} after={proposal.after} />
      )}
      {proposal.action === "delete" && (
        <p className="hint">Роль исчезнет из каталога. Вернуть её можно из истории.</p>
      )}
      {proposal.action === "disable" && (
        <p className="hint">Роль уйдёт в «Отключённые». Вернуть — одним нажатием.</p>
      )}
      <div className="rl-prop-f">
        {proposal.blocked === "exists" ? (
          <>
            <p className="hint" style={{ margin: 0, flex: "1 1 200px" }}>
              Роль «{proposal.slug}» уже есть — создать её нельзя.
            </p>
            <button
              type="button"
              className="btn"
              onClick={() => actions.go(`roles/catalog/${proposal.slug}`)}
            >
              Открыть роль
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy !== null}
              aria-label={`Отклонить: ${actMeta.label.toLowerCase()} роль ${proposal.slug}`}
              onClick={() => void handleReject()}
            >
              {busy === "reject" ? "Отклоняю…" : "Отклонить"}
            </button>
          </>
        ) : proposal.blocked === "missing" ? (
          <>
            <p className="hint" style={{ margin: 0, flex: "1 1 200px" }}>
              Роли «{proposal.slug}» больше нет — менять нечего.
            </p>
            <button
              type="button"
              className="btn"
              disabled={busy !== null}
              aria-label={`Отклонить: ${actMeta.label.toLowerCase()} роль ${proposal.slug}`}
              onClick={() => void handleReject()}
            >
              {busy === "reject" ? "Отклоняю…" : "Отклонить"}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn"
              disabled={busy !== null}
              aria-label={`Отклонить: ${actMeta.label.toLowerCase()} роль ${proposal.slug}`}
              onClick={() => void handleReject()}
            >
              {busy === "reject" ? "Отклоняю…" : "Отклонить"}
            </button>
            <button
              type="button"
              className="btn pri"
              disabled={busy !== null}
              aria-label={`Применить: ${actMeta.label.toLowerCase()} роль ${proposal.slug}`}
              onClick={() => void handleApply()}
            >
              {busy === "apply" ? "Применяю…" : "Применить"}
            </button>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </article>
  );
}

function ReviewRun({
  review,
  now,
  runButtonRef,
  actions,
  notify,
}: {
  review: RolesView["review"];
  now: number;
  runButtonRef: React.RefObject<HTMLButtonElement | null>;
  actions: RoleActions;
  notify: NotifyFn;
}) {
  const [focus, setFocus] = useState("");
  const [fullSummary, setFullSummary] = useState(false);
  const { busy, error, run } = useRun();
  const last = review.last;
  const outcomeLabel = last
    ? last.outcome === "proposed"
      ? counted(last.count, "предложение", "предложения", "предложений")
      : last.outcome === "applied"
        ? `применил ${counted(last.count, "правку", "правки", "правок")}`
        : last.outcome === "failed"
          ? "не завершился"
          : "правок не понадобилось"
    : "";
  const summaryLong = Boolean(last && last.summary.length > 280);
  const summaryText =
    last && summaryLong && !fullSummary ? last.summary.slice(0, 280).trimEnd() : last?.summary;

  return (
    <>
      <h3 className="monitor-section">Пересмотреть сейчас</h3>
      <p className="rl-last">
        {last ? (
          <>
            <b>Последний пересмотр</b> · {formatDayTime(last.at, now)} · {outcomeLabel}.{" "}
            {summaryText}
            {summaryLong && !fullSummary && (
              <>
                {"… "}
                <button type="button" className="link" onClick={() => setFullSummary(true)}>
                  Показать целиком
                </button>
              </>
            )}
            {last.threadId && (
              <>
                {" "}
                <button
                  type="button"
                  className="link"
                  onClick={() => actions.openThread(last.threadId!)}
                >
                  Открыть тред {I.out}
                </button>
              </>
            )}
          </>
        ) : (
          "Пересмотра ещё не было."
        )}
      </p>
      <form
        className="rl-run"
        onSubmit={(event) => {
          event.preventDefault();
          if (busy) return;
          void run(async () => {
            await actions.startRoleReview(focus.trim());
            setFocus("");
            notify("Пересмотр запущен.");
          });
        }}
      >
        <div className="rl-field">
          <label htmlFor="rl-review-focus">
            На что обратить внимание <small>необязательно</small>
          </label>
          <input
            id="rl-review-focus"
            className="rl-in"
            maxLength={200}
            value={focus}
            onChange={(event) => setFocus(event.target.value)}
            placeholder="Например: задачи без роли"
          />
        </div>
        <button ref={runButtonRef} type="submit" className="btn" disabled={busy}>
          {busy ? "Запускаю…" : "Пересмотреть сейчас"}
        </button>
      </form>
      <Failure error={error} />
    </>
  );
}

function ReviewSettings({
  review,
  pendingCount,
  now,
  actions,
  notify,
}: {
  review: RolesView["review"];
  pendingCount: number;
  now: number;
  actions: RoleActions;
  notify: NotifyFn;
}) {
  const [chosenSchedule, setChosenSchedule] = useState<RolesView["review"]["schedule"] | null>(
    null,
  );
  const [chosenMode, setChosenMode] = useState<RolesView["review"]["mode"] | null>(null);
  const [switchedToApply, setSwitchedToApply] = useState(false);
  const scheduleRun = useRun();
  const modeRun = useRun();

  // eslint-disable-next-line react-hooks/set-state-in-effect -- the saved schedule has arrived, so the optimistic choice ends
  useEffect(() => setChosenSchedule(null), [review.schedule]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the saved mode has arrived, so the optimistic choice ends
  useEffect(() => setChosenMode(null), [review.mode]);

  const schedule = chosenSchedule ?? review.schedule;
  const mode = chosenMode ?? review.mode;

  return (
    <>
      <h3 className="monitor-section">Автопересмотр</h3>
      <div className="rl-set">
        <div>
          <h4 id="rl-set-schedule">Как часто</h4>
          <div className="lv" role="radiogroup" aria-labelledby="rl-set-schedule">
            {SCHEDULE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={schedule === opt.id}
                className={schedule === opt.id ? "on" : ""}
                disabled={chosenSchedule !== null}
                onClick={() => {
                  if (opt.id === schedule) return;
                  setChosenSchedule(opt.id);
                  void scheduleRun
                    .run(async () => {
                      const res = await actions.setRoleReview({ schedule: opt.id });
                      if (!res.ok) throw new Error(refusalText(res.code, res.field));
                      notify(opt.toast);
                    })
                    .finally(() => setChosenSchedule(null));
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="hint">
            {schedule === "off"
              ? "Сам не запускается: пересмотр только по кнопке."
              : review.nextAt !== null
                ? `Следующий — ${formatNextReview(review.nextAt, now)}.`
                : "Запускается при появлении новых задач."}
          </p>
          <Failure error={scheduleRun.error} />
        </div>
        <div>
          <h4 id="rl-set-mode">Правки пересмотра</h4>
          <div className="lv" role="radiogroup" aria-labelledby="rl-set-mode">
            {MODE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={mode === opt.id}
                className={mode === opt.id ? "on" : ""}
                disabled={chosenMode !== null}
                onClick={() => {
                  if (opt.id === mode) return;
                  setChosenMode(opt.id);
                  setSwitchedToApply(opt.id === "apply");
                  void modeRun
                    .run(async () => {
                      const res = await actions.setRoleReview({ mode: opt.id });
                      if (!res.ok) throw new Error(refusalText(res.code, res.field));
                      notify(opt.toast);
                    })
                    .finally(() => setChosenMode(null));
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="hint">
            {mode === "propose"
              ? "Правки ждут твоего решения здесь и в «Нужен ты»."
              : "Правки применяются сразу. Каждая записана в истории, и её можно откатить."}
            {switchedToApply && pendingCount > 0 && mode === "apply"
              ? " Предложения, которые уже ждут, останутся ждать."
              : ""}
          </p>
          <Failure error={modeRun.error} />
        </div>
      </div>
    </>
  );
}

/** Shows running review banner, pending proposals, manual trigger and auto-review settings. */
export function ReviewTab({
  roles,
  selectedId,
  threads,
  now,
  actions,
  notify,
}: {
  roles: RolesQuery;
  selectedId: string | null;
  threads: Threads;
  now: number;
  actions: RoleActions;
  notify: NotifyFn;
}) {
  const headingRefs = useRef(new Map<string, HTMLHeadingElement>());
  const runButtonRef = useRef<HTMLButtonElement>(null);
  const pendingFocusAfter = useRef<string | null>(null);
  const listed = roles.data?.proposals;
  const count = listed?.length;

  useEffect(() => {
    if (!selectedId || count === undefined) return;
    const target = headingRefs.current.get(selectedId);
    if (!target) return;
    const card = target.closest("article");
    card?.scrollIntoView?.({ block: "nearest" });
    target.focus();
  }, [selectedId, count]);

  useEffect(() => {
    const resolvedId = pendingFocusAfter.current;
    if (!resolvedId || !listed) return;
    if (listed.some((item) => item.id === resolvedId)) return;
    pendingFocusAfter.current = null;
    const first = listed[0];
    if (first) headingRefs.current.get(first.id)?.focus();
    else runButtonRef.current?.focus();
  }, [listed]);

  if (!roles.data && roles.error) {
    return (
      <div className="c-body">
        <div className="col rl-col">
          <p role="alert">Не удалось загрузить пересмотр: {roles.error.message}</p>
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
      <div className="c-body">
        <div className="col rl-col">
          <p className="empty" role="status">
            Загружаю пересмотр…
          </p>
        </div>
      </div>
    );
  }

  const { proposals, review } = roles.data;
  const bySlug = new Map(roles.data.roles.map((item) => [item.slug, item]));

  const onAfterResolve = (resolvedId: string) => {
    const index = proposals.findIndex((item) => item.id === resolvedId);
    const next = proposals[index + 1] ?? proposals[index - 1] ?? null;
    pendingFocusAfter.current = resolvedId;
    if (next) headingRefs.current.get(next.id)?.focus();
    else runButtonRef.current?.focus();
  };

  return (
    <div className="c-body">
      <div className="col rl-col">
        {review.running ? (
          <div className="banner sleep" role="status">
            <div className="bt">
              <b>Пересмотр идёт</b> с {clock.format(review.running.startedAt)}.
              {review.running.focus ? ` Фокус: ${review.running.focus}.` : ""}
            </div>
            <button
              type="button"
              className="btn sm"
              onClick={() => actions.openThread(review.running!.threadId)}
            >
              Открыть тред пересмотра {I.out}
            </button>
          </div>
        ) : (
          review.last?.outcome === "failed" && (
            <div className="banner warn">
              <div className="bt">
                <b>Пересмотр не завершился.</b> {review.last.summary}
              </div>
              {review.last.threadId && (
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => actions.openThread(review.last!.threadId!)}
                >
                  Открыть тред {I.out}
                </button>
              )}
            </div>
          )
        )}

        <h3 className="monitor-section">
          Предложения <span>{proposals.length}</span>
        </h3>

        {proposals.length > 0 ? (
          proposals.map((proposal) => (
            <ProposalCard
              key={proposal.id}
              proposal={proposal}
              currentRole={bySlug.get(proposal.slug)}
              selected={selectedId === proposal.id}
              threads={threads}
              now={now}
              headingRef={(el) => {
                if (el) headingRefs.current.set(proposal.id, el);
                else headingRefs.current.delete(proposal.id);
              }}
              onAfterResolve={onAfterResolve}
              actions={actions}
              notify={notify}
            />
          ))
        ) : review.running ? (
          <div className="rl-empty">
            <b>Пересмотр идёт</b>
            <p>Предложения появятся здесь, когда он закончится.</p>
          </div>
        ) : review.mode === "apply" ? (
          <div className="rl-empty">
            <b>Предложения не копятся</b>
            <p>В этом режиме правки применяются сразу и попадают в историю.</p>
            <div className="rl-acts">
              <button type="button" className="btn sm" onClick={() => actions.go("roles/history")}>
                Открыть историю
              </button>
            </div>
          </div>
        ) : !review.last ? (
          <div className="rl-empty">
            <b>Предложений пока нет</b>
            <p>
              Пересмотр читает недавние задачи и предлагает правки ролей: новую роль, другую модель,
              уточнение инструкции. Предложения появляются здесь и в «Нужен ты».
            </p>
          </div>
        ) : review.schedule === "off" ? (
          <div className="rl-empty">
            <b>Все предложения разобраны</b>
            <p>Автопересмотр выключен: новые предложения появятся после пересмотра по кнопке.</p>
          </div>
        ) : (
          <div className="rl-empty">
            <b>Все предложения разобраны</b>
            <p>
              Следующий пересмотр —{" "}
              {review.nextAt !== null ? formatNextReview(review.nextAt, now) : "по расписанию"}.
            </p>
          </div>
        )}

        {!review.running && (
          <ReviewRun
            review={review}
            now={now}
            runButtonRef={runButtonRef}
            actions={actions}
            notify={notify}
          />
        )}

        <ReviewSettings
          review={review}
          pendingCount={proposals.length}
          now={now}
          actions={actions}
          notify={notify}
        />
      </div>
    </div>
  );
}

function HistoryRow({
  entry,
  revision,
  threads,
  now,
  onReload,
  actions,
  notify,
}: {
  entry: RoleChange;
  revision: number | null;
  threads: Threads;
  now: number;
  onReload(): void;
  actions: RoleActions;
  notify: NotifyFn;
}) {
  const [open, setOpen] = useState(false);
  const [diff, setDiff] = useState<RoleSnapshotDiff | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rowError, setRowError] = useState<string | null>(null);
  const expandRef = useRef<HTMLButtonElement>(null);
  const restoreBtnRef = useRef<HTMLButtonElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!confirmRestore) return;
    cancelBtnRef.current?.focus();
  }, [confirmRestore]);

  const toggleExpand = () => {
    const next = !open;
    setOpen(next);
    if (next && !diff && !loadingDiff) {
      setLoadingDiff(true);
      setDiffError(null);
      actions
        .roleChange(entry.id)
        .then(setDiff, (cause) => setDiffError(message(cause)))
        .finally(() => setLoadingDiff(false));
    }
  };

  const runRollback = async (restoringOlder: boolean) => {
    if (busy) return;
    setBusy(true);
    setRowError(null);
    try {
      const res = await actions.rollbackRole(entry.id, revision);
      if (!res.ok) {
        if (res.code === "undone") {
          onReload();
          return;
        }
        if (res.code === "conflict") {
          setRowError("Роль только что изменилась — список обновлён. Проверь запись ещё раз.");
          onReload();
          return;
        }
        setRowError(refusalText(res.code, res.field, { slug: entry.slug }));
        return;
      }
      setConfirmRestore(false);
      onReload();
      if (!restoringOlder) expandRef.current?.focus();
      const undoId = res.change;
      const label = restoringOlder
        ? `Роль «${entry.slug}» возвращена к версии от ${formatDayTime(entry.at, now)}.`
        : `Откат выполнен: «${entry.slug}».`;
      notify(
        label,
        undoId
          ? {
              label: restoringOlder ? "Отменить" : "Вернуть",
              onClick: async () => {
                const undoRes = await actions.rollbackRole(undoId, res.revision);
                if (!undoRes.ok && (undoRes.code === "conflict" || undoRes.code === "gone")) {
                  notify("Не отменено: роль уже изменилась.", {
                    label: "История",
                    onClick: () => actions.go("roles/history"),
                  });
                  return;
                }
                onReload();
              },
            }
          : undefined,
      );
    } catch (cause) {
      setRowError(`Не получилось: ${message(cause)}`);
    } finally {
      setBusy(false);
    }
  };

  const whatText =
    entry.action === "update" && entry.fields.length > 0
      ? `${CHANGE[entry.action]} — ${entry.fields.map((f) => FIELD[f].lower).join(", ")}`
      : CHANGE[entry.action];

  const byText =
    entry.source === "review"
      ? entry.reason
        ? `пересмотр · ${entry.reason}`
        : "пересмотр"
      : entry.source === "rollback"
        ? entry.of
          ? `откат записи от ${formatDayTime(entry.of.at, now)}`
          : "откат"
        : "вручную";

  const confirmQuestionId = `rl-restore-q-${entry.id}`;

  return (
    <div className={`jr${entry.undone ? " undone" : ""}`}>
      <span className="tm">{clock.format(entry.at)}</span>
      <span className="what">
        <button
          type="button"
          className="link"
          style={{ fontSize: "inherit" }}
          onClick={() => actions.go(`roles/catalog/${entry.slug}`)}
        >
          {entry.slug}
        </button>
        : {whatText}
      </span>
      <span className="by">{byText}</span>
      <span className="by">
        <button
          ref={expandRef}
          type="button"
          className="link"
          aria-expanded={open}
          onClick={toggleExpand}
        >
          Что изменилось
        </button>
      </span>
      {open && (
        <div className="more">
          {loadingDiff && (
            <p className="hint" role="status">
              Загружаю изменения…
            </p>
          )}
          {diffError && <Failure error={diffError} />}
          {diff && diff.before && diff.after && (
            <RoleDiff before={diff.before} after={diff.after} />
          )}
          {diff && !diff.before && diff.after && <CreateSummary after={diff.after} />}
          {diff && diff.before && !diff.after && (
            <p className="hint">
              Была модель:{" "}
              <span className="rl-mid">
                <ModelId value={diff.before.model} />
              </span>
              . {diff.before.description}
            </p>
          )}
          {entry.threadId && (
            <div className="rl-basis">
              <ThreadChip
                threadId={entry.threadId}
                title={null}
                threads={threads}
                onOpen={actions.openThread}
              />
            </div>
          )}
          {!entry.undone && entry.later > 0 && !confirmRestore && (
            <>
              <p className="hint">
                Откатить нельзя: после этой записи роль меняли ещё{" "}
                {counted(entry.later, "раз", "раза", "раз")}. Сначала откати более поздние записи —
                или верни версию целиком.
              </p>
              <p style={{ marginTop: 8 }}>
                <button
                  ref={restoreBtnRef}
                  type="button"
                  className="btn sm"
                  onClick={() => setConfirmRestore(true)}
                >
                  Вернуть версию до этой записи…
                </button>
              </p>
            </>
          )}
          {!entry.undone && entry.later > 0 && confirmRestore && (
            // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape bubbles here from the buttons of the question, and Cancel does the same
            <div
              className="rl-confirm"
              role="group"
              aria-labelledby={confirmQuestionId}
              style={{ marginTop: 8 }}
              onKeyDown={(event) => {
                if (event.key !== "Escape") return;
                event.preventDefault();
                event.stopPropagation();
                setConfirmRestore(false);
                requestAnimationFrame(() => restoreBtnRef.current?.focus());
              }}
            >
              <b id={confirmQuestionId}>
                Вернуть роль «{entry.slug}» к версии от {formatDayTime(entry.at, now)}?
              </b>
              <p>
                Изменения, сделанные позже ({entry.later}), будут заменены. Они останутся в истории,
                и этот возврат тоже можно откатить.
              </p>
              <div className="rl-acts">
                <button
                  ref={cancelBtnRef}
                  type="button"
                  className="btn sm"
                  disabled={busy}
                  onClick={() => {
                    setConfirmRestore(false);
                    requestAnimationFrame(() => restoreBtnRef.current?.focus());
                  }}
                >
                  Отмена
                </button>
                <button
                  type="button"
                  className="btn sm pri"
                  disabled={busy}
                  onClick={() => void runRollback(true)}
                >
                  {busy ? "Возвращаю…" : `Вернуть версию от ${formatDayTime(entry.at, now)}`}
                </button>
              </div>
            </div>
          )}
          {rowError && (
            <p role="alert" style={{ marginTop: 6 }}>
              {rowError}
            </p>
          )}
        </div>
      )}
      {entry.undone ? (
        <span className="via act">откачено</span>
      ) : entry.later === 0 ? (
        <button
          type="button"
          className="btn sm ghost act"
          disabled={busy}
          aria-label={`Откатить: ${entry.slug}, ${CHANGE[entry.action]} ${clock.format(entry.at)}`}
          onClick={() => void runRollback(false)}
        >
          {busy ? "Откатываю…" : "Откатить"}
        </button>
      ) : (
        <span className="act" />
      )}
      {!open && rowError && (
        <p role="alert" style={{ gridColumn: "2 / 4", marginTop: 4 }}>
          {rowError}
        </p>
      )}
    </div>
  );
}

/** Shows paginated role change history grouped by day with lazy diffs and version-bound rollback. */
export function HistoryTab({
  roles,
  slugFilter,
  threads,
  now,
  actions,
  notify,
}: {
  roles: RolesQuery;
  slugFilter: string | null;
  threads: Threads;
  now: number;
  actions: RoleActions;
  notify: NotifyFn;
}) {
  const [entries, setEntries] = useState<RoleChange[] | null>(null);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const load = () => setReloadTick((n) => n + 1);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new request starts, so the error of the last one goes
    setError(null);
    actions.roleHistory(slugFilter ? { slug: slugFilter } : {}).then(
      (res) => {
        if (!active) return;
        setEntries(res.entries);
        setMore(res.more);
      },
      (cause) => {
        if (!active) return;
        setError(message(cause));
      },
    );
    return () => {
      active = false;
    };
  }, [actions, slugFilter, roles.data, reloadTick]);

  const loadMore = async () => {
    const oldest = entries?.at(-1);
    if (!oldest || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await actions.roleHistory({
        ...(slugFilter ? { slug: slugFilter } : {}),
        before: oldest.at,
      });
      setEntries((cur) => [...(cur ?? []), ...next.entries]);
      setMore(next.more);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setLoadingMore(false);
    }
  };

  const filterBar = slugFilter ? (
    <div className="rl-filter">
      <span>
        Роль: <b>{slugFilter}</b>
      </span>
      <button type="button" className="btn sm" onClick={() => actions.go("roles/history")}>
        Показать все роли
      </button>
    </div>
  ) : null;

  if (error && !entries) {
    return (
      <div className="c-body">
        <div className="col rl-col rl-hist">
          {filterBar}
          <p role="alert">История недоступна · {error}</p>
          <p style={{ marginTop: 8 }}>
            <button type="button" className="btn sm" onClick={load}>
              Повторить
            </button>
          </p>
        </div>
      </div>
    );
  }
  if (!entries) {
    return (
      <div className="c-body">
        <div className="col rl-col rl-hist">
          {filterBar}
          <p className="empty" role="status">
            Загружаю историю…
          </p>
        </div>
      </div>
    );
  }

  const revisions = new Map((roles.data?.roles ?? []).map((item) => [item.slug, item.revision]));
  const byDay = Map.groupBy(entries, (entry) => formatHistoryDay(entry.at, now));

  return (
    <div className="c-body">
      <div className="col rl-col rl-hist">
        {filterBar}
        {entries.length === 0 ? (
          slugFilter ? (
            <div className="rl-empty">
              <b>У роли «{slugFilter}» пока нет изменений</b>
              <p>Здесь появятся её правки — твои и пересмотра.</p>
              <div className="rl-acts">
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => actions.go("roles/history")}
                >
                  Показать все роли
                </button>
              </div>
            </div>
          ) : (
            <div className="rl-empty">
              <b>Истории пока нет</b>
              <p>Здесь появятся правки ролей — твои и пересмотра.</p>
            </div>
          )
        ) : (
          [...byDay].map(([day, items], groupIndex) => (
            <Fragment key={day}>
              <div className="jday" style={groupIndex === 0 ? { marginTop: 4 } : undefined}>
                {day}
              </div>
              {items.map((entry) => (
                <HistoryRow
                  key={entry.id}
                  entry={entry}
                  revision={revisions.get(entry.slug) ?? null}
                  threads={threads}
                  now={now}
                  onReload={load}
                  actions={actions}
                  notify={notify}
                />
              ))}
            </Fragment>
          ))
        )}
        {more && (
          <p style={{ marginTop: 14 }}>
            <button
              type="button"
              className="btn sm"
              disabled={loadingMore}
              onClick={() => void loadMore()}
            >
              {loadingMore ? "Загружаю…" : "Показать ещё"}
            </button>
          </p>
        )}
        {error && <Failure error={error} />}
      </div>
    </div>
  );
}
