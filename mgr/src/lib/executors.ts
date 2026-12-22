import { existsSync } from "node:fs";
import { bb } from "./bb";
import type { Card } from "./cards";
import { at, clip, OWNER_NAME, readJson, writeJson } from "./home";

const DISPATCHED = at("state/dispatched.json");
export type Dispatched = {
  by: string;
  key: string | null;
  role?: string;
  topic?: true;
  canDelegate?: true;
  at: string;
};
export const dispatched = () => readJson<Record<string, Dispatched>>(DISPATCHED, {});
export const recordDispatched = (threadId: string, entry: Dispatched) =>
  writeJson(DISPATCHED, { ...dispatched(), [threadId]: entry });
export function forgetDispatched(threadId: string) {
  const { [threadId]: _, ...rest } = dispatched();
  writeJson(DISPATCHED, rest);
}
/** Removes multiple finished or archived thread IDs from `state/dispatched.json` in one write. */
export function pruneDispatched(ids: Iterable<string>) {
  const drop = new Set(ids);
  if (!drop.size) return 0;
  const current = dispatched();
  let removed = 0;
  const next: Record<string, Dispatched> = {};
  for (const [threadId, entry] of Object.entries(current)) {
    if (drop.has(threadId)) removed++;
    else next[threadId] = entry;
  }
  if (removed) writeJson(DISPATCHED, next);
  return removed;
}

function asks(text: string) {
  const omit = () => "…";
  const line = (value: string) => value + "\n";
  const label = (value: string) => `[${value.replaceAll("?", "")}]`;
  const prose = Bun.markdown
    .render(
      text.replace(/^ {0,3}>.*$/gm, ""),
      {
        code: omit,
        codespan: omit,
        link: label,
        image: label,
        paragraph: line,
        listItem: line,
        heading: line,
      },
      { noIndentedCodeBlocks: true },
    )
    .replace(/https?:\/\/\S+(?<!\?)/gi, "…");
  if (prose.includes("Нужно от тебя")) return true;
  const quotes =
    /«[^«»\n]*»|„[^„“\n]*“|“[^“”\n]*”|‘[^‘’\n]*’|"[^"\n]*"|(?<!\p{L})'[^'\n]*'(?!\p{L})/gu;
  const report = prose.replace(quotes, (quote, at) => {
    const embedded =
      /(?:[\p{L}\p{N}—–]|(?:цитата|заголовок|название|пример):) $/iu.test(prose.slice(0, at)) ||
      /^(?: [\p{Ll}—–]|[,;])/u.test(prose.slice(at + quote.length));
    return embedded ? quote.replaceAll("?", "") : quote;
  });
  const title = /(?<=\p{L} )\p{Lu}\p{Ll}[\p{L}\p{N}’'-]*(?: [\p{L}\p{N}’'-]+)*\?(?= \p{Ll}|[,;])/gu;
  const questions = report.replace(title, (name, at) => {
    const continued = /^(?: и | and |[,;])/.test(report.slice(at + name.length));
    const introduced = /(?:^|\n|[.!?] )(?:Для|For) $/.test(report.slice(0, at));
    return continued || introduced || name.includes(" ") ? "" : name;
  });
  return questions.includes("?");
}

type Prompt = { createdAt: number; input?: { type: string; text?: string }[] };
const promptText = (entry: Prompt) =>
  (entry.input ?? [])
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n")
    .trim();
export const typedBy = async (threadId: string, limit?: number) =>
  (
    (await bb([
      "thread",
      "history",
      threadId,
      ...(limit ? ["--limit", String(limit)] : []),
    ])) as Prompt[]
  )
    .map((entry) => ({ at: entry.createdAt, text: promptText(entry) }))
    .filter(({ text }) => !/^\[|^\/\S+$|^BB plan-progress automatic reminder/.test(text));

type Thread = { id: string; status: string; queuedMessageCount?: number };
type Environment = { id: string; path: string; isWorktree: boolean } | null;

export function ownership(
  thread: Thread,
  caller: string | undefined,
  cards: Card[],
  ledger = dispatched(),
) {
  const entry = ledger[thread.id];
  if (!entry)
    return "у него нет записи mgr dispatch, mgr close его не закрывает: запустил его сам через bb thread spawn — после приёмки bb thread archive; начал человек или другой тред — закрывает он";
  const node = entry.key ? cards.find((card) => card.key === entry.key)?.thread : undefined;
  if (caller !== entry.by && (!node || caller !== node))
    return `его запустил ${entry.by}${entry.key ? ` для узла ${entry.key}` : ""}: закрывает тот, кто запустил`;
  if (entry.topic)
    return `это обсуждение (--topic): его закрывает ${OWNER_NAME}, когда скажет, — тогда bb thread archive`;
  if (thread.status !== "idle") return `в нём ещё идёт работа (${thread.status})`;
  if (thread.queuedMessageCount)
    return `в его очереди ждут сообщения: ${thread.queuedMessageCount}`;
  return null;
}

type Interaction = {
  status: string;
  payload?: { title?: string | null; questions?: { prompt: string }[] };
};

async function pendingIn(threadId: string) {
  const items: Interaction[] = await bb(["thread", "interactions", "list", threadId]);
  const found = items.find((item) => item.status === "pending" || item.status === "resolving");
  return found
    ? clip(found.payload?.title ?? found.payload?.questions?.[0]?.prompt ?? "без заголовка", 80)
    : null;
}

async function unfinishedBelow(threadId: string, ledger: Record<string, Dispatched>) {
  const queue = [threadId];
  for (const parent of queue)
    for (const child of await bb([
      "thread",
      "list",
      "--parent-thread",
      parent,
      "--include-hidden",
    ])) {
      const { thread } = await bb(["thread", "show", child.id]);
      if (thread.archivedAt) continue;
      if (thread.status !== "idle" || thread.queuedMessageCount)
        return `под ним не закончен тред ${child.id} (${thread.status}${thread.queuedMessageCount ? `, в очереди ${thread.queuedMessageCount}` : ""})`;
      if (ledger[child.id])
        return `под ним открыт исполнитель ${child.id}: сначала примите и закройте его — mgr close ${child.id}`;
      const pending = await pendingIn(child.id);
      if (pending) return `под ним тред ${child.id} ждёт ответа: «${pending}»`;
      queue.push(child.id);
    }
  return null;
}

function worktreeWork(path: string) {
  if (!existsSync(path))
    return `его worktree ${path} не на этой машине: проверить работу в нём нельзя`;
  const git = (...args: string[]) => {
    const done = Bun.spawnSync(["git", "-C", path, ...args]);
    if (done.exitCode !== 0)
      throw new Error(`git ${args[0]} в ${path}: ${done.stderr.toString().trim()}`);
    return done.stdout.toString().trim();
  };
  if (git("status", "--porcelain")) return `в его worktree ${path} есть незакоммиченные изменения`;
  const branch = Bun.spawnSync(["git", "-C", path, "symbolic-ref", "--quiet", "--short", "HEAD"])
    .stdout.toString()
    .trim();
  const alone = Number(
    git(
      "rev-list",
      "--count",
      "HEAD",
      "--not",
      ...(branch ? [`--exclude=${branch}`] : []),
      "--branches",
      "--remotes",
      "--tags",
    ),
  );
  if (alone)
    return `в его worktree ${path} есть коммиты (${alone}), которых нет ни в другой ветке, ни на remote`;
  return null;
}

export async function keepsOpen(
  thread: Thread,
  environment: Environment,
  caller: string | undefined,
  cards: Card[],
) {
  const ledger = dispatched();
  const own = ownership(thread, caller, cards, ledger);
  if (own) return own;
  const pending = await pendingIn(thread.id);
  if (pending) return `в нём вопрос ждёт ответа: «${pending}»`;
  if ((await typedBy(thread.id)).length)
    return "в нём есть сообщения, которые написал человек: это и его разговор, закрывает он сам";
  if (asks((await bb(["thread", "output", thread.id])).output ?? ""))
    return "его последний ответ спрашивает: тред ждёт ответа, не отвечай за человека и не закрывай";
  const below = await unfinishedBelow(thread.id, ledger);
  if (below) return below;
  if (!environment?.isWorktree) return null;
  const callerEnvironment = caller
    ? (await bb(["thread", "show", caller])).thread.environmentId
    : null;
  return environment.id === callerEnvironment ? null : worktreeWork(environment.path);
}
