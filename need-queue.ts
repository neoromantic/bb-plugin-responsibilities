import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { DAY, type Board } from "./board";
import type { Card, Feed, Prompt } from "./needs";
import { startOfDay } from "./nodes";

type Reviews = NonNullable<Board["reviews"]>;
type Live = Pick<
  PluginSidebarThread,
  | "id"
  | "displayTitle"
  | "status"
  | "runtimeStatus"
  | "queuedWork"
  | "hasPendingInteraction"
  | "latestAttentionAt"
  | "isHidden"
  | "isArchived"
>;
type Base = {
  id: string;
  version: number;
  title: string;
  label: string;
  source: string;
  at: number;
  band: "waits" | "today" | "anytime";
  priority: number;
};
type Entry = Base &
  (
    | { kind: "prompt"; threadId: string; text: string; form: Prompt | null }
    | { kind: "stalled"; threadId: string; text: string }
    | { kind: "day"; today: NonNullable<Reviews["today"]> }
    | { kind: "review"; due: Reviews["due"][number] }
    | { kind: "post"; card: Card; available: boolean }
  );
export type NeedItem = Entry & { section: "open" | "later" | "done"; until: number | null };
export type Queue = {
  open: NeedItem[];
  later: NeedItem[];
  done: NeedItem[];
  count: number;
  issue: string | null;
  loading: boolean;
};

const LABELS = {
  question: "Вопрос",
  initiative: "Идея",
  result: "Результат",
  notice: "Уведомление",
  bookmark: "Закладка",
};
const REVIEWS = {
  week: "Обзор недели",
  month: "Обзор месяца",
  quarter: "Обзор квартала",
  year: "Обзор года",
};
const order = { waits: 0, today: 1, anytime: 2 };

function localOrder(item: Entry) {
  if (item.kind !== "post" || item.band !== "anytime") return 0;
  const { card, available } = item;
  if (available && (card.choices || card.kind === "initiative" || card.kind === "question"))
    return 0;
  if (card.kind === "result") return card.applied ? 1 : 2;
  return card.kind === "bookmark" ? 4 : 3;
}

export function needQueue(
  reviews: Board["reviews"],
  threads: readonly Live[],
  prompts: readonly Prompt[],
  feed: Feed,
  now: number,
) {
  const queue: Queue = {
    open: [],
    later: [],
    done: [],
    count: 0,
    issue: feed.issue,
    loading: false,
  };
  const marks = new Map(feed.marks.map((m) => [m.id, m]));
  const add = (item: Entry, done = false) => {
    const mark = marks.get(item.id);
    const same = mark?.version === item.version;
    const until = same && mark.until && mark.until > now ? mark.until : null;
    const section = done || (same && mark.read) ? "done" : until ? "later" : "open";
    queue[section].push({ ...item, section, until });
    if (section === "open" && (item.band === "waits" || item.kind === "day")) queue.count++;
  };
  const live = new Map<string, Live>();
  for (const t of threads) {
    if (t.isHidden || t.isArchived) continue;
    live.set(t.id, t);
    const at = t.latestAttentionAt;
    if (t.hasPendingInteraction) {
      const forms = prompts.filter((p) => p.threadId === t.id);
      for (const prompt of forms.length ? forms : [null]) {
        if (prompt?.expires && prompt.expires <= now) continue;
        add({
          kind: "prompt",
          band: "waits",
          priority: 5,
          threadId: t.id,
          id: `bb:${prompt?.id ?? t.id}`,
          version: prompt?.at ?? at,
          at: prompt?.at ?? at,
          form: prompt,
          title: prompt?.title ?? "Нужен ответ в BB",
          label: prompt?.questions ? "Вопрос BB" : "Запрос BB",
          source: t.displayTitle,
          text: prompt?.text ?? "В треде открыт вопрос или подтверждение.",
        });
      }
      continue;
    }
    const failed = t.queuedWork === "failed";
    const offline = t.runtimeStatus === "waiting-for-host";
    if (
      (failed || t.status === "error" || offline) &&
      (offline || t.queuedWork !== "waiting") &&
      now - at >= 30 * 60_000 &&
      now - at < 7 * DAY
    )
      add({
        kind: "stalled",
        band: "waits",
        priority: 1,
        threadId: t.id,
        id: `stalled:${t.id}`,
        version: at,
        at,
        title: t.displayTitle,
        label: "Пауза",
        source: "BB",
        text: failed
          ? "BB не смог отправить сообщение из очереди. Проверь его в треде."
          : offline
            ? "BB ждёт подключения машины. Проверь, доступна ли она."
            : "Последний ход завершился с ошибкой. Открой тред, чтобы решить, как продолжить.",
      });
  }

  const date = startOfDay(now);
  if (reviews?.today) {
    add(
      {
        kind: "day",
        today: reviews.today,
        id: "review:day",
        at: date,
        version: date,
        title: "Что тебе сегодня важнее?",
        label: "Обзор дня",
        source: "Жизнь целиком",
        band: "today",
        priority: 1,
      },
      reviews.today.done,
    );
  }
  for (const due of reviews?.due ?? []) {
    const rhythm = reviews!.rhythms.find((r) => r.id === due.id);
    const at = rhythm?.next ? Date.parse(rhythm.next) : date;
    add({
      kind: "review",
      due,
      id: `review:${due.id}`,
      at,
      version: at,
      title: REVIEWS[due.id],
      label: "С проводником",
      source: "Жизнь целиком",
      band: "today",
      priority: 0,
    });
  }
  for (const card of feed.cards) {
    if (card.expiresAt && card.expiresAt <= now) continue;
    const t = live.get(card.threadId);
    const available = !!t && !t.hasPendingInteraction;
    if (card.automatic && (!available || t.status !== "idle" || t.queuedWork !== "none")) continue;
    const pending = card.answer?.status;
    const lost = pending === "cancelled" || pending === "uncertain";
    const waits = available && !card.backlog && card.kind === "question";
    add(
      {
        kind: "post",
        card,
        available,
        id: card.id,
        version: card.version,
        at: card.at,
        title: card.automatic ? card.summary : card.title,
        label: LABELS[card.kind],
        source: t?.displayTitle ?? card.source,
        band: waits || lost ? "waits" : "anytime",
        priority: lost ? 4 : card.kind === "bookmark" ? 0 : card.priority,
      },
      pending === "sent" || pending === "queued",
    );
  }
  queue.open.sort(
    (a, b) =>
      order[a.band] - order[b.band] ||
      Number(a.kind === "post" && a.card.backlog === true) -
        Number(b.kind === "post" && b.card.backlog === true) ||
      b.priority - a.priority ||
      localOrder(a) - localOrder(b) ||
      b.at - a.at ||
      a.id.localeCompare(b.id),
  );
  queue.later.sort((a, b) => a.until! - b.until!);
  queue.done.sort((a, b) => b.at - a.at);
  return queue;
}
