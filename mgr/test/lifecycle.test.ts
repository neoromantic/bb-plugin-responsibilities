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
      state.threads.find((one: Thread) => one.id === id),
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
      (state.threads.find((one: Thread) => one.id === id).environment = {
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
  expect(w.prompt(id)).toContain("close");

  const topic = dispatchedChild(["--topic"]);
  expect(topic.w.calls().find((call) => call[1] === "spawn")).toEqual(
    expect.arrayContaining(["--parent-notifications", "stuck"]),
  );
  expect(topic.w.prompt(topic.id)).toContain("только при блокере");
  expect(topic.w.prompt(topic.id)).not.toContain("bb thread tell");
});

test("dispatch checks quota and history, shows each ancestor once and respects the caller's limit", () => {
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
    state.history.thr_owner = [{ createdAt: 1, input: [{ type: "text", text: "За декабрь" }] }];
  });
  const run = () =>
    JSON.parse(
      w.mgr(["dispatch", "--as", "researcher", "--prompt", "Отчёт"], { thread: "thr_owner" }).out,
    );
  const child = run();
  expect(child.model).toBe("claude-code/spare/high");
  expect(w.prompt(child.threadId)).toContain("За декабрь");
  expect(
    w
      .calls()
      .filter((c) => c[1] === "show")
      .map((c) => c[2]),
  ).toEqual(["thr_owner", "thr_parent"]);
  w.setState((state) => (state.threads[0].canSpawnChild = false));
  expect(run().reason).toContain("hierarchy limit");
  expect(w.calls().filter((c) => c[1] === "spawn")).toHaveLength(1);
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
  expect(brief.w.prompt(brief.id)).toContain("факт проверки либо блокер");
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

test("E1: a node's own thread must name the role", () => {
  const w = world();
  tree(w);
  const node = w.mgr(["thread", "root"]).out;
  const done = w.mgr(["dispatch", "--prompt", "x"], { thread: node });
  expect(done.code).toBe(1);
  expect(JSON.parse(done.out).reason).toContain("--as is one of");
});

test("E2: the owner closes a finished child after accepting it, and only that child; automation prompts are not a person", () => {
  const { w, id } = dispatchedChild([], [thread("thr_sibling", "thr_owner")]);
  w.setState(
    (state) =>
      (state.history[id] = [
        { id: "h1", createdAt: 1, input: [{ type: "text", text: "[bb automation due] проверь" }] },
      ]),
  );
  expect(w.mgr(["close", id, "--dry-run"], { thread: "thr_owner" }).out).toBe(
    `${id} may be closed`,
  );
  expect(archived(w, id)).toBe(false);
  const done = w.mgr(["close", id], { thread: "thr_owner" });
  expect(done.out).toBe(`${id} archived`);
  expect(archived(w, id)).toBe(true);
  expect(archived(w, "thr_sibling")).toBe(false);
  expect(w.calls().filter((call) => call[1] === "archive")).toEqual([
    ["thread", "archive", id, "--json"],
  ]);
  expect(w.json(join(w.home, "state/dispatched.json"))).toEqual({});
});

test("E3: a child that finished while its owner was busy is closed later; one archived meanwhile only leaves the ledger", () => {
  const { w, id } = dispatchedChild();
  const second = w.mgr(["dispatch", "--prompt", "Второй"], { thread: "thr_owner" });
  const late = JSON.parse(second.out).threadId;
  w.setState((state) => {
    Object.assign(
      state.threads.find((one: Thread) => one.id === late),
      { status: "idle" },
    );
    state.threads.find((one: Thread) => one.id === id).archivedAt = 1;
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
      w.setState((state) => (state.threads.find((one: Thread) => one.id === id).status = "active")),
    "идёт работа (active)",
  ],
  [
    "E6: a child with queued messages",
    (w, id) =>
      w.setState(
        (state) => (state.threads.find((one: Thread) => one.id === id).queuedMessageCount = 2),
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
    "E7: its last answer asks",
    (w, id) =>
      w.setState(
        (state) =>
          (state.threads.find((one: Thread) => one.id === id).output = "Какой вариант берём?"),
      ),
    "последний ответ спрашивает",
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
      w.setState((state) => (state.threads.find((one: Thread) => one.id === id).status = "idle"));
      const grand = JSON.parse(
        w.mgr(["dispatch", "--prompt", "Подзадача"], { thread: id }).out,
      ).threadId;
      w.setState(
        (state) => (state.threads.find((one: Thread) => one.id === grand).status = "idle"),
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
