import { expect, test } from "bun:test";
import { join } from "node:path";
import { thread, tree, world } from "./world.test-utils";

const ok = (w: ReturnType<typeof world>, args: string[], options = {}) => {
  const done = w.mgr(args, options);
  expect(done.err).toBe("");
  expect(done.code).toBe(0);
  return done.out;
};
const node = (w: ReturnType<typeof world>, key: string) =>
  JSON.parse(ok(w, ["export", "--json"])).nodes.find((n: { key: string }) => n.key === key);
const note = (w: ReturnType<typeof world>, key: string) => w.read(join(w.notes, node(w, key).note));

test("rhythm on a card takes a word or 1–90 days, empty removes it, and a node cannot set its own", () => {
  const w = world([thread("thr_home", null)]);
  tree(w);
  ok(w, ["card", "set", "root-dom", "thread", "thr_home"]);
  ok(w, ["card", "set", "root-dom", "rhythm", "неделя"]);
  expect(node(w, "root-dom")).toMatchObject({ rhythm: "неделя", rhythmBy: null });
  ok(w, ["card", "set", "root-dom", "rhythm", "14"]);
  expect(node(w, "root-dom").rhythm).toBe(14);
  for (const bad of ["91", "0 9 * * *", "раз в неделю"])
    expect(w.mgr(["card", "set", "root-dom", "rhythm", bad]).err).toContain("rhythm: нужно");
  expect(
    w.mgr(["card", "set", "root-dom", "rhythm", "день"], { thread: "thr_home" }).err,
  ).toContain("свой ритм узел не меняет");
  expect(w.mgr(["card", "set", "zdorove", "rhythm", "день"]).err).toContain(
    "только у ответственности",
  );
  ok(w, ["card", "set", "root-dom", "rhythm", ""]);
  expect(node(w, "root-dom").rhythm).toBeNull();
  expect(ok(w, ["validate"])).not.toContain("rhythm");
});

function decided() {
  const w = world([thread("thr_home", null), thread("thr_root", null)]);
  tree(w);
  ok(w, ["card", "set", "root-dom", "thread", "thr_home"]);
  ok(w, ["card", "set", "root", "thread", "thr_root"]);
  const clock = (id: string, name: string, cron: string, enabled = true) => ({
    id,
    name,
    enabled,
    projectId: "proj_test",
    trigger: { triggerType: "schedule", cron },
    execution: { targetThreadId: "thr_home" },
  });
  w.setState((state) => {
    state.automations = [
      clock("auto_stats", "○ Дом · статистика", "0 9 * * *"),
      clock("auto_review", "○ Дом · обзор", "0 10 1,15 * *", false),
    ];
  });
  const file = (content: object) => {
    const path = join(w.root, `decisions-${Math.random()}.json`);
    w.put(path, JSON.stringify(content));
    return path;
  };
  return { w, file };
}

test("rhythm apply reads decisions by node key: the rhythm in the table's words, who chose it, the agreed check, the automation that carries it", () => {
  const { w, file } = decided();
  const decisions = file({
    about: "прочее в файле не читается",
    decisions: {
      root: {
        rhythm: "раз в две недели",
        by: "delegated",
        check: "Здоровье дерева: что стоит без движения.",
        status: "согласие владельца",
        existing: "раз в неделю (уже работает)",
      },
      "root-dom": {
        rhythm: "дважды в месяц",
        by: "owner",
        check: null,
        automationId: "auto_review",
      },
    },
    proposals: { "root-dom": { rhythm: "раз в день" }, later: { rhythm: "раз в месяц" } },
  });
  const dry = ok(w, ["rhythm", "apply", "--dry-run", decisions]);
  expect(dry).toContain("root: ритм — → 14 дн. (по поручению)");
  expect(dry).toContain("root-dom: ритм — → дважды в месяц, ведёт расписание BB auto_review");
  expect(dry).toContain("root-dom: расписание BB «○ Дом · обзор» (0 10 1,15 * *) на паузе");
  expect(dry).toContain("черновики, не действуют и не хранятся: later");
  expect(dry).toEndWith(
    "будет — ритм: 2 · «По ритму» записано: 1 · дописано: 0 · формулировка отличается: 0 · без by: 0 · черновиков: 1 · без изменений: 0",
  );
  expect(node(w, "root").rhythm).toBeNull();

  const applied = ok(w, ["rhythm", "apply", decisions]);
  expect(applied).toEndWith(
    "ритм: 2 · «По ритму» записано: 1 · дописано: 0 · формулировка отличается: 0 · без by: 0 · черновиков: 1 · без изменений: 0",
  );
  expect(node(w, "root")).toMatchObject({
    rhythm: 14,
    rhythmBy: "delegated",
    rhythmAutomation: null,
    sections: { "По ритму": "Здоровье дерева: что стоит без движения." },
  });
  expect(node(w, "root-dom")).toMatchObject({
    rhythm: "дважды в месяц",
    rhythmBy: null,
    rhythmAutomation: "auto_review",
  });
  expect(note(w, "root-dom")).toContain("rhythm_automation: auto_review");
  expect(ok(w, ["rhythm", "apply", decisions])).toEndWith(
    "ритм: 0 · «По ритму» записано: 0 · дописано: 0 · формулировка отличается: 0 · без by: 0 · черновиков: 1 · без изменений: 2",
  );
  expect(JSON.parse(ok(w, ["rhythm", "automations"]))).toEqual({ auto_review: "paused" });
  expect(ok(w, ["validate"])).not.toContain("rhythm");

  ok(w, ["card", "set", "root-dom", "rhythm", "неделя"]);
  expect(node(w, "root-dom")).toMatchObject({ rhythm: "неделя", rhythmAutomation: null });
  ok(w, ["card", "set", "root", "rhythm", "14"]);
  expect(node(w, "root").rhythmBy).toBeNull();
});

test("an existing «По ритму» is replaced or added to only by an explicit agreement; otherwise it stays and is named", () => {
  const { w, file } = decided();
  ok(w, ["card", "set", "root-dom", "По ритму", "- раз в месяц сверить счётчики"]);
  ok(w, ["card", "set", "root", "По ритму", "- ежедневный проход по сбоям"]);
  const differs = file({
    decisions: {
      "root-dom": { rhythm: "раз в месяц", by: "owner", check: "Счётчики и тарифы." },
      root: { rhythm: "раз в неделю", by: "owner", check: "Здоровье дерева раз в неделю." },
    },
  });
  expect(ok(w, ["rhythm", "apply", differs])).toEndWith(
    "ритм: 2 · «По ритму» записано: 0 · дописано: 0 · формулировка отличается: 2 · без by: 0 · черновиков: 0 · без изменений: 0",
  );
  expect(node(w, "root-dom")).toMatchObject({
    rhythm: "месяц",
    sections: { "По ритму": "- раз в месяц сверить счётчики" },
  });

  const agreed = file({
    decisions: {
      "root-dom": {
        rhythm: "раз в месяц",
        by: "owner",
        check: "Счётчики и тарифы.",
        check_replaces: "- раз в месяц сверить счётчики",
      },
      root: {
        rhythm: "раз в неделю",
        by: "owner",
        check: "Здоровье дерева раз в неделю.",
        check_adds: true,
      },
    },
  });
  const done = ok(w, ["rhythm", "apply", agreed]);
  expect(done).toContain("root-dom: «По ритму» заменено: Счётчики и тарифы.");
  expect(done).toContain("root: «По ритму» дописано: Здоровье дерева раз в неделю.");
  expect(node(w, "root-dom").sections["По ритму"]).toBe("Счётчики и тарифы.");
  expect(node(w, "root").sections["По ритму"]).toBe(
    "- ежедневный проход по сбоям\n\nЗдоровье дерева раз в неделю.",
  );
  expect(ok(w, ["rhythm", "apply", agreed])).toEndWith(
    "ритм: 0 · «По ритму» записано: 0 · дописано: 0 · формулировка отличается: 0 · без by: 0 · черновиков: 0 · без изменений: 2",
  );
});

test("an entry without by is not applied whatever its status says; an unknown node or rhythm applies nothing", () => {
  const { w, file } = decided();
  const unsigned = ok(w, [
    "rhythm",
    "apply",
    file({
      decisions: {
        root: { rhythm: "раз в день", status: "согласие владельца" },
        "root-dom": { rhythm: "раз в 3 дня", by: "owner" },
      },
    }),
  ]);
  expect(unsigned).toContain("без by (owner | delegated), не применены: root");
  expect(unsigned).toEndWith("без by: 1 · черновиков: 0 · без изменений: 0");
  expect(node(w, "root").rhythm).toBeNull();
  expect(node(w, "root-dom").rhythm).toBe(3);

  for (const [decisions, problem] of [
    [
      {
        root: { rhythm: "раз в неделю", by: "owner" },
        ghost: { rhythm: "раз в день", by: "owner" },
      },
      "ghost: нет такой ответственности",
    ],
    [
      {
        root: { rhythm: "раз в неделю", by: "owner" },
        "root-dom": { rhythm: "дважды в день", by: "owner" },
      },
      "root-dom: ритм «дважды в день»",
    ],
    [
      { root: { rhythm: "раз в неделю (уже работает)", by: "owner" } },
      "root: ритм «раз в неделю (уже работает)»",
    ],
  ] as const) {
    const refused = w.mgr(["rhythm", "apply", file({ decisions })]);
    expect(refused.code).toBe(1);
    expect(refused.err).toContain("ничего не применено");
    expect(refused.err).toContain(problem);
  }
  expect(node(w, "root").rhythm).toBeNull();
  expect(w.mgr(["rhythm", "apply", file({ rhythms: [] })]).err).toContain('{"decisions"');
  expect(
    ok(w, [
      "rhythm",
      "apply",
      file({ decisions: { root: { rhythm: "нет (спит)", by: "owner" } } }),
    ]),
  ).toEndWith("без изменений: 1");
});

test("a look's journal line comes from the plugin, has no undo, and a node cannot write its own", () => {
  const { w } = decided();
  const line = "Корень: посмотрел по ритму «день» — обновил «Сейчас».";
  ok(w, ["journal", "look", "root"], { stdin: line });
  const [entry] = JSON.parse(ok(w, ["export", "--json"])).journal;
  expect(entry).toMatchObject({ node: "root", kind: "look", text: line, undoable: false });
  expect(w.mgr(["journal", "undo", entry.id]).err).toContain("это факт, отменять нечего");
  expect(w.mgr(["journal", "look", "root"], { stdin: line, thread: "thr_root" }).err).toContain(
    "пишет плагин",
  );
  expect(w.mgr(["journal", "look", "ghost"], { stdin: line }).err).toContain("unknown node");
});
