import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { isUnread, isWorking, type Attention } from "./attention";
import { clock, days, type Node } from "./board";
import { daysAgo, type Index, type Ui } from "./nodes";

export type NodeThread = Pick<
  PluginSidebarThread,
  | "id"
  | "parentThreadId"
  | "status"
  | "activity"
  | "hasPendingInteraction"
  | "queuedWork"
  | "isUnread"
  | "lastReadAt"
  | "latestAttentionAt"
  | "indicator"
  | "createdAt"
>;

/** BB's active threads and the plugin's attention records; nothing is known while either is still loading or failed. */
export type Threads =
  | { status: "loading" | "error" }
  | {
      status: "ready";
      byId: ReadonlyMap<string, NodeThread>;
      attention: ReadonlyMap<string, Attention>;
    };

/**
 * What a node's thread last did. `at` is the newest of BB's `latestAttentionAt` (a root's finished turn, any
 * thread's failure, the creation) and the plugin's `resultAt` (the last answer of a finished turn). Reading a
 * thread, the collector's ticks and the export change neither. A working thread is `failed` when its last turn
 * failed and only work that turn started is still alive. `last` is a subthread's mark newer than its answer or
 * creation: an earlier failure, with nothing known about the turns after it.
 */
export type Activity =
  | { state: "none" }
  | { state: "unknown" }
  | { state: "waiting" }
  | { state: "working"; failed: boolean }
  | {
      state: "failed" | "answered" | "silent" | "last" | "created";
      at: number;
      unread: boolean;
    };

const NONE: Activity = { state: "none" };
const UNKNOWN: Activity = { state: "unknown" };
const WAITING: Activity = { state: "waiting" };
const WORKING: Activity = { state: "working", failed: false };
const BROKEN: Activity = { state: "working", failed: true };

export function activity(node: Node, threads: Threads) {
  if (!node.threadId) return NONE;
  if (threads.status !== "ready") return null;
  const thread = threads.byId.get(node.threadId);
  if (!thread) return UNKNOWN;
  if (thread.hasPendingInteraction) return WAITING;
  if (isWorking(thread)) return thread.status === "error" ? BROKEN : WORKING;
  const record = threads.attention.get(thread.id);
  const result = record?.resultAt ?? null;
  const at = Math.max(thread.latestAttentionAt, result ?? 0);
  const settled: Activity = {
    state:
      thread.status === "error"
        ? "failed"
        : thread.latestAttentionAt <= (result ?? thread.createdAt)
          ? result === null
            ? "created"
            : "answered"
          : thread.parentThreadId !== null
            ? "last"
            : result === null || record?.quietAttentionAt === thread.latestAttentionAt
              ? "silent"
              : "answered",
    at,
    unread: isUnread(thread, record),
  };
  return settled;
}

export type Bucket = "today" | "yesterday" | "week" | "earlier" | "none";

const weekStart = (now: number) => {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day.getTime();
};

/** The group of a moment by the local calendar: today, yesterday (also on a Monday), the rest of this week from Monday, earlier. */
export function bucket(at: number | null, now: number) {
  if (at === null) return "none" satisfies Bucket;
  const ago = daysAgo(at, now);
  if (ago <= 0) return "today" satisfies Bucket;
  if (ago === 1) return "yesterday" satisfies Bucket;
  return (at >= weekStart(now) ? "week" : "earlier") satisfies Bucket;
}

const BUCKETS: Record<Bucket, string> = {
  today: "Сегодня",
  yesterday: "Вчера",
  week: "На этой неделе",
  earlier: "Раньше",
  none: "Без даты",
};

const MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const numeric = new Intl.DateTimeFormat("ru", {
  day: "2-digit",
  month: "2-digit",
  year: "2-digit",
});
const full = new Intl.DateTimeFormat("ru", { day: "numeric", month: "long", year: "numeric" });
const sameYear = (a: number, b: number) => new Date(a).getFullYear() === new Date(b).getFullYear();

/**
 * A moment in a row, as a day and a time: today only the time, yesterday «вчера», this year «5 дек», another year
 * «05.12.25». Under a group heading the day is the heading's, so today and yesterday carry none and this week a weekday.
 */
export function stamp(at: number, now: number, grouped = false) {
  const group = bucket(at, now);
  const date = new Date(at);
  const day =
    group === "today" || (grouped && group === "yesterday")
      ? null
      : group === "yesterday"
        ? "вчера"
        : grouped && group === "week"
          ? WEEKDAYS[date.getDay()]!
          : sameYear(at, now)
            ? `${date.getDate()} ${MONTHS[date.getMonth()]}`
            : numeric.format(at);
  return { day, time: clock.format(at) };
}

/** «сегодня в 14:32», «вчера в 22:00», «5 декабря в 14:32», «5 декабря 2025 г. в 14:32». */
export function exact(at: number, now: number) {
  const ago = daysAgo(at, now);
  const day =
    ago <= 0
      ? "сегодня"
      : ago === 1
        ? "вчера"
        : sameYear(at, now)
          ? days.format(at)
          : full.format(at);
  return `${day} в ${clock.format(at)}`;
}

/** What the thread last did, in words with the exact moment. */
export function activityWords(act: Activity | null, now: number) {
  if (!act) return "Тред: данные ещё не получены";
  if (act.state === "none") return "Треда нет";
  if (act.state === "unknown") return "Тред не найден в списке BB: скрыт, в архиве или удалён";
  if (act.state === "waiting") return "Тред ждёт твоего ответа";
  if (act.state === "working")
    return act.failed
      ? "Тред: последний ход завершился сбоем, фоновая работа ещё идёт"
      : "Тред работает сейчас";
  const word = {
    failed: "сбой",
    answered: "последний ответ",
    silent: "ход без ответа",
    last: "последняя активность",
    created: "создан, ответов ещё не было,",
  }[act.state];
  return `Тред: ${word} ${exact(act.at, now)}${act.unread ? ", не прочитано" : ""}`;
}

export const changedWords = (node: Node, now: number) =>
  node.changedAt == null
    ? "Карточка: время изменения неизвестно"
    : `Карточка изменена ${exact(node.changedAt, now)}`;

export type ChronoRow = {
  node: Node;
  /** The branch from the nearest parent up, without the root of the tree. */
  branch: string[];
  activity: Activity | null;
  at: number | null;
  focus: boolean;
};
export type ChronoGroup = { id: Bucket; title: string; rows: ChronoRow[] };

const LIVE: Partial<Record<Activity["state"], number>> = { waiting: 0, working: 1 };

/**
 * Every responsibility once, newest first, grouped by the local calendar. By activity a thread that waits for the
 * owner or works now leads today; a node without a moment goes to «Без даты». Equal moments keep the order of titles.
 */
export function chronology(
  ix: Index,
  ui: Ui,
  order: "activity" | "changed",
  threads: Threads,
  now: number,
) {
  const query = ui.query.trim().toLowerCase();
  const rows = ix.board.nodes
    .filter(
      (node) =>
        node.kind === "responsibility" &&
        (query
          ? node.title.toLowerCase().includes(query)
          : !ui.important || Boolean(node.sprout) || Boolean(ix.focus(node.key))),
    )
    .map((node) => {
      const act = activity(node, threads);
      const live = act && act.state in LIVE;
      return {
        node,
        branch: ix
          .trail(node.key)
          .filter((parent) => parent.parentKey !== null)
          .map((parent) => parent.title)
          .reverse(),
        activity: act,
        at:
          order === "changed"
            ? (node.changedAt ?? null)
            : live
              ? now
              : act && "at" in act
                ? act.at
                : null,
        focus: Boolean(ix.focus(node.key)),
      } satisfies ChronoRow;
    })
    .toSorted(
      (a, b) =>
        (order === "activity"
          ? (LIVE[a.activity?.state ?? "none"] ?? 2) - (LIVE[b.activity?.state ?? "none"] ?? 2)
          : 0) ||
        (b.at ?? -Infinity) - (a.at ?? -Infinity) ||
        a.node.title.localeCompare(b.node.title, "ru") ||
        a.node.key.localeCompare(b.node.key),
    );
  const groups = Map.groupBy(rows, (row) => bucket(row.at, now));
  return (Object.keys(BUCKETS) as Bucket[]).flatMap((id) =>
    groups.has(id) ? [{ id, title: BUCKETS[id], rows: groups.get(id)! } satisfies ChronoGroup] : [],
  );
}
