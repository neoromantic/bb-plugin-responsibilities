import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { thread, type Thread, tree, world, type World } from "./world.test-utils";

function dispatchedChild(flags: string[] = [], threads: Thread[] = []) {
  const w = world([thread("thr_owner", null), ...threads]);
  const done = w.mgr(["dispatch", "--prompt", "Собери отчёт", ...flags], { thread: "thr_owner" });
  expect(done.err).toBe("");
  const id: string = JSON.parse(done.out).threadId;
  w.setState((state) =>
    Object.assign(
      state.threads.find((one: Thread) => one.id === id)!,
      { status: "idle", output: "Готово: отчёт в report.md" },
    ),
  );
  return { w, id };
}

const archived = (w: World, id: string) =>
  !!w.state().threads.find((one: Thread) => one.id === id).archivedAt;

function git(cwd: string, ...args: string[]) {
  const done = Bun.spawnSync(["git", ...args], {
    cwd,
    env: {
      PATH: process.env.PATH!,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.com",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.com",
    },
  });
  if (done.exitCode !== 0) throw new Error(done.stderr.toString());
}

function worktree(w: World, id: string) {
  const repo = join(w.root, "repo"),
    path = join(w.root, "child-worktree");
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  writeFileSync(join(repo, "a.txt"), "a\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "base");
  git(repo, "worktree", "add", "-q", "-b", "task", path);
  w.setState(
    (state) =>
      (state.threads.find((one: Thread) => one.id === id)!.environment = {
        id: "env_child",
        path,
        isWorktree: true,
        isGitRepo: true,
      }),
  );
  return path;
}

test("E1: dispatch from a plain thread records the caller as the owner at spawn and asks BB to wake it", () => {
  const { w, id } = dispatchedChild();
  const spawn = w.calls().find((call) => call[1] === "spawn")!;
  expect(spawn).toEqual(
    expect.arrayContaining([
      "--parent-thread",
      "thr_owner",
      "--parent-notifications",
      "auto",
      "--environment",
      "env_shared",
    ]),
  );
  expect(spawn).not.toContain("--lifecycle-owner-thread");
  expect(w.json(join(w.home, "state/dispatched.json"))[id]).toEqual({
    by: "thr_owner",
    key: null,
    at: expect.any(String),
  });
  expect(w.prompt(id)).toContain("Собери отчёт");
  expect(w.prompt(id)).toContain("без запуска подтредов");
  expect(w.prompt(id)).not.toContain("В 2–4 строках");

  const topic = dispatchedChild(["--topic"]);
  expect(topic.w.calls().find((call) => call[1] === "spawn")).toEqual(
    expect.arrayContaining(["--parent-notifications", "stuck"]),
  );
  expect(topic.w.prompt(topic.id)).toContain("только при блокере");
  expect(topic.w.prompt(topic.id)).not.toContain("bb thread tell");
});

test("dispatch checks quota, ignores stale parent history unless --quote-msg is passed, and respects the caller's limit", () => {
  const w = world([thread("thr_owner", "thr_parent"), thread("thr_parent", null)]);
  w.put(
    join(w.home, "roles/researcher.md"),
    "---\nmodel: codex/main/high\nfallback: claude-code/spare/high\n---\n",
  );
  w.setState((state) => {
    state.pool = {
      routing: { codex: true },
      accounts: [{ provider: "codex", status: "exhausted" }],
    };
    state.history.thr_owner = [
      { createdAt: 1, input: [{ type: "text", text: "Старое разрешение" }] },
    ];
    state.messages = {
      thr_owner: [{ messageSeq: 42, createdAt: 1000, text: "Точная цитата для задачи" }],
      thr_parent: [{ messageSeq: 7, createdAt: 2000, text: "Цитата из другого треда" }],
    };
  });
  const run = (extra: string[] = []) =>
    JSON.parse(
      w.mgr(["dispatch", "--as", "researcher", "--prompt", "Отчёт", ...extra], {
        thread: "thr_owner",
      }).out,
    );
  const child = run();
  expect(child.model).toBe("claude-code/spare/high");
  expect(w.prompt(child.threadId)).not.toContain("Старое разрешение");
  expect(w.prompt(child.threadId)).not.toContain("в родительском треде");
  expect(w.calls().some((c) => c[1] === "history")).toBe(false);
  expect(
    w
      .calls()
      .filter((c) => c[1] === "show")
      .map((c) => c[2]),
  ).toEqual(["thr_owner", "thr_parent"]);

  const quoted = run(["--quote-msg", "42", "--quote-msg", "@thread:thr_parent#msg=7"]);
  expect(quoted.quoted).toEqual(["thr_owner#msg=42", "thr_parent#msg=7"]);
  expect(w.prompt(quoted.threadId)).toContain("# Цитата");
  expect(w.prompt(quoted.threadId)).toContain("Точная цитата для задачи");
  expect(w.prompt(quoted.threadId)).toContain("Цитата из другого треда");

  w.setState((state) => (state.threads[0]!.canSpawnChild = false));
  expect(run().reason).toContain("hierarchy limit");
  expect(w.calls().filter((c) => c[1] === "spawn")).toHaveLength(2);
});

test("--model replaces the role's model for one task; without it the role's model stays, and no role means no model", () => {
  const w = world([thread("thr_owner", null)]);
  w.put(join(w.home, "roles/researcher.md"), "---\nmodel: codex/role-model/high\n---\nИщи.\n");
  const run = (flags: string[]) => {
    const done = w.mgr(["dispatch", "--prompt", "x", ...flags], { thread: "thr_owner" });
    expect(done.err).toBe("");
    return {
      model: JSON.parse(done.out).model,
      spawn: w
        .calls()
        .filter((call) => call[1] === "spawn")
        .at(-1)!,
    };
  };
  const picked = ["--provider", "claude-code", "--model", "picked", "--reasoning-level", "xhigh"];

  const role = run(["--as", "researcher"]);
  expect(role.model).toBe("codex/role-model/high");
  expect(role.spawn).toEqual(
    expect.arrayContaining(["--provider", "codex", "--model", "role-model"]),
  );

  const hidden = run(["--as", "researcher", "--model", "claude-code/picked/xhigh", "--routine"]);
  expect(hidden.model).toBe("claude-code/picked/xhigh");
  expect(hidden.spawn).toEqual(expect.arrayContaining([...picked, "--visibility", "hidden"]));
  expect(hidden.spawn).not.toContain("role-model");

  const topic = run(["--model", "claude-code/picked/xhigh", "--topic"]);
  expect(topic.spawn).toEqual(
    expect.arrayContaining([...picked, "--parent-notifications", "stuck"]),
  );

  const plain = run([]);
  expect(plain.model).toBeUndefined();
  expect(plain.spawn).not.toContain("--model");

  expect(w.mgr(["help", "dispatch"]).out).toContain("researcher codex/role-model/high");
});

test.each([
  [["--model", "picked"], "provider/model/effort"],
  [["--as", "developer", "--big", "--model", "claude-code/picked/high"], "--big"],
  [["--as", "verifier", "--of", "codex", "--model", "codex/picked/high"], "--of"],
  [["--fork", "--model", "claude-code/picked/high"], "a fork stays on the caller's provider codex"],
])("dispatch %j starts nothing", (flags, reason) => {
  const w = world([thread("thr_owner", null)]);
  const done = w.mgr(["dispatch", "--prompt", "x", ...flags], { thread: "thr_owner" });
  expect(done.code).toBe(1);
  expect(JSON.parse(done.out).reason).toContain(reason);
  expect(w.calls().some((call) => call[1] === "spawn" || call[1] === "fork")).toBe(false);
});

test("a fork gets its brief once it is idle and is told to send its verdict itself; a brief child is told to end its turn; both do the task themselves", () => {
  const w = world([thread("thr_owner", null)]);
  const done = w.mgr(
    ["dispatch", "--prompt", "Собери отчёт", "--fork", "--model", "codex/picked/high"],
    {
      thread: "thr_owner",
    },
  );
  expect(done.err).toBe("");
  const fork = JSON.parse(done.out);
  expect(fork).toMatchObject({ status: "spawned", mode: "fork", model: "codex/picked/high" });
  const steps = w.calls().filter((call) => ["fork", "update", "wait", "tell"].includes(call[1]));
  expect(steps.map((call) => call[1])).toEqual(["fork", "update", "wait", "tell"]);
  expect(steps[3]).toEqual(expect.arrayContaining([fork.threadId, "--model", "picked"]));
  expect(w.prompt(fork.threadId)).toContain("bb thread tell thr_owner --mode queue");
  expect(w.prompt(fork.threadId)).not.toContain("BB передаст родителю");
  expect(w.calls().some((call) => call[1] === "history")).toBe(false);
  expect(w.prompt(fork.threadId)).toContain("задачу делаешь сам в этом треде");
  expect(w.json(join(w.home, "state/dispatched.json"))[fork.threadId].by).toBe("thr_owner");

  const brief = dispatchedChild();
  expect(brief.w.prompt(brief.id)).toContain("BB передаст родителю последний ответ");
  expect(brief.w.prompt(brief.id)).toContain("чем подтверждён");
  expect(brief.w.prompt(brief.id)).not.toContain("bb thread tell");
  expect(brief.w.prompt(brief.id)).toContain("задачу делаешь сам в этом треде");

  const topic = dispatchedChild(["--fork", "--topic"]);
  expect(topic.w.prompt(topic.id)).toContain(
    "Только при блокере отправь итог через `bb thread tell",
  );
});

test("a fork that never becomes idle gets no brief, and the error names it", () => {
  const w = world([thread("thr_owner", null)]);
  w.setState((state) => (state.neverIdle = true));
  const done = w.mgr(["dispatch", "--prompt", "x", "--fork"], { thread: "thr_owner" });
  expect(done.code).toBe(1);
  expect(JSON.parse(done.out)).toMatchObject({
    status: "error",
    threadId: expect.stringMatching(/^thr_forked/),
  });
  expect(w.calls().some((call) => call[1] === "tell")).toBe(false);
});

test("ctx tells a node to archive a child it started without dispatch, and does not call it someone else's", () => {
  const w = world();
  tree(w);
  const node = w.mgr(["thread", "root"]).out;
  w.setState((state) => state.threads.push(thread("thr_direct", node)));
  const ctx = w.mgr(["ctx", "root"]).out;
  expect(ctx).toContain("bb thread archive thr_direct");
  expect(ctx).not.toContain("не закрывать");
});

test("E1: a node's own thread can dispatch without --as, includes «Можно без вопроса», and still rejects unknown --as", () => {
  const w = world();
  tree(w);
  const node = w.mgr(["thread", "root"]).out;
  expect(w.mgr(["card", "set", "root", "Можно без вопроса", "Правки в тестах"]).code).toBe(0);

  const ok = w.mgr(["dispatch", "--prompt", "Разовая задача без роли"], { thread: node });
  expect(ok.code).toBe(0);
  const spawned = JSON.parse(ok.out);
  expect(spawned.role).toBeUndefined();
  expect(w.prompt(spawned.threadId)).toContain("[исполнитель · без роли ·");
  expect(w.prompt(spawned.threadId)).toContain("## Можно без вопроса");
  expect(w.prompt(spawned.threadId)).toContain("Правки в тестах");
  expect(w.mgr(["ctx", "root", "--worker"]).out).toContain("Правки в тестах");

  const bad = w.mgr(["dispatch", "--as", "nonexistent", "--prompt", "x"], { thread: node });
  expect(bad.code).toBe(1);
  expect(JSON.parse(bad.out).reason).toContain("--as is one of");
});

test("worktree follows role frontmatter and --worktree/--no-worktree, 2-part models omit effort/tier, and system roles stay hidden", () => {
  const w = world([
    thread("thr_git", null, {
      environment: { id: "env_git", path: "/tmp/repo", isWorktree: false, isGitRepo: true },
    }),
    thread("thr_nogit", null, {
      environment: { id: "env_plain", path: "/tmp/plain", isWorktree: false, isGitRepo: false },
    }),
  ]);
  w.put(
    join(w.home, "roles/keeper.md"),
    "---\nkind: system\nmodel: codex/gpt-6.2-astra/high\n---\nСлужебная роль.\n",
  );
  w.put(
    join(w.home, "roles/designer.md"),
    "---\nmodel: antigravity-plus/gemini-4-carbon\nworktree: false\n---\nДизайн.\n",
  );
  w.put(
    join(w.home, "roles/migrator.md"),
    "---\nmodel: claude-code/claude-opus-5-5/high\nworktree: true\ncan_delegate: true\n---\nМиграция.\n",
  );

  const help = w.mgr(["help", "dispatch"]).out;
  expect(help).not.toContain("keeper");
  expect(help).toContain("designer antigravity-plus/gemini-4-carbon");
  expect(w.mgr(["dispatch", "--as", "keeper", "--prompt", "x"], { thread: "thr_git" }).code).toBe(
    1,
  );

  const des = JSON.parse(
    w.mgr(["dispatch", "--as", "designer", "--prompt", "Экран"], { thread: "thr_git" }).out,
  );
  expect(des.worktree).toBe(false);
  expect(des.model).toBe("antigravity-plus/gemini-4-carbon");
  const desSpawn = w
    .calls()
    .filter((c) => c[1] === "spawn")
    .at(-1)!;
  expect(desSpawn).not.toContain("--reasoning-level");
  expect(desSpawn).not.toContain("--service-tier");
  expect(desSpawn).not.toContain("--new-environment");

  const desWt = JSON.parse(
    w.mgr(["dispatch", "--as", "designer", "--worktree", "--prompt", "Экран"], {
      thread: "thr_git",
    }).out,
  );
  expect(desWt.worktree).toBe(true);
  expect(
    w
      .calls()
      .filter((c) => c[1] === "spawn")
      .at(-1)!,
  ).toContain("worktree");

  const migNoWt = JSON.parse(
    w.mgr(["dispatch", "--as", "migrator", "--no-worktree", "--prompt", "Миграция"], {
      thread: "thr_git",
    }).out,
  );
  expect(migNoWt.worktree).toBe(false);
  expect(w.prompt(migNoWt.threadId)).toContain("mgr dispatch");
  expect(w.json(join(w.home, "state/dispatched.json"))[migNoWt.threadId].canDelegate).toBe(true);

  const migWarn = JSON.parse(
    w.mgr(["dispatch", "--as", "migrator", "--prompt", "Миграция"], { thread: "thr_nogit" }).out,
  );
  expect(migWarn.worktree).toBe(false);
  expect(migWarn.warnings[0]).toContain("not a git repository");

  const failWt = w.mgr(["dispatch", "--worktree", "--prompt", "x"], { thread: "thr_nogit" });
  expect(failWt.code).toBe(1);
  expect(JSON.parse(failWt.out).reason).toContain("--worktree requires a git repository");
});

test("ctx prunes archived dispatched children and dispatch appends dispatch-log.jsonl", () => {
  const w = world();
  tree(w);
  const node = w.mgr(["thread", "root"]).out;
  const first = JSON.parse(w.mgr(["dispatch", "--prompt", "Раз"], { thread: node }).out).threadId;
  const second = JSON.parse(w.mgr(["dispatch", "--prompt", "Два"], { thread: node }).out).threadId;
  w.setState((state) => {
    state.threads.find((t: Thread) => t.id === first)!.archivedAt = Date.now();
  });
  const ctx = w.mgr(["ctx", "root"]).out;
  expect(ctx).toContain(second);
  expect(ctx).not.toContain(first);
  const ledger = w.json(join(w.home, "state/dispatched.json"));
  expect(ledger[first]).toBeUndefined();
  expect(ledger[second]).toBeDefined();

  const log = w
    .read(join(w.home, "state/dispatch-log.jsonl"))
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(log).toHaveLength(2);
  expect(log[0]).toMatchObject({ threadId: first, by: node, key: "root", role: null });
});

test("E2: a dry run leaves the child open and the owner's close rechecks it before archiving", () => {
  const { w, id } = dispatchedChild([], [thread("thr_sibling", "thr_owner")]);
  const close = (...args: string[]) => w.mgr(["close", id, ...args], { thread: "thr_owner" });
  const ledger = join(w.home, "state/dispatched.json");
  const before = w.json(ledger);
  w.setState(
    (state) =>
      (state.history[id] = [
        { id: "h1", createdAt: 1, input: [{ type: "text", text: "[bb automation due] проверь" }] },
      ]),
  );
  expect(close("--dry-run")).toEqual({
    code: 0,
    out: `${id} may be closed\nDry run only. The thread is still open. After accepting all the work, run\nmgr close ${id}`,
    err: "",
  });
  expect(archived(w, id)).toBe(false);
  expect(w.json(ledger)).toEqual(before);

  w.setState((state) => {
    state.interactions[id] = [{ status: "pending", payload: { title: "Какой формат?" } }];
  });
  const blocked = close();
  expect(blocked).toEqual({ code: 1, out: "", err: expect.stringContaining("Какой формат?") });
  expect(blocked.err).not.toContain("mgr close");
  expect(close("--dry-run")).toEqual(blocked);
  expect(archived(w, id)).toBe(false);
  expect(w.json(ledger)).toEqual(before);

  w.setState((state) => (state.interactions[id] = []));
  expect(close()).toEqual({ code: 0, out: `${id} archived`, err: "" });
  expect(archived(w, id)).toBe(true);
  expect(archived(w, "thr_sibling")).toBe(false);
  expect(w.calls().filter((call) => call[1] === "archive")).toEqual([
    ["thread", "archive", id, "--json"],
  ]);
  expect(w.json(ledger)).toEqual({});
});

test("E3: a child that finished while its owner was busy is closed later; one archived meanwhile only leaves the ledger", () => {
  const { w, id } = dispatchedChild();
  const second = w.mgr(["dispatch", "--prompt", "Второй"], { thread: "thr_owner" });
  const late = JSON.parse(second.out).threadId;
  w.setState((state) => {
    Object.assign(
      state.threads.find((one: Thread) => one.id === late)!,
      { status: "idle" },
    );
    state.threads.find((one: Thread) => one.id === id)!.archivedAt = 1;
  });
  expect(w.mgr(["close", id], { thread: "thr_owner" }).out).toBe(`${id} is archived already`);
  expect(w.mgr(["close", late], { thread: "thr_owner" }).out).toBe(`${late} archived`);
  expect(w.json(join(w.home, "state/dispatched.json"))).toEqual({});
});

const refusals: [string, (w: World, id: string) => string | void, string, string?][] = [
  [
    "E4: a thread nobody dispatched (a person's conversation)",
    (w) => {
      w.setState((state) => state.threads.push(thread("thr_talk", "thr_owner")));
      return "thr_talk";
    },
    "нет записи mgr dispatch, mgr close его не закрывает",
  ],
  [
    "a caller that did not start it",
    (w) => w.setState((state) => state.threads.push(thread("thr_other", null))),
    "закрывает тот, кто запустил",
    "thr_other",
  ],
  [
    "E6: a child still working",
    (w, id) =>
      w.setState(
        (state) => (state.threads.find((one: Thread) => one.id === id)!.status = "active"),
      ),
    "идёт работа (active)",
  ],
  [
    "E6: a child with queued messages",
    (w, id) =>
      w.setState(
        (state) => (state.threads.find((one: Thread) => one.id === id)!.queuedMessageCount = 2),
      ),
    "в его очереди",
  ],
  [
    "E7: a pending question",
    (w, id) =>
      w.setState(
        (state) =>
          (state.interactions[id] = [
            { id: "int_1", status: "pending", payload: { title: "Какой формат?" } },
          ]),
      ),
    "Какой формат?",
  ],
  [
    "E7: a person wrote in it",
    (w, id) =>
      w.setState(
        (state) =>
          (state.history[id] = [
            { id: "h1", createdAt: 1, input: [{ type: "text", text: "А можно иначе?" }] },
          ]),
      ),
    "написал человек",
  ],
  [
    "E7: the history only has the text of a form reply",
    (w, id) =>
      w.setState((state) => {
        state.history[id] = [
          { id: "h1", createdAt: 1, input: [{ type: "text", text: "> Куда?\n\nК маяку" }] },
        ];
      }),
    "написал человек",
  ],
  [
    "E8: an unfinished thread below it",
    (w, id) =>
      w.setState((state) => state.threads.push(thread("thr_grand", id, { status: "active" }))),
    "не закончен тред thr_grand",
  ],
  [
    "E8: an open executor below it",
    (w, id) => {
      w.setState((state) => (state.threads.find((one: Thread) => one.id === id)!.status = "idle"));
      const grand = JSON.parse(
        w.mgr(["dispatch", "--prompt", "Подзадача"], { thread: id }).out,
      ).threadId;
      w.setState(
        (state) => (state.threads.find((one: Thread) => one.id === grand)!.status = "idle"),
      );
    },
    "открыт исполнитель",
  ],
  [
    "E9: uncommitted work in its own worktree",
    (w, id) => writeFileSync(join(worktree(w, id), "draft.txt"), "x\n"),
    "незакоммиченные изменения",
  ],
  [
    "E9: commits only its own worktree holds",
    (w, id) => {
      const path = worktree(w, id);
      writeFileSync(join(path, "b.txt"), "b\n");
      git(path, "add", ".");
      git(path, "commit", "-qm", "work");
    },
    "коммиты (1)",
  ],
];

test.each(refusals)("refuses to close %s", (_name, arrange, reason, caller = "thr_owner") => {
  const { w, id } = dispatchedChild();
  const target = arrange(w, id) ?? id;
  const done = w.mgr(["close", target], { thread: caller });
  expect(done.code).toBe(1);
  expect(done.err).toContain(reason);
  expect(w.calls().some((call) => call[1] === "archive")).toBe(false);
});

test.each([
  ["close", 'В отчёт вошли фраза «Где маяк?» и ответ "Какой путь выбрать? Оба открыты."'],
  ["close", "Пример «Проверил игру „Где маяк?“ и карту» оставил в инструкции."],
  ["close", "Проверил первую версию Is it dawn? и карту.\nДля Is it dawn? подготовил отчёт."],
  ["close", "Для Рассвет? обновил карточку. Сверил Рассвет? и карту."],
  ["close", "Сверил [GET /paths?view=all](https://example.org/paths(v2)?view=all) и карту."],
  ["close", "> Где маяк?\n\nОтвет записан. Проверил `a ? b : c` и http://localhost/map?rev=2."],
  ["keep", "Какой вариант выбрать? Оба уже проверены."],
  ["keep", "Какой API выбрать? оба подходят."],
  ["keep", "Вопрос к тебе: «Какой путь выбрать?»"],
  ["keep", "Оставить название «Где маяк?»? Оба названия проверены."],
  ["keep", "Открыть [Где маяк?](https://example.org/map?rev=2)?"],
  ["keep", "Открыть [Северный порт](https://example.org/map)? да / нет"],
  ["keep", "Выбираем «маяк» или «башню»?\n\n[Отчёт](https://example.org/)"],
  ["keep", "Открыть https://example.org/map?rev=2?"],
  ["keep", "> В какой порт?\nПодтвердить маршрут?"],
  ["keep", "Нужно от тебя решение по карте."],
])("E7: %s the child after this report: %s", (action, output) => {
  const { w, id } = dispatchedChild();
  w.setState((state) => (state.threads.find((one: Thread) => one.id === id)!.output = output));
  const done = w.mgr(["close", id], { thread: "thr_owner" });
  expect(done.code).toBe(action === "close" ? 0 : 1);
  expect(archived(w, id)).toBe(action === "close");
  if (action === "keep") expect(done.err).toContain("последний ответ спрашивает");
  else expect(done.out).toBe(`${id} archived`);
});

test("E5: a topic stays open for the owner of the conversation", () => {
  const { w, id } = dispatchedChild(["--topic"]);
  const done = w.mgr(["close", id], { thread: "thr_owner" });
  expect(done.err).toContain("--topic");
  expect(archived(w, id)).toBe(false);
});

test("E9: a worktree whose work reached another branch closes", () => {
  const { w, id } = dispatchedChild();
  const path = worktree(w, id);
  writeFileSync(join(path, "b.txt"), "b\n");
  git(path, "add", ".");
  git(path, "commit", "-qm", "work");
  git(join(w.root, "repo"), "merge", "-q", "task");
  expect(w.mgr(["close", id], { thread: "thr_owner" }).out).toBe(`${id} archived`);
});
