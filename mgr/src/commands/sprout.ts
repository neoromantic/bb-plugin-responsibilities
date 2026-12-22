import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { bb } from "../lib/bb";
import {
  addDecision,
  addNote,
  type Card,
  children,
  KIND_NAMES,
  linkTo,
  loadCards,
  ONTOLOGY,
  saveCard,
  sections,
  slug,
  WIRING,
  writeIndex,
} from "../lib/cards";
import { at, OWNER_NAME, readJson, today, VAULT, VAULT_NOTE, write, writeJson } from "../lib/home";
import { record } from "../lib/journal";
import { caller, ownerOf } from "../lib/node";
import { parseNote, setFront } from "../lib/vault";

export const name = "sprout";
export const summary = `--title "…" --what "…" --why "…" [--key PARENT]… — a росток beside the (first) parent's note: under a responsibility a responsibility, level «советуется», nothing without asking; under values a part of them, inside each, asleep · sprout keep KEY — the owner keeps it · sprout rm KEY — undo it`;

const NOTHING_YET = "- пока ничего: что можно без вопроса, решаешь ты";

async function within(cards: Card[], key: string) {
  if (!process.env.BB_THREAD_ID) return;
  const me = (await ownerOf(process.env.BB_THREAD_ID, cards))?.card;
  if (!me) return;
  for (
    let current = cards.find((card) => card.key === key);
    current;
    current = cards.find((card) => card.key === current!.parent)
  )
    if (current.key === me.key) return;
  throw new Error(`${key} не в поддереве ${me.key}: это может только узел выше`);
}

function commit(path: string, message: string, key: string) {
  if (Bun.spawnSync(["git", "-C", VAULT, "ls-files", "--error-unmatch", "--", path]).exitCode !== 0)
    return;
  const args = ["commit", "-m", message, "--key", key, "--zone-ok", path];
  const done = Bun.spawnSync([VAULT_NOTE, ...args]);
  if (done.exitCode === 0) return;
  const again = [at("bin/vault-note"), ...args]
    .map((word) => (/^[\w./-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`))
    .join(" ");
  console.error(
    `mgr: ${key}: росток убран здесь, но фиксация заметки ${path} не прошла:\n${done.stderr.toString().trim()}\nПовтори, когда причина устранена: ${again}`,
  );
  process.exitCode = 1;
}

const unknown = (key: string): never => {
  throw new Error(`unknown node: ${key}`);
};

async function grow(argv: string[]) {
  const { values } = parseArgs({
    args: argv,
    options: {
      title: { type: "string" },
      what: { type: "string" },
      why: { type: "string" },
      key: { type: "string", multiple: true },
    },
  });
  const { title, what, why } = values;
  if (!title?.trim() || !what?.trim() || !why?.trim()) throw new Error(`usage: sprout ${summary}`);
  const cards = loadCards();
  const parents = values.key
    ? values.key.map((key) => cards.find((card) => card.key === key) ?? unknown(key))
    : [(await caller(cards)).card];
  const [parent] = parents;
  const responsibility = parent.kind === "responsibility";
  if (
    parents.some(
      (other) => other.kind === "limit" || (other.kind === "responsibility") !== responsibility,
    )
  )
    throw new Error(
      `росток растёт под одной ответственностью или под ценностями и целями, а не под ${parents.map((other) => KIND_NAMES[other.kind]).join(" и ")}`,
    );
  if (responsibility && parents.length > 1) throw new Error("у ответственности один родитель");
  for (const other of parents) await within(cards, other.key);
  if (/[\\/:#|^[\]]/.test(title))
    throw new Error("в названии не может быть / \\ : # | ^ [ ]: это имя заметки");
  if (
    children(cards, parent.key).some(
      (child) => child.title.toLowerCase() === title.trim().toLowerCase(),
    )
  )
    throw new Error(`у ${parent.key} уже есть «${title.trim()}»`);
  const key = `${parent.key}-${slug(title)}`;
  if (cards.some((card) => card.key === key)) throw new Error(`узел ${key} уже есть`);
  const note = join(dirname(parent.note), `${title.trim()}.md`);
  if (existsSync(join(VAULT, note))) throw new Error(`заметка ${note} уже есть`);

  const inside = parents.map((other) => linkTo(other.note));
  const front = responsibility
    ? { node: key, kind: "responsibility", parent: inside[0], level: "советуется", sprout: today() }
    : {
        node: key,
        kind: "value",
        parent: inside.length > 1 ? inside : inside[0],
        level: "спит",
        sprout: today(),
      };
  const only = sections(parent.body)["Только с тобой"];
  addNote(
    note,
    front,
    responsibility
      ? [
          ["Что это", what.trim()],
          ["Зачем", why.trim()],
          ["Можно без вопроса", NOTHING_YET],
          ["Только с тобой", only],
        ]
      : [["Что это", what.trim()]],
    parent,
  );
  addDecision(parent, `- ${today()} — Новый росток «${title.trim()}»: ${why.trim()}`);
  record({
    kind: "sprout",
    key,
    line: `${parent.title}: новый росток «${title.trim()}» — ${why.trim()}`,
  });
  console.log(`${key}: росток «${title.trim()}» в ${note}`);
}

export async function run(argv: string[]) {
  const [verb, key] = argv;
  if (verb !== "keep" && verb !== "rm") return grow(argv);
  const cards = loadCards();
  const card = cards.find((candidate) => candidate.key === key);
  if (!card) throw new Error(`unknown node: ${key}`);
  if (!card.sprout) throw new Error(`${key} — не росток`);
  if (card.thread && card.thread === process.env.BB_THREAD_ID)
    throw new Error(`росток не решает о себе сам: это решает ${OWNER_NAME}`);
  if (verb === "keep") {
    saveCard({ ...card, sprout: undefined }, cards);
    writeIndex();
    return console.log(`${key}: оставлен`);
  }

  if (children(cards, key).length) throw new Error(`под ${key} есть узлы: сначала убери их`);
  const file = join(VAULT, card.note);
  const note = parseNote(
    setFront(
      readFileSync(file, "utf8"),
      Object.fromEntries(ONTOLOGY.map((field) => [field, null])),
    ),
  );
  let end = note.decisions + 1;
  while (
    end < note.end &&
    (!note.lines[end].trim() || /^- \d{4}-\d\d-\d\d — /.test(note.lines[end]))
  )
    end++;
  note.lines.splice(note.block, end - note.block);
  const rest = note.lines.join("\n").replace(/^---\n---(\n|$)/, "");
  if (rest.trim()) write(file, rest);
  else rmSync(file);
  const wiring = readJson<Record<string, unknown>>(WIRING, {});
  delete wiring[key];
  writeJson(WIRING, wiring);
  if (card.thread) await bb(["thread", "archive", card.thread]);
  const parent = cards.find((candidate) => candidate.key === card.parent);
  if (parent) addDecision(parent, `- ${today()} — Росток «${card.title}» убран.`);
  writeIndex();
  console.log(`${key}: росток убран`);
  commit(card.note, `убран росток «${card.title}»`, key);
}
