import { existsSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { bb } from "../lib/bb";
import { guarded, loadCards, WIRING } from "../lib/cards";
import { readJson, VAULT, write, writeJson } from "../lib/home";
import { startReviews } from "../lib/reviews";
import { blockText, setFront } from "../lib/vault";

export const name = "init";
export const summary = `[--project ID] [--environment ID] [--title "Ответственности"] [--values "Жизнь целиком"] — the first two nodes of an empty notes folder: the root of responsibilities (key root) and the root of values (key whole), each in its own folder; --project defaults to the caller's BB project`;

const UNSAFE = /[\\/:*?"<>|#^[\]]/;

export async function run(argv: string[]) {
  const { values } = parseArgs({
    args: argv,
    options: {
      project: { type: "string" },
      environment: { type: "string" },
      title: { type: "string" },
      values: { type: "string" },
    },
  });
  if (loadCards().length)
    throw new Error("узлы уже есть: init создаёт корни только в пустой папке заметок (mgr list)");
  const project =
    values.project ??
    (process.env.BB_THREAD_ID
      ? (await bb(["thread", "show", process.env.BB_THREAD_ID])).thread.projectId
      : undefined);
  if (!project)
    throw new Error("--project ID: BB-проект, где будут жить треды узлов (bb project list)");
  const titles = {
    root: values.title?.trim() || "Ответственности",
    whole: values.values?.trim() || "Жизнь целиком",
  };
  for (const title of Object.values(titles))
    if (UNSAFE.test(title))
      throw new Error(
        `«${title}»: в названии не может быть / \\ : * ? " < > | # ^ [ ] — это имя заметки`,
      );
  const notes = {
    root: join(titles.root, `${titles.root}.md`),
    whole: join(titles.whole, `${titles.whole}.md`),
  };
  for (const note of Object.values(notes))
    if (existsSync(join(VAULT, note))) throw new Error(`${note} уже есть`);
  const wires = { project, ...(values.environment ? { env: values.environment } : {}) };
  guarded([join(VAULT, notes.root), join(VAULT, notes.whole), WIRING], () => {
    write(
      join(VAULT, notes.root),
      setFront("", { node: "root", kind: "responsibility", level: "советуется" }) +
        blockText(
          "responsibility",
          [
            ["Что это", "Корень дерева ответственностей: всё, о чём заботятся узлы, лежит внутри."],
            ["Зачем", "Чтобы у каждого дела был свой узел и было видно, кто за что отвечает."],
            ["Можно без вопроса", "- пока ничего: что можно без вопроса, решаешь ты"],
            ["Только с тобой", "- деньги, сообщения людям, публичное и необратимое"],
          ],
          "",
        ),
    );
    write(
      join(VAULT, notes.whole),
      setFront("", { node: "whole", kind: "value" }) +
        blockText("value", [["Что это", "Всё, что тебе важно: ценности и цели лежат внутри."]], ""),
    );
    writeJson(WIRING, { ...readJson(WIRING, {}), root: wires, whole: wires });
  });
  startReviews();
  console.log(`root: ${notes.root}\nwhole: ${notes.whole}`);
}
