import { Fragment, useEffect, useState, type ReactNode } from "react";
import type { z } from "zod";
import {
  counted,
  days,
  type Board,
  type Level,
  type Node,
  type reviewSchema,
  RHYTHMS,
  type Rhythm,
  rhythmName,
} from "./board";
import {
  daysAgo,
  Index,
  journalLine,
  journalToday,
  localDay,
  LEVELS,
  rhythmLine,
  nodesWord,
  valueRows,
  type JournalLine,
  type Ui,
  type ValueRow,
} from "./nodes";
import type { SubscriptionRevision } from "./contract";
import type { Threads } from "./duties";
import { DutyList, DutyTimes } from "./duty-list";
import { Monitoring, ThreadSubscriptions } from "./monitoring";
import { RhythmsPage } from "./rhythms";
import { RolesPage } from "./roles";
import type { RoleActions, RolesQuery } from "./role-labels";
import { SCREEN_CSS } from "./screen-css";
import { FocusSection, LifeCard, LifePage, ValueCard, ValuePage } from "./values";

import { NeedPage } from "./need-page";
import type { Queue } from "./need-queue";
import type {
  Address,
  Attempt,
  FormAnswer,
  Move,
  Reference,
  ResponseInput,
  Snapshot,
} from "./needs";

export type Actions = {
  moveNeed(input: Move): Promise<unknown>;
  answerNeed(input: ResponseInput): Promise<Attempt>;
  needAddress(input: Reference): Promise<Address>;
  voiceReady(): Promise<null>;
  voiceRead(text: string): Promise<string>;
  voiceHear(pcm: string): Promise<string>;
  answerPrompt(input: FormAnswer): Promise<unknown>;
  needFile(input: { id: string; version: number; index: number }): Promise<Snapshot>;
  go(path: string, replace?: boolean): void;
  openThread(threadId: string): void;
  openUrl(url: string): boolean;
  subscriptionHistory(thread: string, name: string): Promise<SubscriptionRevision[]>;
  createRoot(title: string): Promise<unknown>;
  undo(id: string, words: string): Promise<unknown>;
  setLevel(key: string, level: Level): Promise<unknown>;
  setRhythm(key: string, rhythm: Rhythm | null): Promise<unknown>;
  keepSprout(key: string): Promise<unknown>;
  removeSprout(key: string): Promise<unknown>;
  talk(key: string): Promise<unknown>;
  assess(key: string, s: number): Promise<unknown>;
  setStrength(id: string, strength: number): Promise<unknown>;
  keepTitle(key: string): Promise<unknown>;
  reopenDispute(id: string): Promise<unknown>;
  focus(key: string, on: boolean): Promise<unknown>;
  review(focus: string[], states: [string, number][]): Promise<unknown>;
  reviewUndo(): Promise<unknown>;
  guide(scope: GuideScope): Promise<unknown>;
  place(key: string, x: number, y: number): Promise<unknown>;
} & Omit<RoleActions, "go" | "openThread">;

export type GuideScope =
  { key: string; split?: boolean } | { review: z.infer<typeof reviewSchema> };

/** BB's conversation of one thread; `lead` scrolls above it. */
export type Chat = (props: { threadId: string; lead?: ReactNode }) => ReactNode;

export type Route =
  | { page: "need" }
  | { page: "journal" }
  | { page: "rhythms" }
  | { page: "monitoring"; view: "sources" | "subscriptions"; selected: string | null }
  | {
      page: "roles";
      view: "catalog" | "new" | "review" | "history";
      selected: string | null;
      edit: boolean;
    }
  | { page: "life"; view: "scheme" | "links" | "disputes"; selected: string | null }
  | { page: "value"; key: string; talk: boolean }
  | { page: "node"; key: string }
  | { page: "guide"; key: string; threadId: string };

/** The page a subPath names; an empty one opens «Нужен ты». */
export function route(subPath: string) {
  const [head, a = "", b = "", c = ""] = subPath.split("/").map(decodeURIComponent);
  if (head === "monitoring")
    return {
      page: "monitoring",
      view: a === "sources" ? a : "subscriptions",
      selected: subPath.split("/").slice(2).map(decodeURIComponent).join("/") || null,
    } satisfies Route;
  if (head === "roles") {
    const view = a === "new" || a === "review" || a === "history" ? a : "catalog";
    const selected =
      view === "new" ? null : view === "catalog" ? (a === "catalog" && b ? b : null) : b || null;
    return {
      page: "roles",
      view,
      selected,
      edit: view === "catalog" && a === "catalog" && Boolean(b) && c === "edit",
    } satisfies Route;
  }
  if (head === "journal") return { page: "journal" } satisfies Route;
  if (head === "rhythms") return { page: "rhythms" } satisfies Route;
  if (head === "life")
    return {
      page: "life",
      view: a === "links" ? "links" : a === "disputes" ? "disputes" : "scheme",
      selected: a === "scheme" && b ? b : null,
    } satisfies Route;
  if (head === "v" && a) return { page: "value", key: a, talk: b === "talk" } satisfies Route;
  if (head === "n" && a) return { page: "node", key: a } satisfies Route;
  if (head === "g" && a && b) return { page: "guide", key: a, threadId: b } satisfies Route;
  return { page: "need" } satisfies Route;
}
const routeKey = (at: Route) =>
  at.page === "value" || at.page === "node" || at.page === "guide" ? at.key : null;

export const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** Runs an action, says when it is under way and what went wrong. */
export function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (act: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    return act()
      .catch((cause) => setError(message(cause)))
      .finally(() => setBusy(false));
  };
  return { busy, error, run };
}
export const Failure = ({ error }: { error: string | null }) =>
  error ? <p role="alert">Не получилось: {error}</p> : null;

const svg = (body: ReactNode, size = 14) => (
  <svg
    className="gl"
    viewBox={`0 0 ${size} ${size}`}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.3"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {body}
  </svg>
);
export const I = {
  chev: (
    <svg
      width="10"
      height="10"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4.5 2.5 8 6l-3.5 3.5" />
    </svg>
  ),
  activity: svg(<path d="M1 7h3l2-5 2 10 2-5h3" />),
  roles: svg(
    <>
      <rect x="1.8" y="2.6" width="10.4" height="8.8" rx="1.7" />
      <circle cx="5.2" cy="6.1" r="1.25" />
      <path d="M3.4 9.3c.3-.9 1-1.4 1.8-1.4s1.5.5 1.8 1.4M8.7 5.7h1.7M8.7 8h1.7" />
    </>,
  ),
  rhythm: svg(
    <>
      <path d="M2 9.5h10M3.5 9.5v2M7 9.5v2M10.5 9.5v2" />
      <circle cx="3.5" cy="5" r="1.4" />
      <circle cx="10.5" cy="5" r="1.4" />
    </>,
  ),
  duty: svg(<circle cx="7" cy="7" r="4.3" />),
  moon: svg(<path d="M11.4 8.3A4.9 4.9 0 1 1 5.7 2.6a3.9 3.9 0 0 0 5.7 5.7Z" />),
  sprout: svg(
    <>
      <path d="M7 12.6V7.6" />
      <path d="M7 8.2C7 5.6 5.3 4.2 2.4 4.2c0 2.7 1.7 4 4.6 4Z" />
      <path d="M7 6.6c0-2.2 1.5-3.5 4.4-3.5 0 2.4-1.5 3.7-4.4 3.5Z" />
    </>,
  ),
  warn: (
    <svg
      className="wm"
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7 2.2 12.6 11.8H1.4Z" />
      <path d="M7 6v2.6" />
      <circle cx="7" cy="10.1" r=".4" fill="currentColor" />
    </svg>
  ),
  life: svg(
    <>
      <circle cx="7" cy="7" r="5.2" />
      <circle cx="7" cy="7" r="1.6" fill="currentColor" stroke="none" />
    </>,
  ),
  panel: (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      aria-hidden="true"
    >
      <rect x="2" y="3" width="12" height="10" rx="2" />
      <path d="M10 3v10" />
    </svg>
  ),
  filter: (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 3h10L8.3 7.4v3.4l-2.6 1V7.4Z" />
    </svg>
  ),
  out: (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4.5 2.5h5v5M9.5 2.5 3 9" />
    </svg>
  ),
  user: (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="7" cy="4.8" r="2.3" />
      <path d="M2.6 12c.5-2.3 2.2-3.4 4.4-3.4s3.9 1.1 4.4 3.4" />
    </svg>
  ),
  book: (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 2.5h7a1 1 0 0 1 1 1v8H4a1 1 0 0 1-1-1Z" />
      <path d="M5.5 5h3M5.5 7.2h3" />
    </svg>
  ),
};

/** The colour of a state, −2…2. */
export const stateColor = (s: number) => `var(--s${s + 2})`;

/** A value's diamond filled with its state (empty: no assessment, dashed: a draft title); a goal's circle with its distance; a limit's crossed circle. */
export function ValueGlyph({ node, s = node.assessment?.s }: { node: Node; s?: number | null }) {
  if (node.kind === "value" && node.parentKey === null) return I.life;
  if (node.kind === "limit")
    return svg(
      <>
        <circle cx="7" cy="7" r="4.6" strokeDasharray="2 2.2" />
        <path d="M4.6 9.4 9.4 4.6" />
      </>,
    );
  if (node.kind === "goal") {
    const part = node.progress
      ? Math.max(4, Math.min(100, (100 * node.progress.value) / node.progress.target))
      : 0;
    return (
      <svg className="gl" viewBox="0 0 14 14" fill="none" strokeWidth="1.6" aria-hidden="true">
        <circle cx="7" cy="7" r="4.4" stroke="currentColor" opacity=".45" />
        {part > 0 && (
          <circle
            cx="7"
            cy="7"
            r="4.4"
            stroke="var(--pri)"
            pathLength="100"
            strokeDasharray={`${part} 100`}
            strokeLinecap="round"
            transform="rotate(-90 7 7)"
          />
        )}
      </svg>
    );
  }
  const fill = s == null ? "none" : stateColor(s);
  return (
    <svg
      className="gl"
      viewBox="0 0 14 14"
      fill={fill}
      stroke={s == null ? "currentColor" : fill}
      strokeWidth="1.3"
      strokeLinejoin="round"
      strokeDasharray={node.draftTitle ? "2 1.7" : undefined}
      aria-hidden="true"
    >
      <path d="M7 2 12 7 7 12 2 7Z" />
    </svg>
  );
}
export const DutyGlyph = ({ node }: { node: Node }) =>
  node.sprout ? I.sprout : node.level === "спит" ? I.moon : I.duty;
export const Glyph = ({ node }: { node: Node }) =>
  node.kind === "responsibility" ? <DutyGlyph node={node} /> : <ValueGlyph node={node} />;

/** Five steps of a state, filled up to it in its colour; empty when there is no assessment. */
export function StateBar({ s, big = false }: { s: number | null | undefined; big?: boolean }) {
  return (
    <span className={`sb${big ? " big" : ""}${s == null ? " none" : ""}`} aria-hidden="true">
      {[0, 1, 2, 3, 4].map((step) => (
        <i
          key={step}
          style={s != null && step <= s + 2 ? { background: stateColor(s) } : undefined}
        />
      ))}
    </span>
  );
}

/** A value as a chip that opens it. */
export function Chip({ ix, k, actions }: { ix: Index; k: string; actions: Actions }) {
  const node = ix.node(k);
  if (!node) return null;
  return (
    <button
      type="button"
      className="tag2"
      onClick={() => actions.go(node.kind === "responsibility" ? `n/${k}` : `v/${k}`)}
    >
      <Glyph node={node} />
      {node.title}
    </button>
  );
}

export type SideProps = {
  board: Board;
  queue: Queue;
  threads: Threads;
  now: number;
  ui: Ui;
  setUi(next: Ui): void;
  subPath: string;
  actions: Actions;
  roles?: { pending: number; appliedToday: number };
};

export const flip = (keys: ReadonlySet<string>, key: string) => {
  const next = new Set(keys);
  if (!next.delete(key)) next.add(key);
  return next;
};

/** The chevron that folds a row of a tree; an empty place when nothing lies inside. */
export function Twist({
  id,
  hasKids,
  open,
  ui,
  setUi,
}: {
  id: string;
  hasKids: boolean;
  open: boolean;
  ui: Ui;
  setUi(next: Ui): void;
}) {
  return hasKids ? (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus -- sits in the row button, which cannot hold a second focusable control
    <span
      className="tw"
      role="button"
      aria-label={open ? "Свернуть" : "Развернуть"}
      onClick={(event) => {
        event.stopPropagation();
        setUi({ ...ui, flipped: flip(ui.flipped, id) });
      }}
    >
      {I.chev}
    </span>
  ) : (
    <span className="tw" />
  );
}

export function Sidebar({
  board,
  queue,
  threads,
  now,
  ui,
  setUi,
  subPath,
  actions,
  roles,
}: SideProps) {
  const rolesInfo = roles ?? { pending: 0, appliedToday: 0 };
  const ix = new Index(board, now);
  const at = route(subPath);
  const selected = routeKey(at);
  const need = queue.count;
  const today = journalToday(ix);
  const values = ui.lens === "values";
  const lens =
    at.page === "node" || at.page === "rhythms"
      ? "duties"
      : at.page === "value" || at.page === "life"
        ? "values"
        : null;
  useEffect(() => {
    if (lens && lens !== ui.lens) setUi({ ...ui, lens });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the lens follows navigation only, or it would undo the owner's own switch
  }, [subPath]);
  const twist = (id: string, hasKids: boolean, open: boolean) => (
    <Twist id={id} hasKids={hasKids} open={open} ui={ui} setUi={setUi} />
  );
  const valueRow = (row: ValueRow) => {
    const node = row.node;
    const sleep = node.kind !== "limit" && node.level === "спит";
    const state = node.assessment ? ix.word(node.assessment.s) : "нет оценки";
    const tip = `${node.title} — ${{ value: "ценность", goal: "цель", limit: "ограничение", responsibility: "" }[node.kind]}${node.kind === "limit" ? "" : `, ${state}, ${node.level ?? "спит"}`}${node.draftTitle ? ", название черновое" : ""}`;
    return (
      <button
        key={row.id}
        type="button"
        className={`row${sleep ? " zz" : ""}${row.open ? " open" : ""}${selected === node.key ? " sel" : ""}`}
        style={{ paddingLeft: 4 + (row.depth + 1) * 13 }}
        title={tip}
        onClick={() => {
          if (row.hasKids && !row.open) setUi({ ...ui, flipped: flip(ui.flipped, row.id) });
          actions.go(`v/${node.key}`);
        }}
      >
        {twist(row.id, row.hasKids, row.open)}
        <ValueGlyph node={node} />
        <span className="ti">{node.title}</span>
        <span className="mk">
          {row.focus && (
            <span className="fxm" title="В фокусе">
              ◎
            </span>
          )}
          {row.insideBad.length > 0 && (
            <i
              className="dot"
              style={{ opacity: 0.6 }}
              title={`Внутри не в порядке: ${row.insideBad.join(", ")}`}
            />
          )}
          {row.dispute && (
            <span className="spm" title="Открытый спор">
              ⟷
            </span>
          )}
          {row.multi.length > 0 && (
            <span className="multi" title={`Лежит внутри: ${row.multi.join(", ")}`}>
              в {row.multi.length}
            </span>
          )}
        </span>
      </button>
    );
  };
  let list: ReactNode = null;
  if (values) {
    const { rows, limits } = valueRows(ix, ui, selected);
    const open = board.disputes.filter((dispute) => !dispute.principle).length;
    const life = at.page === "life";
    const filtered = ui.query.trim() !== "" || ui.important;
    const review = board.reviews?.today && !board.reviews.today.done;
    list =
      rows.length || limits.length || !filtered ? (
        <>
          {!filtered && (
            <>
              <button
                type="button"
                className={`row top${life && at.view !== "disputes" ? " sel" : ""}`}
                style={{ paddingLeft: 22 }}
                title="Главная ценность: схема, обзоры, проработка"
                onClick={() => actions.go("life")}
              >
                {I.life}
                <span className="ti">Жизнь целиком</span>
                <span className="mk">{review && <span className="cnt soft">обзор дня</span>}</span>
              </button>
              <button
                type="button"
                className={`row top${life && at.view === "disputes" ? " sel" : ""}`}
                style={{ paddingLeft: 22 }}
                onClick={() => actions.go("life/disputes")}
              >
                <span className="gl" style={{ fontSize: 11, lineHeight: "14px" }}>
                  ⟷
                </span>
                <span className="ti">Споры</span>
                <span className="mk">
                  {open > 0 && (
                    <span className="cnt soft">
                      {counted(open, "открыт", "открыто", "открыто")}
                    </span>
                  )}
                </span>
              </button>
            </>
          )}
          {rows.map(valueRow)}
          {limits.length > 0 && (
            <>
              <div className="grp">
                Ограничения<span>{limits.filter((row) => row.depth === 0).length}</span>
              </div>
              {limits.map(valueRow)}
            </>
          )}
        </>
      ) : (
        <p className="empty">{ui.query.trim() ? "Ничего не нашлось." : "Здесь всё спокойно."}</p>
      );
  }

  return (
    <div className="nx nx-side">
      <style>{SCREEN_CSS}</style>
      <div className="t-top">
        <input
          className="search"
          type="search"
          value={ui.query}
          onChange={(event) => setUi({ ...ui, query: event.target.value })}
          placeholder={values ? "Найти ценность" : "Найти узел"}
          aria-label={values ? "Найти ценность" : "Найти узел"}
        />
        <button
          type="button"
          className={`ibtn${ui.important ? " on" : ""}`}
          aria-pressed={ui.important}
          title={
            values
              ? "Только важное: не в порядке, в фокусе, открытые споры, черновые названия"
              : "Только важное: вопросы, беды и ростки"
          }
          onClick={() => setUi({ ...ui, important: !ui.important })}
        >
          {I.filter}
        </button>
      </div>
      <button
        type="button"
        className={`pin${at.page === "need" ? " sel" : ""}`}
        onClick={() => actions.go("")}
      >
        {I.user}
        <span>Нужен ты</span>
        {queue.open.length > need && (
          <span className="extra" title="Другие карточки">
            +{queue.open.length - need}
          </span>
        )}
        {need > 0 && <span className="cnt">{need}</span>}
      </button>
      <button
        type="button"
        className={`pin${at.page === "journal" ? " sel" : ""}`}
        onClick={() => actions.go("journal")}
      >
        {I.book}
        <span>Журнал</span>
        {today > 0 && <span className="cnt soft">{today} сегодня</span>}
      </button>
      <button
        type="button"
        className={`pin${at.page === "rhythms" ? " sel" : ""}`}
        onClick={() => actions.go("rhythms")}
      >
        {I.rhythm}
        <span>Ритмы</span>
      </button>
      <button
        type="button"
        className={`pin${at.page === "monitoring" ? " sel" : ""}`}
        onClick={() => actions.go("monitoring")}
      >
        {I.activity}
        <span>Мониторинг</span>
      </button>
      <button
        type="button"
        className={`pin${at.page === "roles" ? " sel" : ""}`}
        onClick={() => actions.go(rolesInfo.pending > 0 ? "roles/review" : "roles")}
      >
        {I.roles}
        <span>Роли</span>
        {rolesInfo.appliedToday > 0 && (
          <span className="rl-today" title="Применено пересмотром сегодня">
            {rolesInfo.appliedToday} сегодня
          </span>
        )}
        {rolesInfo.pending > 0 && (
          <span
            className="cnt"
            aria-label={`${counted(rolesInfo.pending, "предложение", "предложения", "предложений")} пересмотра`}
          >
            {rolesInfo.pending}
          </span>
        )}
      </button>
      <div className="seg" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={values}
          className={values ? "on" : ""}
          onClick={() => setUi({ ...ui, lens: "values" })}
        >
          Ценности
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={!values}
          className={values ? "" : "on"}
          onClick={() => setUi({ ...ui, lens: "duties" })}
        >
          Ответственности
        </button>
      </div>
      {values ? (
        <div className="list">{list}</div>
      ) : (
        <DutyList
          ix={ix}
          ui={ui}
          setUi={setUi}
          selected={at.page === "node" ? selected : null}
          threads={threads}
          go={actions.go}
        />
      )}
    </div>
  );
}

export type PageProps = {
  board: Board;
  queue: Queue;
  threads: Threads;
  now: number;
  subPath: string;
  actions: Actions;
  chat: Chat;
  ui: Ui;
  setUi(next: Ui): void;
  roles?: RolesQuery;
};

/** The head of the centre: where it is, what it is, and its buttons. */
export function Head({
  crumb,
  title,
  children,
  onCard,
}: {
  crumb?: string;
  title: ReactNode;
  children?: ReactNode;
  onCard?: () => void;
}) {
  return (
    <div className="c-head">
      <div className="tt">
        {crumb && <div className="crumb">{crumb}</div>}
        <h2>{title}</h2>
      </div>
      {children}
      {onCard && (
        <button
          type="button"
          className="ibtn cardbtn"
          title="Карточка"
          aria-label="Карточка"
          onClick={onCard}
        >
          {I.panel}
        </button>
      )}
    </div>
  );
}

const emptyRolesQuery: RolesQuery = {
  data: undefined,
  error: null,
  refetch() {},
};

/** The centre and, beside it, the card of what it shows; on a narrow page the card slides over by its button. */
export function Page({
  board,
  queue,
  threads,
  now,
  subPath,
  actions,
  chat,
  ui,
  setUi,
  roles = emptyRolesQuery,
}: PageProps) {
  const ix = new Index(board, now);
  const at = route(subPath);
  const [card, setCard] = useState(false);
  const linked = at.page === "life" ? at.selected : null;
  const [picked, setPicked] = useState<string | null>(linked);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- navigation closes the card; a key would remount the whole page and lose its state
    setCard(false);
    setPicked(linked);
  }, [subPath, linked]);
  const toggle = () => setCard(!card);
  let centre: ReactNode;
  let side: ReactNode = null;
  let wide = false;
  if (at.page === "need") centre = <NeedPage ix={ix} queue={queue} actions={actions} />;
  else if (at.page === "monitoring")
    centre = (
      <Monitoring board={board} now={now} view={at.view} selected={at.selected} actions={actions} />
    );
  else if (at.page === "roles")
    centre = <RolesPage roles={roles} at={at} threads={threads} now={now} actions={actions} />;
  else if (at.page === "journal") centre = <JournalPage ix={ix} actions={actions} />;
  else if (at.page === "rhythms")
    centre = <RhythmsPage ix={ix} ui={ui} setUi={setUi} actions={actions} />;
  else if (at.page === "life") {
    centre = (
      <LifePage
        ix={ix}
        view={at.view}
        actions={actions}
        selected={picked}
        onSelect={setPicked}
        onCard={toggle}
      />
    );
    wide = at.view === "scheme";
  } else {
    const node = ix.node(at.page === "guide" && at.key === "life" ? (ix.root ?? "") : at.key);
    if (!node) centre = <Gone actions={actions} />;
    else if (at.page === "guide") {
      centre = (
        <GuidePage
          ix={ix}
          node={node}
          threadId={at.threadId}
          actions={actions}
          chat={chat}
          onCard={toggle}
        />
      );
      side =
        node.key === ix.root ? (
          <LifeCard ix={ix} actions={actions} />
        ) : node.kind === "responsibility" ? (
          <DutyCard ix={ix} node={node} actions={actions} threads={threads} />
        ) : (
          <ValueCard ix={ix} node={node} actions={actions} />
        );
    } else if (node.kind === "responsibility") {
      centre = <DutyPage ix={ix} node={node} actions={actions} chat={chat} onCard={toggle} />;
      side = <DutyCard ix={ix} node={node} actions={actions} threads={threads} />;
    } else if (node.key === ix.root) {
      centre = (
        <LifePage
          ix={ix}
          view="scheme"
          actions={actions}
          selected={picked}
          onSelect={setPicked}
          onCard={toggle}
        />
      );
      wide = true;
    } else {
      centre = (
        <ValuePage
          ix={ix}
          node={node}
          talk={at.page === "value" && at.talk}
          actions={actions}
          chat={chat}
          onCard={toggle}
        />
      );
      side = <ValueCard ix={ix} node={node} actions={actions} />;
    }
  }
  const chosen = picked ? ix.node(picked) : undefined;
  if (at.page === "life" && (at.view !== "scheme" || card))
    side =
      chosen && at.view === "scheme" ? (
        <ValueCard ix={ix} node={chosen} actions={actions} />
      ) : (
        <LifeCard ix={ix} actions={actions} />
      );
  return (
    <div className="nx nx-page">
      <style>{SCREEN_CSS}</style>
      <div
        className={`app${side ? "" : " nocard"}${wide ? " wide" : ""}${card ? " cardopen" : ""}`}
      >
        <div className="center">{centre}</div>
        {side && <div className="card">{side}</div>}
      </div>
    </div>
  );
}

function Gone({ actions }: { actions: Actions }) {
  return (
    <>
      <Head title="Узел" />
      <div className="c-body">
        <div className="col">
          <p className="lead">Такого узла больше нет.</p>
          <button type="button" className="btn" onClick={() => actions.go("")}>
            Нужен ты
          </button>
        </div>
      </div>
    </>
  );
}

export function FirstRoot({ actions }: { actions: Actions }) {
  const [title, setTitle] = useState("");
  const { busy, error, run } = useRun();
  return (
    <div className="banner sleep">
      <div className="bt">
        <b>Узлов пока нет.</b> Назови первую ответственность — главную, внутри которой будут
        остальные.
        <input
          className="inp"
          value={title}
          placeholder="Например: Моя жизнь"
          aria-label="Название первой ответственности"
          onChange={(event) => setTitle(event.target.value)}
        />
        <Failure error={error} />
      </div>
      <button
        type="button"
        className="btn pri sm"
        disabled={busy || !title.trim()}
        onClick={() => run(() => actions.createRoot(title.trim()))}
      >
        Создать
      </button>
    </div>
  );
}

export function NeedTab({ queue, actions }: { queue: Queue; actions: Actions }) {
  const first = queue.open[0];
  return (
    <div className="nx nx-tab">
      <style>{SCREEN_CSS}</style>
      <button type="button" className="wait" onClick={() => actions.go("")}>
        <div className="w1">
          <div className="wt">
            {first?.title ?? (queue.loading ? "Загружаю…" : "Никто не ждёт")}
          </div>
          <div className="ws">
            {first ? `${first.label} · ${first.source}` : "Нужен ты"} · Вся очередь (
            {queue.open.length})
          </div>
        </div>
        <span className="go">{I.chev}</span>
      </button>
      {queue.issue && <p role="alert">{queue.issue}</p>}
    </div>
  );
}

/** The tab's icon: a person, with the count of what waits for him in the corner. */
export function NeedGlyph({ count, className }: { count: number; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="6" cy="5.6" r="2.3" />
      <path d="M1.6 13.6c.5-2.3 2.2-3.4 4.4-3.4s3.9 1.1 4.4 3.4" />
      {count > 0 && (
        <>
          <circle cx="12" cy="4.4" r="4.2" fill="var(--primary)" stroke="none" />
          <text
            x="12"
            y="4.4"
            dy=".36em"
            textAnchor="middle"
            fontSize={count > 9 ? 5 : 6.6}
            fontWeight="700"
            fill="var(--primary-foreground)"
            stroke="none"
            fontFamily="system-ui, sans-serif"
          >
            {count > 9 ? "9+" : count}
          </text>
        </>
      )}
    </svg>
  );
}

function JournalRow({ ix, line, actions }: { ix: Index; line: JournalLine; actions: Actions }) {
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState("");
  const { busy, error, run } = useRun();
  const by =
    line.kind === "trigger" && line.value ? (
      <>
        сама, уровень «{line.value.level ?? "спит"}» —{" "}
        <button type="button" className="link" onClick={() => actions.go(`v/${line.value!.key}`)}>
          {line.value.title}
        </button>
      </>
    ) : line.kind === "principle" && line.principle ? (
      <>
        по принципу <span className="q">«{line.principle}»</span>
        {line.dispute ? (
          <>
            {" "}
            —{" "}
            <button type="button" className="link" onClick={() => actions.go("life/disputes")}>
              спор {ix.disputeTitle(line.dispute)}
            </button>
          </>
        ) : line.value ? (
          <>
            {" "}
            —{" "}
            <button
              type="button"
              className="link"
              onClick={() => actions.go(`v/${line.value!.key}`)}
            >
              {line.value.title}
            </button>
          </>
        ) : null}
      </>
    ) : (line.kind === "sprout" || line.kind === "sleep") && line.node ? (
      <button type="button" className="link" onClick={() => actions.go(`n/${line.node!.key}`)}>
        {line.kind === "sprout" ? "открыть росток" : "открыть узел"}
      </button>
    ) : null;
  return (
    <div className={`jr${line.undone ? " undone" : ""}`}>
      <span className="tm">{line.time}</span>
      <span className="what">
        {line.node && (
          <>
            <button
              type="button"
              className="link"
              style={{ fontSize: "inherit" }}
              onClick={() =>
                actions.go(`${line.node!.kind === "responsibility" ? "n" : "v"}/${line.node!.key}`)
              }
            >
              {line.node.title}
            </button>
            :{" "}
          </>
        )}
        {line.text}
      </span>
      {line.undone ? (
        <span className="via">отменено</span>
      ) : line.action && !open ? (
        <button type="button" className="btn sm ghost" onClick={() => setOpen(true)}>
          {line.action}
        </button>
      ) : (
        <span />
      )}
      {by && <span className="by">{by}</span>}
      {line.undone?.words && <span className="by">Ты написал: «{line.undone.words}»</span>}
      {open && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => actions.undo(line.id, words.trim())).then(() => setOpen(false));
          }}
        >
          {line.words && (
            <input
              value={words}
              onChange={(event) => setWords(event.target.value)}
              placeholder="Как правильно? (необязательно)"
              aria-label="Как правильно"
              disabled={busy}
            />
          )}
          <button type="submit" className="btn sm" disabled={busy}>
            {line.action}
          </button>
          <button type="button" className="link" disabled={busy} onClick={() => setOpen(false)}>
            Не надо
          </button>
        </form>
      )}
      {error && (
        <span className="by">
          <Failure error={error} />
        </span>
      )}
    </div>
  );
}

function JournalPage({ ix, actions }: { ix: Index; actions: Actions }) {
  const lines = ix.board.journal.map((entry) => journalLine(ix, entry));
  const byDay = Map.groupBy(lines, (line) => line.day);
  return (
    <>
      <Head title={<>{I.book}Журнал</>} />
      <div className="c-body">
        <div className="col">
          <p className="h1">Журнал</p>
          <p className="lead">Что узлы сделали сами и почему. Отменить можно росток.</p>
          <button
            type="button"
            className="btn sm"
            onClick={() => actions.go("monitoring/subscriptions")}
          >
            Подписки на события {I.chev}
          </button>
          {lines.length === 0 && <p className="lead">Пока пусто: без тебя ничего не решалось.</p>}
          {[...byDay].map(([day, items]) => (
            <Fragment key={day}>
              <div className="jday">{day}</div>
              {items.map((line) => (
                <JournalRow key={line.id} ix={ix} line={line} actions={actions} />
              ))}
            </Fragment>
          ))}
        </div>
      </div>
    </>
  );
}

export function SproutBanner({
  ix,
  node,
  actions,
  inCard = false,
}: {
  ix: Index;
  node: Node;
  actions: Actions;
  inCard?: boolean;
}) {
  const { busy, error, run } = useRun();
  const sprout = node.sprout!;
  const at = localDay(sprout.at);
  const by = sprout.by;
  return (
    <div className={`banner${inCard ? " wrap" : ""}`}>
      {!inCard && <span style={{ color: "var(--sprout)" }}>{I.sprout}</span>}
      <div className="bt">
        <b>Росток.</b> {by ? `Создан узлом «${ix.title(by)}» ` : "Создан системой "}
        {days.format(at)}. Пока не оставишь — только советуется.
        <Failure error={error} />
      </div>
      <button
        type="button"
        className="btn sm green"
        disabled={busy}
        onClick={() => run(() => actions.keepSprout(node.key))}
      >
        Оставить
      </button>
      <button
        type="button"
        className="btn sm ghost"
        disabled={busy}
        onClick={() => run(() => actions.removeSprout(node.key))}
      >
        Убрать
      </button>
    </div>
  );
}

function DutyLead({ ix, node, actions }: { ix: Index; node: Node; actions: Actions }) {
  const { busy, error, run } = useRun();
  const woke = ix.board.valueEvents.filter(
    (event) =>
      event.who === node.key && event.kind === "trigger" && daysAgo(event.at, ix.now) === 0,
  );
  return (
    <>
      {node.sprout && <SproutBanner ix={ix} node={node} actions={actions} />}
      {woke.map((event) => (
        <div key={event.at} className="banner sleep">
          <span style={{ color: "var(--pri)" }}>▶</span>
          <div className="bt">
            <b>Разбудила ценность «{ix.title(event.value)}».</b>{" "}
            {event.text
              .replace(/^Разбудила узел:\s*/, "")
              .replace(/^./, (first) => first.toUpperCase())}
          </div>
          <button type="button" className="btn sm" onClick={() => actions.go(`v/${event.value}`)}>
            Открыть ценность
          </button>
        </div>
      ))}
      {node.level === "спит" && (
        <div className="banner sleep">
          <span style={{ color: "var(--sub)" }}>{I.moon}</span>
          <div className="bt">
            <b>Спит.</b>{" "}
            {node.asleep
              ? `Усыплён ${node.asleep.by === ix.board.owner.id ? "тобой" : "системой"} ${days.format(localDay(node.asleep.at))}.`
              : "Напиши ему — проснётся на этот разговор."}
            <Failure error={error} />
          </div>
          <button
            type="button"
            className="btn sm"
            disabled={busy}
            onClick={() => run(() => actions.setLevel(node.key, "советуется"))}
          >
            Разбудить
          </button>
        </div>
      )}
    </>
  );
}

/** A conversation, or the line that there is none yet with a way to start it. */
export function Conversation({
  threadId,
  lead,
  chat,
  start,
}: {
  threadId: string | null;
  lead: ReactNode;
  chat: Chat;
  start: (() => Promise<unknown>) | null;
}) {
  const { busy, error, run } = useRun();
  if (threadId)
    return (
      <div className="c-chat">{chat({ threadId, lead: <div className="leads">{lead}</div> })}</div>
    );
  return (
    <div className="c-body">
      <div className="leads">{lead}</div>
      <div className="nochat">
        <span>Разговора ещё нет.</span>
        {start && (
          <button type="button" className="btn sm" disabled={busy} onClick={() => run(start)}>
            Начать разговор
          </button>
        )}
      </div>
      <div className="nochat">
        <Failure error={error} />
      </div>
    </div>
  );
}

function DutyPage({
  ix,
  node,
  actions,
  chat,
  onCard,
}: {
  ix: Index;
  node: Node;
  actions: Actions;
  chat: Chat;
  onCard(): void;
}) {
  return (
    <>
      <Head
        crumb={ix
          .trail(node.key)
          .map((parent) => parent.title)
          .join(" › ")}
        title={
          <>
            <DutyGlyph node={node} />
            {node.title}
          </>
        }
        onCard={onCard}
      >
        {node.threadId && (
          <button
            type="button"
            className="btn ghost"
            title="Открыть в обычном виде BB"
            aria-label="Открыть в обычном виде BB"
            onClick={() => actions.openThread(node.threadId!)}
          >
            {I.out}
          </button>
        )}
      </Head>
      <Conversation
        threadId={node.threadId}
        lead={<DutyLead ix={ix} node={node} actions={actions} />}
        chat={chat}
        start={node.level === "спит" ? null : () => actions.talk(node.key)}
      />
    </>
  );
}

function GuidePage({
  ix,
  node,
  threadId,
  actions,
  chat,
  onCard,
}: {
  ix: Index;
  node: Node;
  threadId: string;
  actions: Actions;
  chat: Chat;
  onCard(): void;
}) {
  const life = node.key === ix.root;
  return (
    <>
      <Head
        crumb="Проработка"
        title={
          <>
            <ValueGlyph node={node} />
            {ix.title(node.key)}
          </>
        }
        onCard={onCard}
      >
        <button
          type="button"
          className="btn"
          onClick={() => actions.go(life ? "life" : `v/${node.key}`)}
        >
          ← {life ? "К схеме" : "К ценности"}
        </button>
      </Head>
      <Conversation threadId={threadId} lead={null} chat={chat} start={null} />
    </>
  );
}

const LEVEL_NAMES: Level[] = ["спит", "советуется", "сам"];

export function LevelSection({
  ix,
  node,
  actions,
  value = false,
}: {
  ix: Index;
  node: Node;
  actions: Actions;
  value?: boolean;
}) {
  const [chosen, setChosen] = useState<Level | null>(null);
  const { error, run } = useRun();
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the saved level has arrived, so the optimistic choice ends
  useEffect(() => setChosen(null), [node.level]);
  const level = chosen ?? node.level ?? "спит";
  return (
    <div className="k-sec">
      <h4>Уровень</h4>
      <div className="lv" role="radiogroup" aria-label="Уровень">
        {LEVEL_NAMES.map((step) => (
          <button
            key={step}
            type="button"
            role="radio"
            aria-checked={step === level}
            className={step === level ? "on" : ""}
            disabled={chosen !== null}
            onClick={() => {
              if (step === level) return;
              setChosen(step);
              void run(() => actions.setLevel(node.key, step)).then(() => setChosen(null));
            }}
          >
            {step}
          </button>
        ))}
      </div>
      <p className="hint">
        {value ? LEVELS[level].value : LEVELS[level].duty}
        {node.asleep && level === "спит"
          ? ` Усыплён ${node.asleep.by === ix.board.owner.id ? "тобой" : "системой"} ${days.format(localDay(node.asleep.at))}.`
          : ""}
      </p>
      <Failure error={error} />
    </div>
  );
}

/** The rhythm of a responsibility: the four steps, and as a fifth the own number of days or the label of a BB schedule. A click is the owner's choice. */
export function RhythmSection({ ix, node, actions }: { ix: Index; node: Node; actions: Actions }) {
  const [chosen, setChosen] = useState<Node["rhythm"]>(undefined);
  const { error, run } = useRun();
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the saved rhythm has arrived, so the optimistic choice ends
  useEffect(() => setChosen(undefined), [node.rhythm]);
  const rhythm = chosen === undefined ? (node.rhythm ?? null) : chosen;
  const own = rhythm !== null && !(RHYTHMS as readonly unknown[]).includes(rhythm);
  return (
    <div className="k-sec">
      <h4>Ритм{node.rhythmBy && <span>по поручению</span>}</h4>
      <div className="lv" role="radiogroup" aria-label="Ритм">
        {[...RHYTHMS, ...(own ? [rhythm] : [])].map((step) => (
          <button
            key={step}
            type="button"
            role="radio"
            aria-checked={step === rhythm}
            className={step === rhythm ? "on" : ""}
            disabled={chosen !== undefined}
            onClick={() => {
              const next = step === rhythm ? null : (step as Rhythm);
              setChosen(next);
              void run(() => actions.setRhythm(node.key, next)).then(() => setChosen(undefined));
            }}
          >
            {rhythmName(step)}
          </button>
        ))}
      </div>
      <p className="hint">{rhythmLine(ix, node)}</p>
      <Failure error={error} />
    </div>
  );
}

/** The card's text sections, folded; the first open. */
export function Sections({
  node,
  names,
  nowFirst = false,
}: {
  node: Node;
  names: string[];
  nowFirst?: boolean;
}) {
  const shown = names.filter((name) => node.sections[name]);
  return (
    <>
      {nowFirst && node.now && (
        <details>
          <summary>Сейчас</summary>
          <div className="tx">{node.now}</div>
        </details>
      )}
      {shown.map((name, index) => (
        <details key={name} open={index === 0}>
          <summary>{name}</summary>
          <div className="tx">{node.sections[name]}</div>
        </details>
      ))}
      {!nowFirst && node.now && (
        <details>
          <summary>Сейчас</summary>
          <div className="tx">{node.now}</div>
        </details>
      )}
    </>
  );
}

export const noteUrl = (notes: Board["notes"], node: Node) =>
  `obsidian://open?path=${encodeURIComponent(`${notes.root}/${node.note}`)}`;
export const NoteLink = ({ ix, node, actions }: { ix: Index; node: Node; actions: Actions }) =>
  ix.board.notes.obsidian ? (
    <button
      type="button"
      className="klink"
      title={node.note}
      onClick={() => actions.openUrl(noteUrl(ix.board.notes, node))}
    >
      {I.out}
      <span>Открыть заметку в Obsidian</span>
    </button>
  ) : null;

function Mosaic({ ix, node, actions }: { ix: Index; node: Node; actions: Actions }) {
  const all: Node[] = [];
  const walk = (key: string) => {
    for (const kid of ix.duties(key)) {
      all.push(kid);
      walk(kid.key);
    }
  };
  walk(node.key);
  if (!all.length) return null;
  const kind = (kid: Node) => (kid.sprout ? "m-sprout" : kid.level === "спит" ? "m-sleep" : "");
  const order: Record<string, number> = { "m-sprout": 0, "": 1, "m-sleep": 2 };
  const count = (name: string) => all.filter((kid) => kind(kid) === name).length;
  const words: Record<string, string> = { "m-sprout": "росток", "m-sleep": "спят" };
  return (
    <div className="k-sec">
      <h4>
        Внутри <span>{nodesWord(all.length)}</span>
      </h4>
      <div className="mosaic">
        {all
          .toSorted((a, b) => order[kind(a)]! - order[kind(b)]!)
          .map((kid) => (
            <button
              key={kid.key}
              type="button"
              className={kind(kid)}
              title={`${kid.title}${kind(kid) ? ` — ${words[kind(kid)]}` : ""}`}
              aria-label={kid.title}
              onClick={() => actions.go(`n/${kid.key}`)}
            />
          ))}
      </div>
      <div className="legend">
        {Object.entries(words).map(([name, word]) =>
          count(name) ? (
            <span key={name}>
              <i
                style={
                  name === "m-sleep"
                    ? { border: "1px solid var(--line)" }
                    : {
                        background: "var(--sprout)",
                      }
                }
              />
              {word} {count(name)}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

export function DutyCard({
  ix,
  node,
  actions,
  threads,
  inThread = false,
}: {
  ix: Index;
  node: Node;
  actions: Actions;
  threads: Threads;
  inThread?: boolean;
}) {
  const serves = ix.outs(node.key).filter((link) => ix.node(link.to)?.kind !== "responsibility");
  const trail = ix.trail(node.key);
  return (
    <>
      <div className="k-head">
        <div className="kt">
          <DutyGlyph node={node} />
          {node.title}
        </div>
        <div className="ks">
          <span>{node.sprout ? "росток" : "ответственность"}</span>
          <span>{trail.length ? trail.map((parent) => parent.title).join(" › ") : "корень"}</span>
        </div>
      </div>
      {inThread && (
        <div className="k-sec" style={{ padding: "8px 16px" }}>
          <button type="button" className="btn sm" onClick={() => actions.go(`n/${node.key}`)}>
            ← Открыть в «Узлах»
          </button>
        </div>
      )}
      {node.sprout && (
        <div className="k-sec">
          <SproutBanner ix={ix} node={node} actions={actions} inCard />
        </div>
      )}
      <LevelSection ix={ix} node={node} actions={actions} />
      <RhythmSection ix={ix} node={node} actions={actions} />
      <FocusSection ix={ix} node={node} actions={actions} />
      {serves.length > 0 && (
        <div className="k-sec">
          <h4>На что влияет</h4>
          <div className="tags">
            {serves.map((link) => (
              <Chip key={link.id} ix={ix} k={link.to} actions={actions} />
            ))}
          </div>
        </div>
      )}
      {node.threadId && (
        <ThreadSubscriptions board={ix.board} threadId={node.threadId} actions={actions} />
      )}
      <DutyTimes node={node} threads={threads} now={ix.now} />
      <Mosaic ix={ix} node={node} actions={actions} />
      <Sections
        node={node}
        names={[
          "Что это",
          "Зачем",
          "Как видно, что хорошо",
          "Что мешает",
          "Можно без вопроса",
          "Только с тобой",
          "По ритму",
          "Где живёт",
        ]}
      />
      {node.principles && node.principles.length > 0 && (
        <div className="k-sec">
          <h4>
            Принципы<span>{node.principles.length}</span>
          </h4>
          {node.principles.map((principle) => (
            <div key={principle.text} className="pr">
              {principle.text}
              {principle.from && (
                <small>
                  из{" "}
                  {principle.from
                    .replace(/^\[\[|\]\]$/g, "")
                    .split("|")[0]!
                    .split("/")
                    .at(-1)}
                </small>
              )}
            </div>
          ))}
        </div>
      )}
      <NoteLink ix={ix} node={node} actions={actions} />
    </>
  );
}
