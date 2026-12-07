import { bb } from "../lib/bb";
import { stamp } from "../lib/home";

export const name = "looks";
export const summary =
  "due [--json] — who gets the next look by rhythm and what keeps the others: the plugin's own choice, read-only";

type Due = {
  on: boolean;
  perDay: number;
  holding: string | null;
  next: string | null;
  nodes: {
    key: string;
    rhythm: string | number | null;
    due: number | null;
    why: string | null;
    late: boolean;
  }[];
};

export async function run(argv: string[]) {
  if (argv[0] !== "due" || argv.slice(1).some((arg) => arg !== "--json"))
    throw new Error(`usage: mgr looks ${summary}`);
  const found: Due = await bb(["signals", "looks"]);
  if (argv.includes("--json")) return console.log(JSON.stringify(found, null, 2));
  const late = found.nodes.filter((node) => node.late).map((node) => node.key);
  console.log(
    [
      `Взгляды ${found.on ? "включены" : "выключены: никого не будят"}. По выбранным ритмам ≈ ${(Math.round(found.perDay * 10) / 10).toLocaleString("ru")} в день.`,
      ...(found.on
        ? [
            found.next
              ? `Сейчас взгляд получит ${found.next}.`
              : found.holding
                ? `Идёт взгляд ${found.holding}: следующий после него.`
                : "Сейчас взгляд никому не положен.",
          ]
        : []),
      ...(late.length ? [`Опоздали больше чем на полпериода: ${late.join(", ")}.`] : []),
      ...found.nodes.map((node) =>
        [
          node.key,
          node.rhythm === null
            ? "—"
            : typeof node.rhythm === "number"
              ? `${node.rhythm} дн.`
              : node.rhythm,
          ...(node.due === null
            ? []
            : [
                `${found.on ? "срок" : "первый срок после включения"} ${stamp(new Date(node.due))}`,
              ]),
          ...(node.why ? [node.why] : []),
        ].join(" · "),
      ),
    ].join("\n"),
  );
}
