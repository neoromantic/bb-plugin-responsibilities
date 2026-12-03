import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FOCUS, type Focus, focusLine, guarded, loadCards, sectionOrder, valueRoot } from "./cards";
import { today, VAULT, write } from "./home";
import { addDays, start } from "./reviews";
import { setSectionIn } from "./vault";

export function setFocus(list: Focus[], cards = loadCards()) {
  const root = valueRoot(cards);
  if (!root) throw new Error("нет корня ценностей: сначала mgr init");
  const file = join(VAULT, root.note);
  const text = list.map((focus) => focusLine(focus, cards)).join("\n");
  guarded([file], () =>
    write(file, setSectionIn(readFileSync(file, "utf8"), FOCUS, text, sectionOrder(root))),
  );
}

export function tillOf(word: string) {
  if (word === "today") return today();
  if (word === "week") return addDays(start("week", today()), 6);
  const date = new Date(`${word}T12:00:00Z`);
  if (!/^\d{4}-\d\d-\d\d$/.test(word) || isNaN(+date) || date.toISOString().slice(0, 10) !== word)
    throw new Error("--till: today, week или дата ГГГГ-ММ-ДД");
  if (word < today()) throw new Error(`--till ${word} уже прошло`);
  return word;
}

export const dayName = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
