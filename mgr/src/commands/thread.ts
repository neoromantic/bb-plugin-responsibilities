import { bb } from "../lib/bb";
import { type Card, KIND_NAMES, loadCards, nodeModel, saveCard, writeIndex } from "../lib/cards";
import { MGR, OWNER_NAME } from "../lib/home";
import { node } from "../lib/node";

export const name = "thread";
export const summary =
  "[KEY] — the node's thread id; a node without one gets it now (recorded in state/wiring.json)";

const FIRST_TURN = "10s";

async function ensure(card: Card, cards: Card[]) {
  if (card.thread) return card.thread;
  if (card.kind === "limit") throw new Error(`${card.key} — ограничение: это условие, а не тред`);
  const parent = cards.find((candidate) => candidate.key === card.parent);
  const parentThread = parent && (await ensure(parent, cards));
  const model = nodeModel(card)?.split("/");
  const prompt = `Ты — ○ ${card.title} (${card.key}), ${card.kind === "responsibility" ? "узел дерева ответственностей" : KIND_NAMES[card.kind]}; владелец — ${OWNER_NAME}.\nЭто первое сообщение треда: один раз выполни \`${MGR} ctx\` (там всё, правила тоже), ответь одной строкой «Готов: …» и жди входящих.`;
  const thread = await bb(
    [
      "thread",
      "spawn",
      "--project",
      card.project!,
      ...(card.env ? ["--environment", card.env] : []),
      ...(model
        ? [
            "--provider",
            model[0],
            "--model",
            model[1],
            "--reasoning-level",
            model[2],
            "--service-tier",
            "default",
          ]
        : []),
      "--permission-mode",
      "full",
      "--title",
      `○ ${card.title}`,
      "--visibility",
      "visible",
      ...(parentThread ? ["--parent-thread", parentThread, "--parent-notifications", "off"] : []),
      "--send-at",
      FIRST_TURN,
      "--prompt-file",
      "-",
    ],
    { stdin: prompt, timeout: 60_000 },
  );
  card.thread = thread.id;
  saveCard(card, cards);
  writeIndex();
  return thread.id;
}

export async function run(argv: string[]) {
  const cards = loadCards();
  console.log(await ensure(await node(argv[0], cards), cards));
}
