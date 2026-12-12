import { bb } from "./bb";
import { loadCards } from "./cards";

export async function ownerOf(
  threadId: string,
  cards = loadCards(),
  first?: { parentThreadId: string | null },
) {
  for (let current: string | null = threadId, depth = 0; current; depth++) {
    const card = cards.find((candidate) => candidate.thread === current);
    if (card) return { card, depth };
    current =
      depth === 0 && first
        ? first.parentThreadId
        : ((await bb(["thread", "show", current])).thread.parentThreadId ?? null);
  }
  return null;
}

export async function caller(cards = loadCards()) {
  const threadId = process.env.BB_THREAD_ID;
  if (!threadId)
    throw new Error("BB_THREAD_ID is not set: name the node, KEY or --key KEY (see mgr help)");
  const owner = await ownerOf(threadId, cards);
  if (!owner)
    throw new Error(
      `thread ${threadId} belongs to no node: name the node, KEY or --key KEY (see mgr help)`,
    );
  return owner;
}

export async function node(arg?: string, cards = loadCards()) {
  if (!arg) return (await caller(cards)).card;
  const card =
    cards.find((candidate) => candidate.key === arg) ??
    (arg.startsWith("thr_") ? (await ownerOf(arg, cards))?.card : undefined);
  if (!card) throw new Error(`unknown node: ${arg}`);
  return card;
}

export function sender(cards = loadCards()) {
  const threadId = process.env.BB_THREAD_ID;
  if (!threadId) return "cli";
  return cards.find((card) => card.thread === threadId)?.key ?? threadId;
}
