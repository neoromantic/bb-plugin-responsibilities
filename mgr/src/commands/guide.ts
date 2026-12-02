import { parseArgs } from "node:util";
import { bb } from "../lib/bb";
import {
  type Card,
  children,
  focusOf,
  KIND_NAMES,
  levelOf,
  links,
  loadCards,
  principles,
  responsibilityRoot,
  sections,
  valueRoot,
} from "../lib/cards";
import { dayName } from "../lib/focus";
import { readFront, roleFile, stamp } from "../lib/home";
import { type RhythmId, SCOPES, takeUp } from "../lib/reviews";
import { allDisputes, assessments, influences, isValue } from "../lib/values";

export const name = "guide";
export const summary = `[KEY] [--split] [--review ${SCOPES.join("|")}] [--json] — start a проработка with the owner: of the value KEY (without KEY: of the root of values), --split: its parts, --review: that review; prints the thread id`;

const COVERS: Record<string, RhythmId[]> = {
  week: ["week"],
  month: ["month"],
  quarter: ["quarter"],
  year: ["quarter", "year"],
};
const TITLES: Record<string, string> = {
  week: "Обзор недели",
  month: "Обзор месяца",
  quarter: "Обзор квартала",
  year: "Обзор года",
};

function describe(card: Card, cards: Card[]) {
  const found = sections(card.body);
  const name = (key: string) => cards.find((other) => other.key === key)?.title ?? key;
  const link = (strength: number) =>
    strength ? ["слабо", "явно", "определяюще"][strength - 1] : "сила не названа";
  const into = influences(cards)
    .filter((other) => other.to === card.key)
    .map(
      (other) =>
        `${name(other.from)} ${other.sign > 0 ? "поднимает" : "роняет"}, ${link(other.strength)}`,
    );
  const own = principles(card);
  const last = assessments(cards).findLast((entry) => entry.value === card.key);
  return [
    `## ${card.title} (${card.key}) · ${KIND_NAMES[card.kind]}${card.kind === "limit" ? "" : ` · ${levelOf(card)}`}${card.draft ? " · название черновое" : ""} · ${card.note}`,
    ...(card.kind === "limit"
      ? []
      : [
          `Состояние: ${card.state ? `${card.state} (оценил ${last?.by ?? "?"}, ${last ? stamp(last.at) : "?"})` : "нет оценки"}`,
        ]),
    `Что это: ${found["Что это"] || "не заполнено"}`,
    `Как видно, что хорошо: ${card.measure ? `мерило ${card.measure.good}${card.measure.unit ? ` ${card.measure.unit}` : ""}. ` : ""}${found["Как видно, что хорошо"] || (card.measure ? "" : "не заполнено")}`,
    ...(card.kind === "goal" ? [`К какому сроку: ${card.horizon ?? "не заполнено"}`] : []),
    `Принципы: ${own.length ? "\n" + own.map((principle) => `- ${principle.text}${principle.from ? ` (из ${principle.from})` : ""}`).join("\n") : "пока нет"}`,
    `На неё влияют: ${into.join("; ") || "никто"}`,
    `Она влияет: ${
      links(card, cards)
        .map(
          (other) =>
            `${name(other.to)} ${other.sign > 0 ? "поднимает" : "роняет"}, ${link(other.strength)} (${card.key}>${other.to})`,
        )
        .join("; ") || "ни на что"
    }`,
    ...allDisputes(cards)
      .filter((other) => other.inside === card.key)
      .map((other) => `Спор ${other.id}: ${other.line.slice(2)}`),
  ].join("\n");
}

export async function run(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { json: { type: "boolean" }, split: { type: "boolean" }, review: { type: "string" } },
    allowPositionals: true,
  });
  const cards = loadCards();
  const root = valueRoot(cards);
  const home = responsibilityRoot(cards);
  if (!root || !home) throw new Error("нет корней: сначала mgr init");
  const review = values.review;
  if (review && (!SCOPES.includes(review as RhythmId) || positionals[0] || values.split))
    throw new Error(`--review ${SCOPES.join("|")}, без KEY и --split`);
  const card =
    review === "week" || review === "month"
      ? undefined
      : positionals[0]
        ? cards.find((other) => other.key === positionals[0] && other.kind !== "responsibility")
        : root;
  if (positionals[0] && !card)
    throw new Error(`${positionals[0]} — не ценность, не цель и не ограничение`);
  if (values.split && !isValue(card!)) throw new Error(`${card!.key}: дробится ценность или цель`);
  const scope = values.split
    ? "Раздробить"
    : review === "week"
      ? "Обзор недели"
      : review === "month"
        ? "Обзор месяца"
        : card === root
          ? "Жизнь целиком"
          : "Ценность";

  const title = (key: string) => cards.find((other) => other.key === key)?.title ?? key;
  const below = (node: Card) => {
    const queue = [node];
    for (const current of queue) queue.push(...children(cards, current.key));
    return queue.slice(1);
  };
  const focus = focusOf(cards).map(
    (found) => `- ${title(found.key)} (${found.key}) — до ${dayName(found.till)}`,
  );
  const context =
    scope === "Обзор недели"
      ? cards
          .filter((other) => isValue(other) && other !== root && other.review !== "день")
          .map((other) => describe(other, cards))
      : scope === "Обзор месяца"
        ? [
            [
              "Связи без силы:",
              ...influences(cards)
                .filter((found) => !found.strength)
                .map(
                  (found) =>
                    `- ${found.id}: ${title(found.from)} ${found.sign > 0 ? "поднимает" : "роняет"} ${title(found.to)}${found.quote ? ` — «${found.quote}»` : ""}`,
                ),
            ],
            [
              "Открытые споры:",
              ...allDisputes(cards)
                .filter((found) => !found.principle)
                .map(
                  (found) =>
                    `- ${found.id} (внутри ${title(found.inside)}): ${found.line.slice(2)}`,
                ),
            ],
          ].map((lines) => (lines.length > 1 ? lines : [...lines, "нет"]).join("\n"))
        : scope === "Жизнь целиком"
          ? [
              `В фокусе: ${focus.length ? "\n" + focus.join("\n") : "ничего"}`,
              "Верхние ценности и ограничения:",
              ...children(cards, root.key).map((other) => describe(other, cards)),
            ]
          : [
              describe(card!, cards),
              `Внутри: ${card!.inside.map(title).join(", ")}`,
              ...below(card!).map((child) => describe(child, cards)),
            ];

  const role = readFront(roleFile("guide")!);
  const [general] = role.body.split(/^## /m);
  const model = role.front.model?.split("/");
  const heading = review
    ? TITLES[review]
    : `${values.split ? "Раздробить" : "Проработка"}: ${card === root ? root.title.toLowerCase() : card!.title}`;
  const thread = await bb(
    [
      "thread",
      "spawn",
      "--project",
      home.project!,
      ...(home.env ? ["--environment", home.env] : []),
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
      heading,
      "--visibility",
      "visible",
      "--prompt-file",
      "-",
    ],
    {
      stdin: [general.trim(), `# ${heading}\n\n${sections(role.body)[scope]}`, ...context].join(
        "\n\n",
      ),
      timeout: 60_000,
    },
  );
  if (review) takeUp(COVERS[review]);
  console.log(
    values.json
      ? JSON.stringify({ threadId: thread.id, title: heading })
      : `${thread.id} — ${heading}`,
  );
}
