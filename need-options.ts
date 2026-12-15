import { createHash } from "node:crypto";
import { advice, privateRequest, type Reference, type Submission } from "./needs";

export const numbered = /^\d{1,2}[.)] /;
export const optionHeading = /^(?:варианты(?: ответа)?|ответы|options|choices)\s*[:—–-]\s*/i;
export const marker = /^(?:вариант\s+)?[АБВГДЕABCDEF](?:[).:]|\s+[—–-])\s+/i;
const bullet = /^[-•]\s+/;
const separator = / *(?:(?<!\d)\/|\/(?!\d)|;|,| или | or ) */i;
const short =
  /^(?:[АБВГДЕABCDEF]|да|нет|yes|no|сегодня|завтра|послезавтра|в (?:понедельник|среду|четверг|пятницу|субботу|воскресенье)|во вторник)$/i;
const openQuestion =
  /^(?:что|кто|как\S*|почему|зачем|когда|где|куда|откуда|сколько|чем|кого|кому|о чём)(?: |$)/i;
const choose = /(?:^| )(?:выбор|выбрать|выбер(?:и|ите|ем)|выбираем|предпочитаешь)(?: |$)/i;
const chooser =
  /^(?:како[йе]|какая|какую|какие|когда|что (?:делать|делаем|сделать|лучше)|как поступить|реши|варианты?|\S+ть)(?: |,|$)/i;
const splitMarkers =
  /(?:[;,]| или ) *(?=(?:вариант )?[АБВГДЕABCDEF](?:[):.]| [—–-]) )| +(?=[АБВГДЕABCDEF]\) )/i;

function alternatives(summary: string, lines: string[]) {
  const question = summary
    .replace(numbered, "")
    .replace(/[?.!]$/, "")
    .replace(/, (?:только |лишь )?(?:если|при условии) .+$/i, "");
  const start = lines.findIndex(
    (line, i) =>
      optionHeading.test(line) ||
      marker.test(line) ||
      (i === 0 && choose.test(question) && bullet.test(line)),
  );
  if (start >= 0) {
    const head = lines[start]!;
    const index = head.replace(optionHeading, "") ? start : start + 1;
    const first = lines[index]?.replace(optionHeading, "");
    if (!first) return;
    if (marker.test(first) || bullet.test(first)) {
      const prefix = marker.test(first) ? marker : bullet;
      const list = [first];
      while (prefix.test(lines[index + list.length] ?? "")) list.push(lines[index + list.length]!);
      const labels = list.flatMap((s) => s.replace(bullet, "").split(splitMarkers));
      return { labels, listed: lines.slice(index, index + list.length).join(" ") };
    }
    return { labels: first.split(separator), listed: lines[index] };
  }

  const parts = /^(.+?)(?:: | [—–] )(.+)$/.exec(question);
  if (parts && (chooser.test(parts[1]!) || choose.test(parts[1]!))) {
    const list = parts[2]!;
    if (marker.test(list)) return { labels: list.split(splitMarkers) };
    const labels = list.split(separator);
    if (
      labels.length > 1 &&
      (/ \/ |;| или | or /i.test(list) || labels.every((s) => short.test(s)) || labels.length > 2)
    )
      return { labels };
  }
  const direct = question.replace(
    /^(?:выбрать|выбер(?:и|ите|ем)|выбираем|вариант|что лучше|когда [^ ]+|[^ ]+ть)\s+/i,
    "",
  );
  const first = lines[0];
  for (const phrase of [direct, first?.replace(advice, "").replace(/[.!]$/, "")]) {
    const labels = phrase?.split(separator);
    if (labels && labels.length > 1 && labels.every((s) => short.test(s)))
      return { labels, listed: phrase !== direct ? first : undefined };
  }
  if (
    summary.endsWith("?") &&
    !openQuestion.test(question) &&
    lines.some(
      (s) => advice.test(s) && /^(?:да|нет)(?:[,.!]|\s+[—–-]|$)/i.test(s.replace(advice, "")),
    )
  )
    return { labels: ["Да", "Нет"] };
}

export function quickReplies(
  facts: Pick<Submission, "summary" | "context" | "remaining">,
  lines: string[],
  card?: Reference,
) {
  if (privateRequest.test([facts.summary, facts.context, facts.remaining].join(" "))) return;
  const offer = alternatives(facts.summary, lines);
  if (!offer) return;
  const labels = offer.labels.map((s) =>
    s
      .trim()
      .replace(/\.$/, "")
      .replace(/^«(.+)»$/, "$1"),
  );
  if (
    labels.length < 2 ||
    labels.length > 6 ||
    labels.some((label) => !label || label.length > 100 || label.includes("…")) ||
    new Set(labels.map((s) => s.toLowerCase())).size !== labels.length
  )
    return;
  const key = createHash("sha256")
    .update(JSON.stringify([card?.id, card?.version, facts, labels]))
    .digest("hex")
    .slice(0, 20);
  return {
    ...(offer.listed && { listed: offer.listed }),
    choices: {
      mode: "one",
      options: labels.map((label, i) => ({ id: `${key}-${i + 1}`, label })),
    } satisfies Submission["choices"],
  };
}
