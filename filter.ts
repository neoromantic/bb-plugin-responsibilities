import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { isUnread, isWorking, type Attention } from "./attention";

export type Filter = "all" | "recent" | "working" | "needs" | "quiet" | "managers";

export const FILTERS: readonly { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "recent", label: "Recent" },
  { id: "working", label: "Working" },
  { id: "needs", label: "Needs you" },
  { id: "quiet", label: "Quiet" },
  { id: "managers", label: "Managers" },
];

type Thread = Pick<
  PluginSidebarThread,
  | "id"
  | "parentThreadId"
  | "sectionId"
  | "projectId"
  | "isHidden"
  | "isPinned"
  | "createdAt"
  | "status"
  | "activity"
  | "hasPendingInteraction"
  | "queuedWork"
  | "isUnread"
  | "lastReadAt"
  | "latestAttentionAt"
  | "indicator"
>;

/** The marks on a row: a question or approval, a failure, a failed queued message, or an unread result. */
export const needsYou = (thread: Thread, attention: Attention | undefined) =>
  thread.hasPendingInteraction ||
  thread.status === "error" ||
  thread.queuedWork === "failed" ||
  isUnread(thread, attention);

export const RECENT_DEFAULTS = { hours: 48, minimum: 14 };

/** BB's Pinned section: the pinned threads and all their descendants. No filter touches it. */
export function pinnedThreads(threads: readonly Thread[]) {
  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  const pinned = (thread: Thread) => {
    for (let at: Thread | undefined = thread; at; at = byId.get(at.parentThreadId ?? ""))
      if (at.isPinned) return true;
    return false;
  };
  return new Set(threads.filter(pinned).map((thread) => thread.id));
}

/**
 * The threads a filter keeps: every match with its ancestors up to the root,
 * so a match stays in its place in the tree, plus the open thread. Null keeps
 * everything. Pinned threads never match; Recent leaves out the threads hidden
 * from it, even the open one.
 */
export function visibleThreads(
  filter: Filter,
  threads: readonly Thread[],
  attention: ReadonlyMap<string, Attention>,
  managers: ReadonlySet<string>,
  openThreadId: string | null,
  recent: { now: number; hours: number; minimum: number },
) {
  if (filter === "all") return null;
  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  const pinned = pinnedThreads(threads);
  const listed = threads.filter((thread) => !thread.isHidden && !pinned.has(thread.id));
  const hidden = (id: string) => filter === "recent" && !!attention.get(id)?.recentHiddenAt;
  const running = (thread: Thread) => thread.status === "active";
  const activeAt = (thread: Thread) =>
    Math.max(thread.latestAttentionAt, attention.get(thread.id)?.resultAt ?? 0);
  const newest =
    filter === "recent"
      ? listed
          .filter((thread) => !hidden(thread.id))
          .toSorted(
            (left, right) =>
              Number(running(right)) - Number(running(left)) ||
              (running(left) ? 0 : activeAt(right) - activeAt(left)) ||
              right.createdAt - left.createdAt,
          )
      : [];
  const cutoff = recent.now - recent.hours * 3_600_000;
  const fresh = newest.findIndex((thread) => !running(thread) && activeAt(thread) < cutoff);
  const recentIds = new Set(
    newest
      .slice(0, Math.max(fresh === -1 ? newest.length : fresh, recent.minimum))
      .map((thread) => thread.id),
  );
  const matches = (thread: Thread) =>
    filter === "recent"
      ? recentIds.has(thread.id)
      : filter === "working"
        ? isWorking(thread)
        : filter === "needs"
          ? needsYou(thread, attention.get(thread.id))
          : filter === "quiet"
            ? !isWorking(thread) && !needsYou(thread, attention.get(thread.id))
            : managers.has(thread.id);
  const visible = new Set<string>();
  const keep = (id: string | null) => {
    for (
      let thread = id === null ? undefined : byId.get(id);
      thread && !visible.has(thread.id);
      thread = thread.parentThreadId === null ? undefined : byId.get(thread.parentThreadId)
    )
      visible.add(thread.id);
  };
  for (const thread of listed) if (matches(thread)) keep(thread.id);
  if (!pinned.has(openThreadId ?? "") && !hidden(openThreadId ?? "")) keep(openThreadId);
  return visible;
}

/** The sections or projects that still show a thread under the filter; collapsed ones have no rows to tell. */
export const groupsWith = (
  visible: ReadonlySet<string>,
  threads: readonly Thread[],
  key: "sectionId" | "projectId",
) =>
  new Set(
    threads.flatMap((thread) =>
      visible.has(thread.id) && thread[key] !== null ? [thread[key]] : [],
    ),
  );
