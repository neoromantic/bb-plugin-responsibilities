import type { Board } from "./board";

export type Subscription = NonNullable<Board["subscriptions"]>[number];
export type Monitor = NonNullable<Board["monitors"]>[number];

export const delivery = {
  immediate: "Сообщить сразу",
  digest: "Собрать в сводку",
  pull: "Оставить до чтения",
};
export const byTopic = "По теме в общих каналах";

const families: Record<string, string> = {
  gmail: "Gmail",
  mail: "Почта",
  tg: "Telegram",
  telegram: "Telegram",
  wa: "WhatsApp",
  whatsapp: "WhatsApp",
  messenger: "Messenger",
  web: "Веб",
  github: "GitHub",
  vault: "Заметки",
  files: "Файлы",
  linear: "Linear",
  review: "Напоминание",
  reminder: "Напоминание",
  status: "Состояние сервиса",
  state: "Изменения",
};
export function family(id: string) {
  const prefix = id.split(":")[0]!;
  return families[prefix] ?? prefix;
}

export function channel(id: string, monitors: Monitor[], scope = "") {
  const [prefix, ...rest] = id.split(":");
  const kind = family(id);
  const target = rest.join(":");
  const label = monitors.find((source) => source.name === id)?.label;
  if (["tg", "telegram", "wa", "whatsapp", "messenger"].includes(prefix!)) {
    const chat =
      scope.match(/(?:из|в) чат[ае] «([^»]+)»/iu)?.[1] ??
      scope.match(/название этого диалога\s*[—–:]\s*([^.!?\n]+)/iu)?.[1]?.trim() ??
      scope.match(/\sс ([\p{L}][\p{L}’'-]*(?: [\p{L}][\p{L}’'-]*){0,3}) \(@[\w.]+\)/iu)?.[1];
    if (chat) return `${kind} · ${chat}`;
    if (/^\d+$/.test(target) && !label) return kind;
  }
  if (label) return label;
  if (prefix === "files" && monitors.filter((m) => family(m.name) === kind).length === 1)
    return "Изменения файлов";
  if (prefix === "web" && scope) {
    const url = scope.match(/https?:\/\/[^\s)]+/u)?.[0]?.replace(/[.,;]+$/, "");
    if (url) return url.replace(/^https?:\/\//, "");
  }
  if (!target || !families[prefix!]) return families[prefix!] ?? id;
  return `${kind} · ${target}`;
}

export function threadName(board: Board, id: string) {
  const name =
    board.subscriptionTitles?.[id] ?? board.nodes.find((node) => node.threadId === id)?.title;
  return name?.replace(/^○\s+/, "") || id;
}

const sentences = new Intl.Segmenter("ru", { granularity: "sentence" });
export function shortScope(scope: string) {
  const first = [...sentences.segment(scope)][0]?.segment.trim() ?? scope;
  return first
    .replace(/\s*\([\w.-]+\.[a-z]{2,}(?:,\s*[\w.-]+\.[a-z]{2,})*\)/gi, "")
    .replace(
      /^Реальное изменение доступности, текста, ссылок или состояния /u,
      "Изменения на странице ",
    )
    .replace(
      /^Новые issues, PR и комментарии людей, упавшие проверки в /u,
      "Новые задачи, PR, комментарии и сбои проверок в ",
    );
}

/** A folder source: the notes folder or a Files folder. Its changes are only ever pulled. */
export const fileSource = (id: string) => id === "vault" || id.startsWith("files:");
