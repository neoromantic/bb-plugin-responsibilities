import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { DAY, type Board } from "./board";
import type { Card, Feed, Prompt, Receipt, Reference, ResponseInput } from "./needs";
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
export type NeedItem = Entry & {
  section: "open" | "later" | "done";
  until: number | null;
  receipt?: Receipt;
};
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

export const readNotice = "Прочитано. Автору ничего не отправлено.";

export function asksForDecision(card: Card) {
  return card.kind === "initiative" || card.kind === "question";
}

export function answered(card: Card) {
  return card.answer?.status === "sent" || card.answer?.status === "queued";
}

export function readButton(item: NeedItem, selected: boolean) {
  if (item.section !== "open") return null;
  if (item.kind === "stalled") return "secondary";
  if (item.kind !== "post") return null;
  if (item.card.answer) return "secondary";
  if (asksForDecision(item.card)) return item.available ? null : "secondary";
  return selected ? null : "primary";
}

export function reference(item: NeedItem) {
  const { id, version } = item;
  return {
    id,
    version,
    ...(item.kind === "prompt" ? { source: item.threadId } : {}),
  } satisfies Reference;
}

export function instruction(
  item: NeedItem,
  recipient: string,
  text: string,
  redirected = false,
  checked = false,
) {
  const { id, version, source } = reference(item);
  return {
    id,
    version,
    choice: {
      action: "instruct",
      ...(source ? { source } : {}),
      recipient,
      redirected,
      text: text.trim(),
      revision: (item.receipt?.revision ?? -1) + 1,
      ...(checked ? { checked: true } : {}),
    },
  } satisfies ResponseInput;
}

export const delivered = {
  sent: "Поручение доставлено в тред",
  queued: "Поручение в очереди треда",
  sending: "Поручение отправляется",
  uncertain: "BB не подтвердил доставку поручения. Проверь тред",
  cancelled: "BB отменил отправку поручения",
};

export function stalled(
  t: Pick<
    Live,
    "status" | "runtimeStatus" | "queuedWork" | "latestAttentionAt" | "hasPendingInteraction"
  >,
  now: number,
) {
  const offline = t.runtimeStatus === "waiting-for-host";
  const age = now - t.latestAttentionAt;
  return (
    !t.hasPendingInteraction &&
    (t.queuedWork === "failed" || t.status === "error" || offline) &&
    (offline || t.queuedWork !== "waiting") &&
    age >= 30 * 60_000 &&
    age < 7 * DAY
  );
}

export function reviewVersion(reviews: Board["reviews"], id: string, now: number) {
  if (id === "day") return reviews?.today ? startOfDay(now) : null;
  if (!reviews?.due.some((r) => r.id === id)) return null;
  const next = reviews.rhythms.find((r) => r.id === id)?.next;
  return next ? Date.parse(next) : startOfDay(now);
}

function localOrder(item: Entry) {
  if (item.kind !== "post" || item.band !== "anytime") return 0;
  const { card, available } = item;
  if (available && (card.choices || asksForDecision(card))) return 0;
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
  const receipts = new Map(feed.receipts.map((receipt) => [receipt.id, receipt]));
  const add = (item: Entry, done = false) => {
    const mark = marks.get(item.id);
    const same = mark?.version === item.version;
    const until = same && mark.until && mark.until > now ? mark.until : null;
    const section = done || (same && mark.read) ? "done" : until ? "later" : "open";
    const receipt = receipts.get(item.id);
    queue[section].push({
      ...item,
      section,
      until,
      receipt: receipt?.version === item.version ? receipt : undefined,
    });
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
    if (stalled(t, now))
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

  if (reviews?.today) {
    const date = reviewVersion(reviews, "day", now)!;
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
    const at = reviewVersion(reviews, due.id, now)!;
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
      answered(card),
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

const words = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll("ё", "е")
    .match(/[\p{L}\p{N}_]+/gu) ?? [];

function sourceKey(raw: string) {
  const url = new URL(raw);
  if (
    /^https?:$/.test(url.protocol) &&
    !url.username &&
    !url.password &&
    !url.port &&
    /^(?:(?:www|mobile|m)\.)?(?:x|twitter)\.com$/.test(url.hostname)
  ) {
    const post = /^\/(?:\w+|i\/web)\/status(?:es)?\/(\d+)(?:\/(?:photo|video)\/\d+)?\/?$/.exec(
      url.pathname,
    );
    if (post) return "post:" + post[1];
  }
  return url.href;
}

export type Hit = {
  caption?: boolean;
  item: NeedItem;
  link?: NonNullable<Card["links"]>[number];
  byUrl: boolean;
};

export function searchNeeds(queue: Queue, query: string, now: number) {
  const raw = query.trim();
  const address = /^[\w.-]+\.[a-z]{2,}\//i.test(raw) ? "https://" + raw : raw;
  const isLink = /^\w+:\/\//.test(address);
  const terms = words(raw);
  const hits: Hit[] = [];
  if (raw.length < 2 || !terms.length || queue.loading || (isLink && !URL.canParse(address)))
    return hits;
  const key = isLink ? sourceKey(address) : null;
  for (const item of [...queue.open, ...queue.later, ...queue.done]) {
    if (
      item.kind === "post" &&
      (!item.available || (item.card.expiresAt && item.card.expiresAt <= now))
    )
      continue;
    const card = item.kind === "post" ? item.card : null;
    const links = card?.links ?? [];
    if (key) {
      const link = links.find((link) => sourceKey(link.url) === key);
      if (link) hits.push({ item, link, byUrl: true });
      continue;
    }
    const tokens = words(
      [
        item.title,
        item.source,
        card?.summary,
        card?.context,
        card?.tried,
        card?.applied,
        card?.remaining,
        card?.changed,
        ...links.flatMap((link) => [link.label, link.url]),
      ].join(" "),
    );
    if (!terms.every((term) => tokens.some((token) => token.startsWith(term)))) continue;
    const link =
      links.find((link) =>
        words(link.label + " " + link.url).some((word) =>
          terms.some((term) => word.startsWith(term)),
        ),
      ) ?? links[0];
    const caption =
      link && words(link.label).some((word) => terms.some((term) => word.startsWith(term)));
    hits.push({ item, link, byUrl: false, caption });
  }
  return hits;
}
