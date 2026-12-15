import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { DAY, type Look, looksADay, type Node, rhythmDays, rhythmName, standing } from "./board";
import { type Receipt, Undelivered } from "./signal-delivery";

type Db = ReturnType<BbPluginApi["storage"]["database"]>;
type Threads = BbPluginApi["sdk"]["threads"];
type Thread = Awaited<ReturnType<Threads["list"]>>[number];
type Event = Awaited<ReturnType<Threads["events"]["list"]>>[number];
type Queued = Awaited<ReturnType<Threads["queuedMessages"]["list"]>>[number];
type Interaction = Awaited<ReturnType<Threads["interactions"]["list"]>>[number];

const MINUTE = 60_000;
/** A thread that wrote something is left alone for this long. */
export const QUIET_MS = 30 * MINUTE;
/** One look runs at a time; a look that has not ended holds the next one for this long. */
export const HOLD_MS = 30 * MINUTE;
const KEPT_MS = 60 * DAY;
const GAP_MS = 10 * MINUTE;
const MARK = "Плановый взгляд по ритму «";
const TURN_EVENTS = [
  "client/turn/requested",
  "client/turn/rejected",
  "turn/input/accepted",
  "turn/completed",
] as const;

export const LOOK_TABLES = [
  "CREATE TABLE looks (key TEXT NOT NULL, due INTEGER NOT NULL, thread TEXT NOT NULL, sent_at INTEGER NOT NULL, now TEXT NOT NULL, queued TEXT, seq INTEGER, turn TEXT, started_at INTEGER, ended_at INTEGER, result TEXT, PRIMARY KEY (key, due))",
  "CREATE TABLE grid (key TEXT PRIMARY KEY, period INTEGER NOT NULL, since INTEGER NOT NULL)",
  "CREATE TABLE runs (thread TEXT NOT NULL, turn TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (thread, turn))",
  "CREATE TABLE observed (from_at INTEGER PRIMARY KEY, to_at INTEGER NOT NULL)",
  "ALTER TABLE looks ADD COLUMN retry_at INTEGER",
];

export type LookNode = Pick<
  Node,
  | "key"
  | "kind"
  | "title"
  | "level"
  | "threadId"
  | "sprout"
  | "now"
  | "changedAt"
  | "sections"
  | "rhythm"
  | "rhythmAutomation"
>;
type Row = {
  key: string;
  due: number;
  thread: string;
  sent_at: number;
  now: string;
  queued: string | null;
  seq: number | null;
  ended_at: number | null;
  retry_at: number | null;
  turn: string | null;
};
type Result = NonNullable<Look["result"]>;

const periodOf = (node: LookNode) => rhythmDays(node.rhythm)! * DAY;
const wakes = (node: LookNode) => node.kind === "responsibility" && standing(node) === null;

const offset = (key: string, period: number) => {
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return Math.floor((((hash ^ (hash >>> 16)) >>> 0) / 2 ** 32) * period);
};
/** A node's dues lie on its own grid: an offset its key gives, then whole periods. The first point after `after`. */
export function gridAfter(key: string, period: number, after: number) {
  const start = offset(key, period);
  return start + (Math.floor((after - start) / period) + 1) * period;
}
/** The next due: on the grid, after the node joined it and at least half a period after its last look. */
export const dueOf = (key: string, period: number, since: number, lastSent: number | null) =>
  gridAfter(key, period, Math.max(since, lastSent === null ? since : lastSent + period / 2));

/** Why a look does not go to this thread now; null when the thread is free. */
export function busy(thread: Thread | undefined, outputAt: number | null, now: number) {
  if (!thread || thread.archivedAt !== null) return "треда нет или он в архиве";
  if (thread.hasPendingInteraction) return "ждёт твоего ответа";
  if (thread.status !== "idle" && thread.status !== "error") return "тред занят";
  if (thread.queuedWork !== "none") return "в очереди треда есть сообщения";
  if (thread.status === "error" && now - thread.latestAttentionAt < QUIET_MS)
    return "недавний сбой, ждём повтора BB";
  if (outputAt !== null && now - outputAt < QUIET_MS) return "тред писал меньше 30 минут назад";
  return null;
}

const LEVEL_LINES: Record<string, string> = {
  советуется:
    "подготовь конкретный шаг, но не выполняй. Если он стоит внимания владельца и без решения не продолжить, задай один вопрос формой здесь с предложенным вариантом. Не повторяй открытый вопрос.",
  сам: "запусти один обратимый шаг из «Можно без вопроса» сейчас. Если нужно решение владельца, задай один конкретный вопрос формой здесь с предложенным вариантом.",
};
const day = new Intl.DateTimeFormat("ru", { day: "numeric", month: "long" });

export function lookText(node: LookNode, last: number | null) {
  const agreed = node.sections["По ритму"]?.trim();
  return [
    `${MARK}${rhythmName(node.rhythm!)}». Прошлый: ${last === null ? "не было" : day.format(last)}.`,
    "Сам выбери один полезный шаг к «Зачем» по карточке и уже известному. Если нужен контекст, прочти mgr ctx один раз. Учти «Сейчас», границы и уже порученное.",
    ...(agreed ? [`Ориентир из карточки «По ритму» — ${agreed}`] : []),
    "Обработай приложенные сигналы, если есть. Не меняй ритм и расписания. Если пользы сейчас нет, закончи молча, без вопроса и правки карточки.",
    `Твой уровень «${node.level}» — ${LEVEL_LINES[node.level!]}`,
    "Сбор фактов даже для выбора шага — уже работа исполнителя. До поручения не исследуй код, треды, логи и сервисы.",
    "Содержательную работу поручи своему дочернему треду через mgr dispatch [--as ROLE] --prompt-file - (developer для кода, operator для операций, все роли — mgr help dispatch; --as можно опустить, когда готовая роль не подходит). Передай цель, источники, границы и критерий готовности. Не заменяй дело отчётом или лишней проверкой. Сразу закончи ход без правки карточки.",
    "По уведомлению BB прими результат и закрой через mgr close либо верни недоделанное. Обнови «Сейчас» и закоммить заметку только при реальном изменении.",
  ].join("\n");
}

const DONE = {
  now: "обновил «Сейчас»",
  same: "за этот ход «Сейчас» не изменилось",
  asked: "спросил тебя",
};
const journalLine = (node: LookNode, result: Result, retried?: number) => {
  const what = retried
    ? `повтор BB для взгляда от ${day.format(retried)}`
    : result === "unfinished"
      ? "взгляд"
      : "посмотрел";
  const end = result === "unfinished" ? "ход не завершился" : DONE[result];
  return `${node.title}: ${what} по ритму «${rhythmName(node.rhythm!)}» — ${end}.`;
};

const LEADS = new RegExp(`^(?:\\[bb message from thread:[^\\]\\n]+\\]\\n\\n)?${MARK}`);
const leadsWithLook = (part: { type: string; text?: string }) =>
  part.type === "text" && LEADS.test(part.text ?? "");

/**
 * What BB's log says about the turn a look's message asked for. The message is the request with the
 * receipt's sequence, or, without one, the plugin's own message that begins with a look. Its request id names
 * the turn that accepted it, and that turn's end is the look's end. Null: the log has no such request.
 */
export function turnOf(
  ascending: readonly Event[],
  look: Pick<Row, "seq">,
  sender: string | undefined,
  pluginId: string,
) {
  const request = ascending.find(
    (event) =>
      event.type === "client/turn/requested" &&
      (look.seq !== null
        ? event.seq === look.seq
        : event.data.senderThreadId === sender &&
          event.data.originPluginId === pluginId &&
          event.data.input.some(leadsWithLook)),
  );
  if (request?.type !== "client/turn/requested") return null;
  const retry = ascending.findLast(
    (event) =>
      event.type === "client/turn/requested" &&
      event.data.retryOfRequestId === request.data.requestId,
  );
  const id =
    retry?.type === "client/turn/requested" ? retry.data.requestId : request.data.requestId;
  const rejected = ascending.find(
    (event) => event.type === "client/turn/rejected" && event.data.requestId === id,
  );
  const accepted = ascending.find(
    (event) => event.type === "turn/input/accepted" && event.data.clientRequestId === id,
  );
  const turn = accepted?.scope.kind === "turn" ? accepted.scope.turnId : null;
  const completed = ascending.find(
    (event) =>
      event.type === "turn/completed" &&
      event.scope.kind === "turn" &&
      event.scope.turnId === turn &&
      event.seq > accepted!.seq,
  );
  return {
    seq: request.seq,
    retry: !!retry,
    resumeTimeout:
      !retry &&
      !accepted &&
      rejected?.type === "client/turn/rejected" &&
      rejected.data.reason === "command_failed" &&
      rejected.data.message === "JSON-RPC request timed out: thread/resume" &&
      !ascending.some((event) => event.type === "client/turn/requested" && event.seq > request.seq),
    turn,
    startedAt: accepted?.createdAt ?? null,
    endedAt: (completed ?? rejected)?.createdAt ?? null,
    status:
      completed?.type === "turn/completed"
        ? completed.data.status
        : rejected
          ? ("rejected" as const)
          : null,
  };
}

export type LookDeps = {
  db: Db;
  pluginId: string;
  /** The Looks switch, with Nodes ready. */
  on(): boolean;
  nodes(): LookNode[];
  /** Rereads the cards; false when they could not be read. A look is sent and closed only by cards read just now. */
  refresh(): Promise<boolean>;
  threads(ids: string[]): Promise<Thread[]>;
  events: Threads["events"]["list"];
  queued(threadId: string): Promise<Queued[]>;
  asking(threadId: string): Promise<Pick<Interaction, "turnId" | "createdAt" | "origin">[]>;
  /** When the thread last wrote a result. */
  outputAt(threadId: string): number | null;
  sender(): string | undefined;
  send(threadId: string, text: string): Promise<Receipt>;
  journal(key: string, line: string, due: number): Promise<void>;
  warn(message: string): void;
};

/**
 * Looks by rhythm. A pass sends at most one: to the node whose due is the oldest among those whose
 * threads are free, and only while no other look runs. The row `key, due` is the receipt: it is written
 * before the message leaves, so a due is answered once whatever happens to the process.
 */
export function looksRuntime(deps: LookDeps) {
  const { db } = deps;
  let chain: Promise<unknown> = Promise.resolve();
  const alone = <T>(work: () => Promise<T>) => {
    const next = chain.then(work, work);
    chain = next.catch(() => {});
    return next;
  };

  const grid = () =>
    new Map(
      (
        db.prepare("SELECT key, period, since FROM grid").all() as {
          key: string;
          period: number;
          since: number;
        }[]
      ).map((row) => [row.key, row]),
    );
  const lastSent = () =>
    new Map(
      (
        db
          .prepare(
            "SELECT key, max(sent_at) AS at FROM looks WHERE retry_at IS NULL OR retry_at <= sent_at GROUP BY key",
          )
          .all() as {
          key: string;
          at: number;
        }[]
      ).map((row) => [row.key, row.at]),
    );
  let revisit: Set<string> | undefined;

  function plant(nodes: LookNode[], now: number) {
    const planted = grid();
    for (const node of nodes)
      if (planted.get(node.key)?.period !== periodOf(node))
        db.prepare("INSERT OR REPLACE INTO grid (key, period, since) VALUES (?, ?, ?)").run(
          node.key,
          periodOf(node),
          now,
        );
    for (const key of planted.keys())
      if (!nodes.some((node) => node.key === key))
        db.prepare("DELETE FROM grid WHERE key = ?").run(key);
  }

  function observe(now: number) {
    const last = db
      .prepare("SELECT from_at, to_at FROM observed ORDER BY from_at DESC LIMIT 1")
      .get() as { from_at: number; to_at: number } | undefined;
    if (last && now - last.to_at <= GAP_MS)
      db.prepare("UPDATE observed SET to_at = ? WHERE from_at = ?").run(now, last.from_at);
    else db.prepare("INSERT INTO observed (from_at, to_at) VALUES (?, ?)").run(now, now);
    db.prepare("DELETE FROM observed WHERE to_at < ?").run(now - KEPT_MS);
    db.prepare("DELETE FROM runs WHERE at < ?").run(now - KEPT_MS);
    db.prepare(
      "DELETE FROM looks WHERE sent_at < ? AND sent_at < (SELECT max(sent_at) FROM looks later WHERE later.key = looks.key)",
    ).run(now - KEPT_MS);
  }

  function overdue(nodes: LookNode[], now: number) {
    const planted = grid();
    const sent = lastSent();
    const unfinished = new Set(
      (
        db.prepare("SELECT key FROM looks WHERE ended_at IS NULL OR retry_at > ?").all(now) as Pick<
          Row,
          "key"
        >[]
      ).map((look) => look.key),
    );
    return nodes
      .filter(
        (node) =>
          wakes(node) &&
          planted.get(node.key)?.period === periodOf(node) &&
          !unfinished.has(node.key),
      )
      .map((node) => ({
        node,
        due: dueOf(
          node.key,
          periodOf(node),
          planted.get(node.key)!.since,
          sent.get(node.key) ?? null,
        ),
      }))
      .filter((waiting) => waiting.due <= now)
      .toSorted((a, b) => a.due - b.due || a.node.key.localeCompare(b.node.key));
  }

  async function claim(node: LookNode, now: number) {
    const due = gridAfter(node.key, periodOf(node), now) - periodOf(node);
    const retry = db
      .prepare("SELECT * FROM looks WHERE key = ? AND due = ? AND retry_at > sent_at")
      .get(node.key, due) as Row | undefined;
    if (
      retry &&
      (retry.thread !== node.threadId ||
        (retry.seq !== null && !(await trace(retry))?.resumeTimeout))
    ) {
      db.prepare("UPDATE looks SET retry_at = NULL WHERE key = ? AND due = ?").run(node.key, due);
      revisit?.add(retry.thread);
      return null;
    }
    if (!deps.on()) return null;
    const last = (
      db
        .prepare("SELECT max(started_at) AS at FROM looks WHERE key = ? AND result != 'unfinished'")
        .get(node.key) as { at: number | null }
    ).at;
    const claimed = db
      .prepare(
        `INSERT INTO looks (key, due, thread, sent_at, now) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(key, due) DO UPDATE SET thread=excluded.thread, sent_at=excluded.sent_at, now=excluded.now,
      seq=NULL, queued=NULL, ended_at=NULL, result=NULL
      WHERE looks.retry_at > looks.sent_at AND looks.retry_at <= excluded.sent_at`,
      )
      .run(node.key, due, node.threadId!, now, node.now);
    if (!claimed.changes) return null;
    return {
      text: lookText(node, last),
      receipt: (got: Receipt) =>
        db
          .prepare("UPDATE looks SET seq = ?, queued = ? WHERE key = ? AND due = ?")
          .run(
            got.delivery === "sent" ? got.messageSequence : null,
            got.delivery === "queued" ? got.queuedMessage.id : null,
            node.key,
            due,
          ),
      refused: () =>
        db
          .prepare(
            "UPDATE looks SET ended_at = ?, retry_at = coalesce(retry_at, ?) WHERE key = ? AND due = ?",
          )
          .run(now, now + QUIET_MS, node.key, due),
    };
  }

  async function trace(look: Row) {
    const found: Event[] = [];
    let beforeSeq: string | undefined;
    for (;;) {
      const page = await deps.events({
        threadId: look.thread,
        types: TURN_EVENTS,
        order: "desc",
        limit: "100",
        beforeSeq,
        afterSeq: look.seq === null ? undefined : String(look.seq - 1),
      });
      const past = page.findIndex((event) =>
        look.seq !== null ? event.seq < look.seq : event.createdAt < look.sent_at,
      );
      found.push(...(past < 0 ? page : page.slice(0, past)));
      if (past >= 0 || page.length < 100) break;
      beforeSeq = page.at(-1)!.seq.toString();
    }
    return turnOf(found.reverse(), look, deps.sender(), deps.pluginId);
  }

  const waitsInQueue = async (look: Row) =>
    (await deps.queued(look.thread)).some((message) =>
      look.queued
        ? message.id === look.queued
        : message.senderThreadId === deps.sender() &&
          message.originPluginId === deps.pluginId &&
          message.content.some(leadsWithLook),
    );

  async function settle(now: number) {
    const looks = db.prepare("SELECT * FROM looks WHERE ended_at IS NULL").all() as Row[];
    if (!revisit || revisit.size) {
      const failed = db
        .prepare(
          "SELECT * FROM looks WHERE result = 'unfinished' AND seq IS NOT NULL AND sent_at > ?",
        )
        .all(now - KEPT_MS) as Row[];
      looks.push(...failed.filter((look) => !revisit || revisit.has(look.thread)));
      revisit = new Set();
    }
    if (!looks.length) return;
    const threads = new Map(
      (await deps.threads([...new Set(looks.map((look) => look.thread))])).map((thread) => [
        thread.id,
        thread,
      ]),
    );
    let fresh: boolean | undefined;
    for (const look of looks) {
      try {
        const thread = threads.get(look.thread);
        const gone = !thread || thread.archivedAt !== null;
        const standing = gone || thread.status === "idle" || thread.status === "error";
        if (
          look.seq === null &&
          !gone &&
          thread.queuedWork !== "none" &&
          (await waitsInQueue(look))
        )
          continue;
        const turn = await trace(look);
        if (look.ended_at !== null && !turn?.retry) continue;
        const at = turn?.endedAt ?? now;
        const asked =
          turn?.turn &&
          thread?.hasPendingInteraction &&
          (await deps.asking(look.thread)).some(
            ({ turnId, origin, createdAt }) =>
              turnId === turn.turn ||
              (turnId === null &&
                origin?.kind === "plugin" &&
                origin.rendererId === "async-question" &&
                createdAt >= turn.startedAt! &&
                createdAt <= at),
          );
        if (look.ended_at !== null && !asked && turn?.status !== "completed") continue;
        if (turn && (turn.turn !== look.turn || turn.seq !== look.seq))
          db.prepare(
            "UPDATE looks SET seq = ?, turn = ?, started_at = ? WHERE key = ? AND due = ?",
          ).run(turn.seq, turn.turn, turn.startedAt, look.key, look.due);
        let result: Result | null;
        if (asked) result = "asked";
        else if (turn?.status === "completed") {
          if (!(fresh ??= await deps.refresh())) {
            revisit.add(look.thread);
            continue;
          }
          const node = deps.nodes().find((candidate) => candidate.key === look.key);
          result =
            node &&
            node.now.trim() !== look.now.trim() &&
            node.changedAt != null &&
            node.changedAt >= turn.startedAt! &&
            node.changedAt <= at
              ? "now"
              : "same";
        } else if (turn?.status) result = "unfinished";
        else if (now - look.sent_at < MINUTE) continue;
        else if (!turn) result = null;
        else if (standing) result = "unfinished";
        else continue;
        const node = deps.nodes().find((candidate) => candidate.key === look.key);
        if (result && node && node.rhythm != null)
          await deps.journal(
            look.key,
            journalLine(node, result, turn?.retry ? look.sent_at : undefined),
            look.due,
          );
        const retryAt =
          turn?.resumeTimeout && look.retry_at === null && !gone ? now + QUIET_MS : null;
        db.prepare(
          "UPDATE looks SET ended_at = ?, result = ?, retry_at = ? WHERE key = ? AND due = ?",
        ).run(at, result, retryAt, look.key, look.due);
      } catch (error) {
        revisit.add(look.thread);
        deps.warn(`looks: ${look.key}: ${(error as Error).message}`);
      }
    }
  }

  const holding = (now: number) =>
    (
      db
        .prepare(
          "SELECT key FROM looks WHERE sent_at > ? OR (ended_at IS NULL AND sent_at > ?) LIMIT 1",
        )
        .get(now - MINUTE, now - HOLD_MS) as Pick<Row, "key"> | undefined
    )?.key ?? null;

  async function waiting(now: number) {
    const late = overdue(deps.nodes(), now);
    const threads = new Map(
      (late.length ? await deps.threads(late.map(({ node }) => node.threadId!)) : []).map(
        (thread) => [thread.id, thread],
      ),
    );
    return late.map((entry) => ({
      ...entry,
      busy: busy(threads.get(entry.node.threadId!), deps.outputAt(entry.node.threadId!), now),
    }));
  }

  return {
    pass: (now: number) =>
      alone(async () => {
        const replant = () => plant(deps.on() ? deps.nodes().filter(wakes) : [], now);
        observe(now);
        replant();
        await settle(now).catch((error: Error) => {
          revisit = undefined;
          deps.warn(`looks: ${error.message}`);
        });
        if (!deps.on() || holding(now)) return null;
        const late = await waiting(now);
        const free = new Set(late.flatMap((entry) => (entry.busy ? [] : entry.node.threadId!)));
        if (!free.size || !(await deps.refresh()) || !deps.on()) return null;
        replant();
        for (const { node, busy } of await waiting(now)) {
          if (busy || !free.has(node.threadId!)) continue;
          const look = await claim(node, now).catch((error: Error) => {
            deps.warn(`looks: ${node.key}: ${error.message}`);
            return null;
          });
          if (!look) continue;
          try {
            look.receipt(await deps.send(node.threadId!, look.text));
          } catch (error) {
            if (error instanceof Undelivered) look.refused();
            deps.warn(`looks: ${node.key}: ${(error as Error).message}`);
          }
          return node.key;
        }
        return null;
      }),

    join: (threadId: string, now: number) =>
      alone(async () => {
        const due = () => overdue(deps.nodes(), now).find(({ node }) => node.threadId === threadId);
        if (!deps.on() || holding(now) || !due() || !(await deps.refresh())) return null;
        const [thread] = await deps.threads([threadId]);
        if (!thread || thread.archivedAt !== null || thread.hasPendingInteraction) return null;
        const fresh = deps.on() ? due() : undefined;
        return fresh ? claim(fresh.node, now) : null;
      }),

    apart: alone,

    revisit: (threadId: string) => {
      revisit?.add(threadId);
    },

    ran: (threadId: string, turn: string, at: number) => {
      revisit?.add(threadId);
      db.prepare("INSERT OR IGNORE INTO runs (thread, turn, at) VALUES (?, ?, ?)").run(
        threadId,
        turn,
        at,
      );
    },

    view(nodes: readonly LookNode[], now: number) {
      const planted = grid();
      const sent = lastSent();
      const keys = new Map(
        nodes.flatMap((node) => (node.threadId ? [[node.threadId, node.key]] : [])),
      );
      return {
        grid: Object.fromEntries(
          nodes.flatMap((node) => {
            const on = planted.get(node.key);
            return on && wakes(node) && on.period === periodOf(node)
              ? [
                  [
                    node.key,
                    {
                      since: on.since,
                      due: dueOf(node.key, on.period, on.since, sent.get(node.key) ?? null),
                    },
                  ],
                ]
              : [];
          }),
        ),
        looks: db
          .prepare(
            'SELECT key, due, sent_at AS "sentAt", started_at AS "startedAt", ended_at AS "endedAt", result FROM looks WHERE sent_at > ? ORDER BY sent_at',
          )
          .all(now - KEPT_MS) as Look[],
        runs: (
          db
            .prepare(
              "SELECT thread, at FROM runs WHERE at > ? AND NOT EXISTS (SELECT 1 FROM looks WHERE looks.thread = runs.thread AND looks.turn = runs.turn) ORDER BY at",
            )
            .all(now - KEPT_MS) as { thread: string; at: number }[]
        ).flatMap((run) =>
          keys.has(run.thread) ? [{ key: keys.get(run.thread)!, at: run.at }] : [],
        ),
        observed: (
          db
            .prepare('SELECT from_at AS "from", to_at AS "to" FROM observed ORDER BY from_at')
            .all() as { from: number; to: number }[]
        ).map((part) => ({ from: part.from, to: now - part.to <= GAP_MS ? null : part.to })),
      };
    },

    due: (now: number, automations: Parameters<typeof standing>[1]) =>
      alone(async () => {
        const nodes = deps.nodes().filter((node) => node.kind === "responsibility");
        const planted = grid();
        const sent = lastSent();
        const held = deps.on() ? holding(now) : null;
        const late = deps.on() ? await waiting(now) : [];
        const cooling = new Set(
          (
            db.prepare("SELECT key FROM looks WHERE retry_at > ?").all(now) as Pick<Row, "key">[]
          ).map((row) => row.key),
        );
        const next = held ? null : (late.find((entry) => !entry.busy)?.node.key ?? null);
        return {
          on: deps.on(),
          perDay: looksADay(nodes),
          holding: held,
          next,
          nodes: nodes.map((node) => {
            const off = standing(node, automations);
            const on = planted.get(node.key);
            const period = off ? null : periodOf(node);
            const due =
              period === null
                ? null
                : on && on.period === period
                  ? dueOf(node.key, period, on.since, sent.get(node.key) ?? null)
                  : gridAfter(node.key, period, now);
            const blocked = cooling.has(node.key)
              ? "пауза перед повтором"
              : late.find((entry) => entry.node.key === node.key)?.busy;
            return {
              key: node.key,
              title: node.title,
              rhythm: node.rhythm ?? null,
              due,
              why:
                off ??
                (held === node.key
                  ? "взгляд идёт"
                  : (blocked ?? (due! <= now && held ? `ждёт конца взгляда ${held}` : null))),
              late: due !== null && now - due > period! / 2,
            };
          }),
        };
      }),
  };
}
