import { expect, test } from "bun:test";
import { readFileSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { thread, tree, world } from "./world.test-utils";

test("export on an empty data and notes folder reports no roots instead of failing", () => {
  const w = world();
  const done = w.mgr(["export", "--json"]);
  expect(done.code).toBe(0);
  const board = JSON.parse(done.out);
  expect(board.roots).toEqual({ responsibilities: null, values: null });
  expect(board.nodes).toEqual([]);
  expect(board.reviews).toBeNull();
  expect(board.subscriptions).toEqual([]);
});

test("init grows a working tree from empty folders: values, relations, focus, reviews and their undo need no hand wiring", () => {
  const w = world();
  const ok = (args: string[]) => {
    const done = w.mgr(args);
    expect(done.err).toBe("");
    expect(done.code).toBe(0);
    return done.out;
  };
  expect(w.mgr(["init"]).err).toContain("--project");
  ok(["init", "--project", "proj_test"]);
  expect(w.mgr(["init", "--project", "proj_test"]).err).toContain("узлы уже есть");
  ok(["orient", "add", "--kind", "value", "--title", "Здоровье", "--what", "Тело в порядке"]);
  ok([
    "orient",
    "add",
    "--kind",
    "goal",
    "--title",
    "Бег 10 км",
    "--parent",
    "zdorove",
    "--horizon",
    "2027",
  ]);
  ok([
    "sprout",
    "--key",
    "root",
    "--title",
    "Дом",
    "--what",
    "Квартира и быт",
    "--why",
    "отдельная забота",
  ]);
  ok([
    "influence",
    "add",
    "root-dom",
    "zdorove",
    "--sign",
    "поднимает",
    "--strength",
    "явно",
    "--quote",
    "чистый дом — спокойная голова",
  ]);
  ok(["value", "assess", "zdorove", "--state", "хорошо"]);
  ok(["focus", "add", "zdorove", "--till", "week"]);
  ok(["dispute", "add", "whole", "--a", "zdorove", "--b", "работа допоздна"]);
  ok(["dispute", "resolve", "zdorove~rabota-dopozdna", "--principle", "Сон важнее поздней работы"]);
  ok(["review", "answer", "day", "--focus", "root-dom", "--state", "zdorove=ровно"]);
  expect(w.read(join(w.notes, "Жизнь целиком/Оценки.csv"))).toContain(",zdorove,0,review:day");
  ok(["review", "undo", "day"]);
  expect(w.read(join(w.notes, "Жизнь целиком/Оценки.csv"))).not.toContain("review:day");
  expect(w.read(join(w.notes, "Жизнь целиком/Здоровье/Здоровье.md"))).toContain("state: хорошо");
  expect(ok(["validate"])).toBe("ok: 5 cards");

  const board = JSON.parse(ok(["export", "--json"]));
  expect(board.roots).toEqual({ responsibilities: "root", values: "whole" });
  expect(board.nodes.map((node: { key: string }) => node.key)).toEqual([
    "root",
    "root-dom",
    "whole",
    "zdorove",
    "zdorove-beg-10-km",
  ]);
  expect(board.influences).toEqual([
    expect.objectContaining({
      id: "root-dom>zdorove",
      strength: 2,
      quote: "чистый дом — спокойная голова",
      now: null,
    }),
  ]);
  expect(board.disputes).toEqual([
    expect.objectContaining({
      id: "zdorove~rabota-dopozdna",
      principle: "Сон важнее поздней работы",
    }),
  ]);
  expect(board.focus).toEqual([expect.objectContaining({ key: "zdorove", by: "owner" })]);
  expect(board.nodes.find((node: { key: string }) => node.key === "zdorove").assessment).toEqual(
    expect.objectContaining({ s: 1, by: "owner" }),
  );
  expect(board.reviews.due).toEqual([]);
  expect(
    board.journal.map((entry: { kind: string; undone: unknown }) => [entry.kind, !!entry.undone]),
  ).toEqual([
    ["review", true],
    ["sprout", false],
  ]);
  expect(board).not.toHaveProperty("pendingInteractions");
  expect(board).not.toHaveProperty("asks");

  const card = join(w.notes, "Жизнь целиком/Здоровье/Здоровье.md");
  const written = new Date(2026, 10, 3, 9, 30);
  utimesSync(card, written, written);
  const changedAt = () =>
    JSON.parse(ok(["export", "--json"])).nodes.find(
      (node: { key: string }) => node.key === "zdorove",
    ).changedAt;
  ok(["index"]);
  expect(changedAt()).toBe(written.getTime());
  ok(["card", "set", "zdorove", "Что это", "Тело и сон в порядке"]);
  expect(changedAt()).toBeGreaterThan(written.getTime());

  ok(["dispute", "reopen", "zdorove~rabota-dopozdna"]);
  expect(ok(["principle", "list", "zdorove"])).toBe("принципов пока нет");
  const sprout = JSON.parse(ok(["journal", "--json"])).find(
    (entry: { kind: string }) => entry.kind === "sprout",
  );
  ok(["journal", "undo", sprout.id]);
  expect(ok(["list"])).not.toContain("root-dom");
  const registry = w.json(join(w.home, "registry.json"));
  expect(registry.managers.map((entry: { key: string }) => entry.key)).toEqual(["root"]);
  expect(registry.orientirs.map((entry: { key: string }) => entry.key)).toEqual([
    "whole",
    "zdorove",
    "zdorove-beg-10-km",
  ]);
});

test("a node key equal to the owner's actor id is refused", () => {
  const w = world();
  tree(w);
  const done = w.mgr(
    ["sprout", "--key", "root", "--title", "Ann", "--what", "her", "--why", "test"],
    { env: { NODES_OWNER: "root-ann" } },
  );
  expect(done.code).toBe(1);
  expect(done.err).toContain("NODES_OWNER");
  expect(w.mgr(["list"]).out).not.toContain("root-ann");
});

test("ctx and thread take rules and models from the data folder's overlay over the bundled defaults", () => {
  const w = world([thread("thr_plain", null)]);
  tree(w);
  const bundled = w.mgr(["thread", "root"]);
  expect(bundled.code).toBe(0);
  const spawn = (index: number) => w.calls().filter((call) => call[1] === "spawn")[index];
  expect(spawn(0)).not.toContain("--model");
  expect(w.mgr(["ctx", "root"]).out).toContain("# Managers");

  w.put(
    join(w.home, "MANAGERS.md"),
    "---\nmodel: codex/test-model/high\nasleep: codex/test-sleepy/low\n---\n# Local rules\nOnly here.\n",
  );
  w.put(
    join(w.home, "roles/value.md"),
    "---\nmodel: claude-code/test-value/medium\n---\nЛокальная ценность.\n",
  );
  const ctx = w.mgr(["ctx", "root"]).out;
  expect(ctx).toContain("# Local rules");
  expect(ctx).not.toContain("# Managers");
  expect(ctx).not.toContain("test-model");
  expect(w.mgr(["thread", "root-dom"]).code).toBe(0);
  expect(spawn(1)).toEqual(
    expect.arrayContaining(["--model", "test-model", "--parent-thread", bundled.out]),
  );
  expect(w.mgr(["card", "set", "zdorove", "level", "советуется"]).code).toBe(0);
  const whole = w.json(join(w.home, "state/wiring.json")).whole.thread;
  expect(spawn(2)).toEqual(
    expect.arrayContaining(["--model", "test-value", "--title", "○ Жизнь целиком"]),
  );
  expect(spawn(3)).toEqual(
    expect.arrayContaining([
      "--model",
      "test-value",
      "--title",
      "○ Здоровье",
      "--parent-thread",
      whole,
    ]),
  );
  expect(w.mgr(["ctx", "zdorove"]).out).toContain("Локальная ценность.");
  expect(w.mgr(["ctx", "zdorove"]).out).not.toContain("исполнител");
  expect(w.json(join(w.home, "state/thread-context.json")).threads[whole]).not.toContain(
    "исполнител",
  );
});

test("a node thread is told who it is and that executors do its work: the cache is written before its delayed first turn and holds node threads only", () => {
  const w = world([thread("thr_plain", null)]);
  tree(w);
  const id = w.mgr(["thread", "root-dom"]).out.split("\n").at(-1)!;
  const spawn = w.calls().filter((call) => call[1] === "spawn");
  expect(spawn.every((call) => call.includes("--send-at"))).toBe(true);
  const cache = () => w.json(join(w.home, "state/thread-context.json")).threads;
  expect(Object.keys(cache()).sort()).toEqual(
    [id, w.json(join(w.home, "state/wiring.json")).root.thread].sort(),
  );
  expect(cache()[id]).toContain("○ Дом");
  expect(cache()[id]).toContain(join(w.notes, "Ответственности/Дом.md"));
  expect(cache()[id]).toContain(`\`${join(w.home, "bin/mgr")} ctx\``);
  expect(cache()[id]).toContain("один раз");
  expect(cache()[id]).toContain("После сжатия контекста (compact) не перечитывай");
  expect(cache()[id]).toContain("её работу делают исполнители");
  expect(w.mgr(["ctx", "root-dom"]).out.split("\n")[4]).toContain("Его задачу сам не делай");
  expect(w.prompt(id)).toContain("Это первое сообщение треда: один раз выполни");
  expect(cache().thr_plain).toBeUndefined();

  expect(w.mgr(["card", "set", "root-dom", "Что это", "Квартира, быт и ремонт"]).code).toBe(0);
  expect(cache()[id]).toContain("Квартира, быт и ремонт");

  for (const heading of ["Что это", "Зачем", "Можно без вопроса", "Только с тобой"])
    expect(w.mgr(["card", "set", "root-dom", heading, "длинная карточка ".repeat(40)]).code).toBe(
      0,
    );
  const childRules = readFileSync(join(import.meta.dir, "../rules/children.md"), "utf8").replaceAll(
    "{{mgr}}",
    join(w.home, "bin/mgr"),
  );
  expect(`${cache()[id]}\n\n${childRules}`.length).toBeLessThanOrEqual(4096);
  expect(cache()[id]).toContain("Только с тобой: длинная карточка");
  expect(cache()[id]).toContain("Его задачу сам не делай");
  expect(cache()[id]).toContain("Перечитай, только если факты изменились");

  expect(w.mgr(["dispatch", "--as", "writer", "--prompt", "Черновик"], { thread: id }).code).toBe(
    0,
  );
  const worker = w.state().threads.at(-1).id;
  expect(cache()[worker]).toBeUndefined();
  expect(Object.keys(cache())).toHaveLength(2);
});

test("a command file in the data folder extends mgr", () => {
  const w = world();
  w.put(
    join(w.home, "commands/hello.ts"),
    'export const name = "hello";\nexport const summary = "local";\nexport function run() {\n  console.log("hi");\n}\n',
  );
  expect(w.mgr(["hello"]).out).toBe("hi");
  expect(w.mgr(["help"]).out).toContain("hello");
});

test("a note the last export read as plain becomes a node once it is edited, and stops being one the same way", () => {
  const w = world();
  tree(w);
  const note = join(w.notes, "Сад.md");
  const nodes = () =>
    JSON.parse(w.mgr(["export", "--json"]).out).nodes as { key: string; note: string }[];
  const keys = () => nodes().map((node) => node.key);
  const text = w.read(join(w.notes, nodes().find((node) => node.key === "root-dom")!.note));
  const plain = "Полить яблони.\n";
  w.put(note, plain);
  expect(keys()).not.toContain("sad");
  w.put(note, text.replace(/^node: .*$/m, "node: sad"));
  expect(w.mgr(["list"]).out).toContain("sad");
  expect(keys()).toContain("sad");
  w.put(note, plain);
  expect(keys()).not.toContain("sad");
});
