import { expect, test } from "bun:test";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  lstatSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { world } from "./world.test-utils";

const VAULT_NOTE = join(import.meta.dir, "../bin/vault-note");
const LINES = "первая\nвторая\nтретья\nчетвёртая\nпятая\n";
const NOISE = "M  Индекс.md\n M Соседняя.md\nMM Частично.md\n?? Черновик.md";
const TITLE = "Дом О'Нила";
const SPROUT = `Ответственности/${TITLE}.md`;
const PARENT = "Ответственности/Ответственности.md";

function tool(w: ReturnType<typeof world>, name: string, script: string) {
  w.put(join(w.root, "bin", name), `#!/bin/sh\n${script}\n`);
  chmodSync(join(w.root, "bin", name), 0o755);
}

function tools(w: ReturnType<typeof world>) {
  if (!Bun.which("lockf")) tool(w, "lockf", 'shift 4\nexec "$@"');
  return `${join(w.root, "bin")}:${process.env.PATH}`;
}

const env = (w: ReturnType<typeof world>) => ({
  PATH: tools(w),
  HOME: w.root,
  MGR_HOME: w.home,
  VAULT_DIR: w.notes,
  GIT_CONFIG_NOSYSTEM: "1",
});

function note(w: ReturnType<typeof world>, ...args: string[]) {
  const done = Bun.spawnSync([VAULT_NOTE, ...args], { env: env(w) });
  return {
    code: done.exitCode,
    out: done.stdout.toString().trim(),
    err: done.stderr.toString().trim(),
  };
}

function seen(folder: string) {
  const all: Record<string, string> = {};
  const look = (path: string) => {
    const at = lstatSync(path, { bigint: true });
    all[relative(folder, path)] = [
      at.ino,
      at.mode,
      at.size,
      at.mtimeNs,
      at.ctimeNs,
      at.birthtimeNs,
    ].join(" ");
    if (at.isDirectory())
      for (const name of readdirSync(path)) if (name !== ".git") look(join(path, name));
  };
  look(folder);
  return all;
}

function generate(folder: string) {
  writeFileSync(join(folder, "data/changed.json"), '{"v":2}\n');
  rmSync(join(folder, "data/removed.json"));
  writeFileSync(join(folder, "data/created.json"), '{"v":1}\n');
}

function replicas() {
  const w = world();
  w.put(join(w.root, ".gitconfig"), "[user]\n\tname = Fixture\n\temail = fixture@example.com\n");
  const origin = join(w.root, "origin.git"),
    there = join(w.root, "there");
  const git = (cwd: string, ...args: string[]) => {
    const done = Bun.spawnSync(["git", "-c", "core.quotePath=false", ...args], {
      cwd,
      env: { PATH: process.env.PATH!, HOME: w.root, GIT_CONFIG_NOSYSTEM: "1" },
    });
    if (done.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${done.stderr}`);
    return done.stdout.toString().trim();
  };
  git(w.root, "init", "-q", "--bare", "-b", "main", origin);
  git(w.notes, "init", "-q", "-b", "main");
  git(w.notes, "remote", "add", "origin", origin);
  for (const name of ["Заметка.md", "Соседняя.md", "Индекс.md", "Частично.md"])
    w.put(join(w.notes, name), LINES);
  for (const name of ["changed", "removed"]) w.put(join(w.notes, `data/${name}.json`), '{"v":1}\n');
  git(w.notes, "add", ".");
  git(w.notes, "commit", "-q", "-m", "base");
  git(w.notes, "push", "-q", "-u", "origin", "main");
  git(w.root, "clone", "-q", origin, there);
  return {
    w,
    there,
    here: (...args: string[]) => git(w.notes, ...args),
    origin: (...args: string[]) => git(origin, ...args),
    edit: (name: string, text: string) => w.put(join(w.notes, name), text),
    elsewhere(change: (folder: string) => void, push = true) {
      git(there, "pull", "-q", "origin", "main");
      change(there);
      git(there, "add", "-A");
      git(there, "commit", "-q", "-m", "elsewhere");
      if (push) git(there, "push", "-q", "origin", "main");
    },
    hand(name: string, text: string) {
      w.put(join(w.notes, name), text);
      git(w.notes, "commit", "-q", "-m", "by hand", name);
      return git(w.notes, "rev-parse", "--short", "HEAD");
    },
    send(commit: string, between = "", sent = true) {
      const help = note(w, "commit", "--help").out;
      const [first, second] = help
        .slice(help.indexOf("Whether a commit"), help.indexOf("A note that origin changed"))
        .match(/(?:^ {2}.*\n)+/gm)!;
      const state = () => [
        seen(w.notes),
        git(w.notes, "ls-files", "-s"),
        git(w.notes, "rev-parse", "HEAD"),
      ];
      const before = state();
      const done = Bun.spawnSync(
        [
          "bash",
          "-c",
          [first, between, second]
            .join("\n")
            .replaceAll("BRANCH", "main")
            .replaceAll("COMMIT", commit),
        ],
        {
          cwd: w.notes,
          env: { PATH: process.env.PATH!, HOME: w.root, TMPDIR: w.root, GIT_CONFIG_NOSYSTEM: "1" },
        },
      );
      expect(state()).toEqual(before);
      expect(done.exitCode === 0).toBe(sent);
      expect(
        Bun.spawnSync(["git", "merge-base", "--is-ancestor", commit, "main"], { cwd: origin })
          .exitCode === 0,
      ).toBe(sent);
    },
    apart: () => git(w.notes, "rev-list", "--left-right", "--count", "HEAD...origin/main"),
    noise() {
      w.put(join(w.notes, "Соседняя.md"), `${LINES}чужая правка\n`);
      w.put(join(w.notes, "Черновик.md"), "черновик\n");
      w.put(join(w.notes, "Индекс.md"), `${LINES}в индексе\n`);
      w.put(join(w.notes, "Частично.md"), `${LINES}в индексе\n`);
      git(w.notes, "add", "Индекс.md", "Частично.md");
      w.put(join(w.notes, "Частично.md"), `${LINES}в индексе\nи после него\n`);
      return git(w.notes, "diff", "--cached");
    },
    commit(...names: string[]) {
      const before = seen(w.notes);
      const done = note(w, "commit", "--key", "fixture", ...names);
      expect(seen(w.notes)).toEqual(before);
      return done;
    },
  };
}

test("vault-note keeps machine noise out of notes and guarded folders behind --zone-ok", () => {
  const w = world();
  expect(note(w, "append", "Проекты/План.md", "--section", "Идеи", "Новая идея").code).toBe(0);
  expect(w.read(join(w.notes, "Проекты/План.md"))).toBe("## Идеи\n\nНовая идея\n");
  const noisy = note(w, "append", "Проекты/План.md", "сделано в a1b2c3d4e5");
  expect(noisy.code).toBe(1);
  expect(noisy.err).toContain("хеш коммита");
  expect(note(w, "append", "Проекты/План.md", "тред thr_fixture").err).toContain("id треда");

  w.put(join(w.home, "guarded-folders.txt"), "# private\nЛичное\n");
  const guarded = note(w, "append", "Личное/Дневник.md", "запись");
  expect(guarded.code).toBe(1);
  expect(guarded.err).toContain("guarded folder Личное/");
  expect(note(w, "append", "Личное/Дневник.md", "--zone-ok", "запись").code).toBe(0);
});

test("vault-note --help after a command prints help and writes or commits nothing", () => {
  const w = world();
  w.put(join(w.root, ".gitconfig"), "[user]\n\tname = Fixture\n\temail = fixture@example.com\n");
  const git = (...args: string[]) =>
    Bun.spawnSync(["git", ...args], {
      cwd: w.notes,
      env: { PATH: process.env.PATH!, HOME: w.root },
    })
      .stdout.toString()
      .trim();
  git("init", "-q");
  w.put(join(w.notes, "План.md"), "старт\n");
  git("add", ".");
  git("commit", "-q", "-m", "init");
  const head = git("rev-parse", "HEAD");

  for (const args of [
    ["commit", "--help"],
    ["commit", "-m", "сообщение", "-h", "План.md"],
    ["append", "План.md", "--help"],
  ]) {
    const help = note(w, ...args);
    expect(help.code).toBe(0);
    expect(help.out).toContain("vault-note commit [-m MSG]");
  }
  expect(git("rev-parse", "HEAD")).toBe(head);
  expect(git("status", "--porcelain")).toBe("");
  expect(w.read(join(w.notes, "План.md"))).toBe("старт\n");

  expect(note(w, "append", "План.md", "--section", "--help", "строка").code).toBe(0);
  expect(
    note(w, "commit", "-m", "--help", "--key", "fixture", "--no-push", "--", "План.md").out,
  ).not.toContain("vault-note commit [-m MSG]");
});

test("vault-note commit pushes the note merged with origin and writes no file of a folder that lags behind it", () => {
  const r = replicas();
  r.elsewhere(generate);
  const staged = r.noise();
  r.edit("Заметка.md", `${LINES}своя правка\n`);

  const before = seen(r.w.notes);
  writeFileSync(join(r.w.notes, "Соседняя.md.tmp"), `${LINES}чужая правка\n`);
  renameSync(join(r.w.notes, "Соседняя.md.tmp"), join(r.w.notes, "Соседняя.md"));
  expect(seen(r.w.notes)).not.toEqual(before);

  const done = r.commit("Заметка.md");
  expect(done.code).toBe(0);
  expect(done.out).toContain("pushed to origin/main");
  expect(done.out).toContain(
    "behind origin/main: 3 of its files differ in the folder, first data/changed.json",
  );
  expect(r.origin("ls-tree", "-r", "--name-only", "main")).toBe(
    "data/changed.json\ndata/created.json\nЗаметка.md\nИндекс.md\nСоседняя.md\nЧастично.md",
  );
  expect(r.origin("show", "main:data/changed.json")).toBe('{"v":2}');
  expect(r.origin("show", "main:Заметка.md")).toBe(`${LINES}своя правка`);
  for (const name of ["Соседняя.md", "Индекс.md", "Частично.md"])
    expect(r.origin("show", `main:${name}`)).toBe(LINES.trim());
  expect(r.here("show", "--name-only", "--format=", "HEAD")).toBe("Заметка.md");
  expect(r.here("diff", "--cached")).toBe(staged);
  expect(r.here("status", "--porcelain")).toBe(NOISE);
});

test("vault-note commit moves the local branch to origin only when the folder already holds origin's files", () => {
  const synced = replicas();
  synced.elsewhere(generate);
  generate(synced.w.notes);
  const staged = synced.noise();
  synced.edit("Заметка.md", `${LINES}своя правка\n`);
  const done = synced.commit("Заметка.md");
  expect(done.code).toBe(0);
  expect(done.out).toContain("pushed to origin/main\nlocal branch now at origin/main");
  expect(synced.here("rev-parse", "HEAD")).toBe(synced.origin("rev-parse", "main"));
  expect(synced.here("diff", "--cached")).toBe(staged);
  expect(synced.here("status", "--porcelain")).toBe(NOISE);

  const newer = replicas();
  newer.elsewhere(generate);
  generate(newer.w.notes);
  newer.edit("data/changed.json", '{"v":3}\n');
  newer.edit("Заметка.md", `${LINES}своя правка\n`);
  expect(newer.commit("Заметка.md").out).toContain(
    "behind origin/main: 1 of its files differ in the folder, first data/changed.json",
  );
  expect(newer.origin("show", "main:data/changed.json")).toBe('{"v":2}');

  newer.here("add", "data/changed.json");
  newer.edit("data/changed.json", '{"v":2}\n');
  newer.edit("Заметка.md", `${LINES}своя правка\nещё одна\n`);
  const blocked = newer.commit("Заметка.md");
  expect(blocked.code).toBe(0);
  expect(blocked.out).toContain("pushed to origin/main");
  expect(blocked.out).toContain("behind origin/main: its files have staged changes here");
  expect(newer.here("show", ":data/changed.json")).toBe('{"v":3}');
  expect(newer.here("show", "--name-only", "--format=", "HEAD")).toBe("Заметка.md");
});

test("vault-note commit refused by a conflict with origin commits nothing, and no later run pushes the refused change", () => {
  const r = replicas();
  r.elsewhere((folder) => {
    generate(folder);
    writeFileSync(join(folder, "Заметка.md"), LINES.replace("вторая", "вторая там"));
  });
  const tip = r.origin("rev-parse", "main");
  const head = r.here("rev-parse", "HEAD");
  r.noise();
  r.edit("Заметка.md", LINES.replace("вторая", "вторая здесь"));

  for (const _ of [1, 2]) {
    const done = r.commit("Заметка.md");
    expect(done).toMatchObject({ code: 2, out: "" });
    expect(done.err).toContain(
      "vault-note: merge with origin/main failed: both sides changed Заметка.md; nothing committed",
    );
  }
  expect(r.origin("rev-parse", "main")).toBe(tip);
  expect(r.here("rev-parse", "HEAD")).toBe(head);
  expect(existsSync(join(r.w.notes, ".git/MERGE_HEAD"))).toBe(false);
  expect(r.here("status", "--porcelain")).toBe(`M Заметка.md\n${NOISE}`);

  r.edit("Другая.md", "новая\n");
  expect(r.commit("Другая.md").out).toContain("pushed to origin/main");
  expect(r.origin("show", "--name-only", "--format=", "main^1")).toBe("Другая.md");
  expect(r.origin("show", "main:Заметка.md")).toBe(LINES.replace("вторая", "вторая там").trim());
  expect(r.here("status", "--porcelain")).toBe(`M Заметка.md\n${NOISE}`);

  r.edit("Заметка.md", `${LINES.replace("вторая", "вторая там")}своя правка\n`);
  expect(r.commit("Заметка.md").code).toBe(0);
  expect(r.origin("show", "main:Заметка.md")).toBe(
    `${LINES.replace("вторая", "вторая там")}своя правка`,
  );
  expect(r.here("status", "--porcelain")).toBe(NOISE);
});

test("vault-note commit refused while origin is out of reach commits nothing, and the same command later pushes the edit and the deletion", () => {
  const r = replicas();
  const head = r.here("rev-parse", "HEAD");
  r.edit("Заметка.md", `${LINES}своя правка\n`);
  rmSync(join(r.w.notes, "Индекс.md"));
  r.here("remote", "set-url", "origin", join(r.w.root, "missing.git"));
  const offline = r.commit("Заметка.md", "Индекс.md");
  expect(offline).toMatchObject({ code: 2, out: "" });
  expect(offline.err).toContain("vault-note: fetch of origin/main failed; nothing committed");
  expect(r.here("rev-parse", "HEAD")).toBe(head);
  expect(r.here("status", "--porcelain")).toBe("M Заметка.md\n D Индекс.md");

  r.here("remote", "set-url", "origin", join(r.w.root, "origin.git"));
  const online = r.commit("Заметка.md", "Индекс.md");
  expect(online.code).toBe(0);
  expect(online.out).toContain("pushed to origin/main");
  expect(r.origin("show", "main:Заметка.md")).toBe(`${LINES}своя правка`);
  expect(r.origin("ls-tree", "--name-only", "main")).not.toContain("Индекс.md");
  expect(r.commit("Заметка.md", "Индекс.md")).toMatchObject({ code: 0, out: "nothing to commit" });
  expect(r.commit("Нет такой.md").err).toContain("did not match any files");

  r.here("rm", "-q", "Соседняя.md");
  expect(r.commit("Соседняя.md").out).toContain("pushed to origin/main");
  expect(r.origin("ls-tree", "--name-only", "main")).not.toContain("Соседняя.md");
  expect(r.here("status", "--porcelain")).toBe("");
});

test("vault-note commit refuses a note whose staged version is neither the file nor the last commit, before it stages anything", () => {
  const r = replicas();
  const tip = r.origin("rev-parse", "main");
  r.edit("Заметка.md", `${LINES}только в индексе\n`);
  r.here("add", "Заметка.md");
  r.edit("Заметка.md", `${LINES}на диске\n`);
  r.edit("Соседняя.md", `${LINES}своя правка\n`);
  const index = r.here("ls-files", "-s");

  const done = r.commit("Соседняя.md", "Заметка.md");
  expect(done).toEqual({
    code: 2,
    out: "",
    err: "vault-note: Заметка.md has a staged version that differs from the file, and a commit would drop it; nothing committed",
  });
  expect(r.here("ls-files", "-s")).toBe(index);
  expect(r.here("show", ":Заметка.md")).toBe(`${LINES}только в индексе`);
  expect(r.here("status", "--porcelain")).toBe("MM Заметка.md\n M Соседняя.md");
  expect(r.here("rev-parse", "HEAD")).toBe(tip);
  expect(r.origin("rev-parse", "main")).toBe(tip);

  r.here("add", "Заметка.md");
  expect(r.commit("Соседняя.md", "Заметка.md").out).toContain("pushed to origin/main");
  expect(r.origin("show", "main:Заметка.md")).toBe(`${LINES}на диске`);
  expect(r.here("status", "--porcelain")).toBe("");
});

test("vault-note commit refuses a note staged for deletion whose file is here, before it stages anything", () => {
  const r = replicas();
  const tip = r.origin("rev-parse", "main");
  r.here("rm", "-q", "--cached", "Заметка.md");
  r.edit("Соседняя.md", `${LINES}своя правка\n`);
  const index = r.here("ls-files", "-s");

  const done = r.commit("Соседняя.md", "Заметка.md");
  expect(done).toEqual({
    code: 2,
    out: "",
    err: "vault-note: Заметка.md is staged for deletion, but its file is here, and a commit would drop the staged deletion; nothing committed",
  });
  expect(r.here("ls-files", "-s")).toBe(index);
  expect(r.here("status", "--porcelain")).toBe("D  Заметка.md\n M Соседняя.md\n?? Заметка.md");
  expect(r.here("rev-parse", "HEAD")).toBe(tip);
  expect(r.origin("rev-parse", "main")).toBe(tip);

  rmSync(join(r.w.notes, "Заметка.md"));
  expect(r.commit("Соседняя.md", "Заметка.md").out).toContain("pushed to origin/main");
  expect(r.origin("ls-tree", "--name-only", "main")).not.toContain("Заметка.md");
  expect(r.origin("show", "main:Соседняя.md")).toBe(`${LINES}своя правка`);
  expect(r.here("status", "--porcelain")).toBe("");
});

test("vault-note commit that origin does not take leaves the index as it was, whatever of the notes was staged, and the same command later pushes all of it", () => {
  const r = replicas();
  const head = r.here("rev-parse", "HEAD");
  r.edit("Заметка.md", `${LINES}подготовленная правка\n`);
  r.edit("Новая.md", "подготовленная новая\n");
  r.here("add", "Заметка.md", "Новая.md");
  r.here("rm", "-q", "Индекс.md");
  r.edit("Намерение.md", "только помечена\n");
  r.edit("Пропавшая.md", "помечена и стёрта\n");
  r.here("add", "-N", "Намерение.md", "Пропавшая.md");
  rmSync(join(r.w.notes, "Пропавшая.md"));
  r.edit("Соседняя.md", LINES.replace("вторая", "вторая здесь"));
  r.edit("Черновик.md", "черновик\n");
  r.edit("Частично.md", `${LINES}в индексе\n`);
  r.here("add", "Частично.md");
  r.edit("Частично.md", `${LINES}в индексе\nи после него\n`);
  const names = [
    "Заметка.md",
    "Новая.md",
    "Индекс.md",
    "Намерение.md",
    "Пропавшая.md",
    "Соседняя.md",
    "Черновик.md",
  ];
  const index = r.here("ls-files", "-s");
  const status =
    "M  Заметка.md\nD  Индекс.md\n A Намерение.md\nA  Новая.md\n D Пропавшая.md\n M Соседняя.md\nMM Частично.md\n?? Черновик.md";
  expect(r.here("status", "--porcelain")).toBe(status);

  r.here("remote", "set-url", "origin", join(r.w.root, "missing.git"));
  expect(r.commit(...names).err).toContain("fetch of origin/main failed; nothing committed");
  expect(r.here("ls-files", "-s")).toBe(index);
  expect(r.here("status", "--porcelain")).toBe(status);

  r.here("remote", "set-url", "origin", join(r.w.root, "origin.git"));
  r.elsewhere((folder) =>
    writeFileSync(join(folder, "Соседняя.md"), LINES.replace("вторая", "вторая там")),
  );
  expect(r.commit(...names)).toMatchObject({
    code: 2,
    err: "vault-note: merge with origin/main failed: both sides changed Соседняя.md; nothing committed",
  });
  expect(r.here("ls-files", "-s")).toBe(index);
  expect(r.here("status", "--porcelain")).toBe(status);
  expect(r.here("rev-parse", "HEAD")).toBe(head);

  r.edit("Соседняя.md", `${LINES.replace("вторая", "вторая там")}своя правка\n`);
  expect(r.commit(...names).out).toContain("pushed to origin/main");
  expect(r.origin("ls-tree", "--name-only", "main")).toBe(
    "data\nЗаметка.md\nНамерение.md\nНовая.md\nСоседняя.md\nЧастично.md\nЧерновик.md",
  );
  expect(r.origin("show", "main:Заметка.md")).toBe(`${LINES}подготовленная правка`);
  expect(r.origin("show", "main:Новая.md")).toBe("подготовленная новая");
  expect(r.origin("show", "main:Намерение.md")).toBe("только помечена");
  expect(r.origin("show", "main:Соседняя.md")).toBe(
    `${LINES.replace("вторая", "вторая там")}своя правка`,
  );
  expect(r.origin("show", "main:Черновик.md")).toBe("черновик");
  expect(r.origin("show", "main:Частично.md")).toBe(LINES.trim());
  expect(r.here("show", ":Частично.md")).toBe(`${LINES}в индексе`);
  expect(r.here("status", "--porcelain")).toBe("D Пропавшая.md\nMM Частично.md");
});

test("vault-note commit that origin does not take says which note stays staged: one staged again meanwhile, or one whose index entry it cannot put back", () => {
  const r = replicas();
  const git = Bun.which("git")!;
  const failing = (when: string) =>
    tool(r.w, "git", `case " $* " in ${when} exit 1;; esac\nexec "${git}" "$@"`);
  r.edit("Заметка.md", `${LINES}своя правка\n`);
  r.edit("Соседняя.md", `${LINES}своя правка\n`);
  r.w.put(join(r.w.root, "meanwhile"), `${LINES}подготовлено тем временем\n`);
  const meanwhile = r.here("hash-object", "-w", join(r.w.root, "meanwhile"));

  failing(`*" fetch "*) "${git}" update-index --cacheinfo 100644,${meanwhile},Заметка.md;`);
  expect(r.commit("Заметка.md", "Соседняя.md")).toEqual({
    code: 2,
    out: "",
    err: "vault-note: Заметка.md was staged again during the run and stays as staged\nvault-note: fetch of origin/main failed; nothing committed",
  });
  expect(r.here("show", ":Заметка.md")).toBe(`${LINES}подготовлено тем временем`);
  expect(r.here("status", "--porcelain")).toBe("MM Заметка.md\n M Соседняя.md");

  r.here("add", "Заметка.md");
  failing('*" fetch "*|*" update-index "*)');
  expect(r.commit("Заметка.md", "Соседняя.md")).toEqual({
    code: 2,
    out: "",
    err: "vault-note: Соседняя.md stays staged: its index entry could not be put back\nvault-note: fetch of origin/main failed; nothing committed",
  });
  expect(r.here("status", "--porcelain")).toBe("M  Заметка.md\nM  Соседняя.md");

  rmSync(join(r.w.root, "bin/git"));
  expect(r.commit("Заметка.md", "Соседняя.md").out).toContain("pushed to origin/main");
  expect(r.origin("show", "main:Заметка.md")).toBe(`${LINES}своя правка`);
  expect(r.origin("show", "main:Соседняя.md")).toBe(`${LINES}своя правка`);
  expect(r.here("status", "--porcelain")).toBe("");
});

function sprout(r: ReturnType<typeof replicas>) {
  const mgr = (...args: string[]) => r.w.mgr(args, { env: env(r.w) });
  const ok = (...args: string[]) => {
    const done = mgr(...args);
    if (done.code !== 0) throw new Error(`mgr ${args.join(" ")}: ${done.err}`);
    return done.out;
  };
  ok("init", "--project", "proj_test");
  const key = ok(
    "sprout",
    "--key",
    "root",
    "--title",
    TITLE,
    "--what",
    "быт",
    "--why",
    "забота",
  ).split(":")[0];
  const thread = ok("thread", key);
  r.here("add", "Ответственности", "Жизнь целиком");
  r.here("commit", "-q", "-m", "tree");
  r.here("push", "-q", "origin", "main");
  return { mgr, ok, key, thread };
}

test("sprout rm pushes the removal of the sprout's note to origin and commits nothing else", () => {
  const r = replicas();
  const s = sprout(r);
  const staged = r.noise();

  expect(s.mgr("sprout", "rm", s.key)).toEqual({ code: 0, out: `${s.key}: росток убран`, err: "" });
  expect(r.origin("show", "--format=%s", "--name-status", "main")).toBe(
    `bb(${s.key}): убран росток «${TITLE}»\n\nD\t${SPROUT}`,
  );
  expect(r.here("rev-parse", "HEAD")).toBe(r.origin("rev-parse", "main"));
  expect(r.here("diff", "--cached")).toBe(staged);
  expect(r.here("status", "--porcelain")).toBe(
    NOISE.replace(" M Соседняя.md", ` M ${PARENT}\n M Соседняя.md`),
  );
});

test("sprout rm with origin out of reach still removes the sprout here, says the commit of its note did not go through and names the command that later pushes it", () => {
  const r = replicas();
  const s = sprout(r);
  const head = r.here("rev-parse", "HEAD");
  r.here("remote", "set-url", "origin", join(r.w.root, "missing.git"));

  const done = s.mgr("sprout", "rm", s.key);
  expect(done).toMatchObject({ code: 1, out: `${s.key}: росток убран` });
  expect(done.err).toStartWith(
    `mgr: ${s.key}: росток убран здесь, но фиксация заметки ${SPROUT} не прошла:\n`,
  );
  expect(done.err).toContain("vault-note: fetch of origin/main failed; nothing committed");
  expect(r.here("rev-parse", "HEAD")).toBe(head);
  expect(r.here("status", "--porcelain")).toBe(`D "${SPROUT}"\n M ${PARENT}`);
  expect(s.ok("list")).not.toContain(s.key);
  expect(r.w.json(join(r.w.home, "state/wiring.json"))).not.toHaveProperty(s.key);
  expect(r.w.calls()).toContainEqual(["thread", "archive", s.thread, "--json"]);
  expect(r.w.read(join(r.w.notes, PARENT))).toContain(`Росток «${TITLE}» убран.`);

  r.here("remote", "set-url", "origin", join(r.w.root, "origin.git"));
  r.w.put(join(r.w.home, "bin/vault-note"), `#!/bin/sh\nexec "${VAULT_NOTE}" "$@"\n`);
  chmodSync(join(r.w.home, "bin/vault-note"), 0o755);
  const again = done.err.split("\nПовтори, когда причина устранена: ")[1];
  const sent = Bun.spawnSync(["/bin/sh", "-c", again], { env: env(r.w) });
  expect(sent.stdout.toString()).toContain("pushed to origin/main");
  expect(r.origin("show", "--format=%s", "--name-status", "main")).toBe(
    `bb(${s.key}): убран росток «${TITLE}»\n\nD\t${SPROUT}`,
  );
  expect(r.here("status", "--porcelain")).toBe(`M ${PARENT}`);
});

test("journal undo of a sprout whose note origin changed too marks it undone and says the removal was refused", () => {
  const r = replicas();
  const s = sprout(r);
  r.elsewhere((folder) => appendFileSync(join(folder, SPROUT), "там дописано\n"));
  const tip = r.origin("rev-parse", "main");
  const head = r.here("rev-parse", "HEAD");
  const entry = JSON.parse(s.ok("journal", "--json")).find(
    (candidate: { kind: string }) => candidate.kind === "sprout",
  );

  const done = s.mgr("journal", "undo", entry.id);
  expect(done.code).toBe(1);
  expect(done.out).toContain(`${s.key}: росток убран`);
  expect(done.out).toContain(`${entry.id}: отменено`);
  expect(done.err).toContain(
    `vault-note: merge with origin/main failed: both sides changed ${SPROUT}; nothing committed`,
  );
  expect(r.origin("rev-parse", "main")).toBe(tip);
  expect(r.here("rev-parse", "HEAD")).toBe(head);
  expect(s.ok("list")).not.toContain(s.key);
  expect(
    JSON.parse(s.ok("journal", "--json")).find(
      (candidate: { id: string }) => candidate.id === entry.id,
    ).undone,
  ).toBeTruthy();
});

test("sprout rm commits a tracked note locally without an origin and commits nothing for an untracked one", () => {
  const r = replicas();
  const s = sprout(r);
  r.here("remote", "remove", "origin");
  const other = s
    .ok("sprout", "--key", "root", "--title", "Сад", "--what", "грядки", "--why", "забота")
    .split(":")[0];

  expect(s.mgr("sprout", "rm", s.key)).toEqual({ code: 0, out: `${s.key}: росток убран`, err: "" });
  expect(r.here("show", "--format=%s", "--name-status", "HEAD")).toBe(
    `bb(${s.key}): убран росток «${TITLE}»\n\nD\t${SPROUT}`,
  );
  const head = r.here("rev-parse", "HEAD");
  expect(s.mgr("sprout", "rm", other)).toEqual({ code: 0, out: `${other}: росток убран`, err: "" });
  expect(r.here("rev-parse", "HEAD")).toBe(head);
  expect(existsSync(join(r.w.notes, "Ответственности/Сад.md"))).toBe(false);
});

test("vault-note commit merges again when its push loses a race", () => {
  const r = replicas();
  r.elsewhere(generate, false);
  r.w.put(
    join(r.w.notes, ".git/hooks/pre-push"),
    `#!/bin/sh\n[ -e "$HOME/raced" ] && exit 0\n: >"$HOME/raced"\nunset $(git rev-parse --local-env-vars)\ngit -C "$HOME/there" push -q origin main\n`,
  );
  chmodSync(join(r.w.notes, ".git/hooks/pre-push"), 0o755);
  r.edit("Заметка.md", `${LINES}своя правка\n`);
  const raced = r.commit("Заметка.md");
  expect(raced.code).toBe(0);
  expect(raced.out).toContain("pushed to origin/main");
  expect(r.origin("show", "main:Заметка.md")).toBe(`${LINES}своя правка`);
  expect(r.origin("show", "main:data/changed.json")).toBe('{"v":2}');
});

test("vault-note commit pushes its own commit only: earlier local commits stay local, also when there is nothing to commit", () => {
  const r = replicas();
  r.edit("Соседняя.md", `${LINES}вручную\n`);
  r.here("commit", "-q", "-m", "by hand", "Соседняя.md");
  const first = r.here("rev-parse", "--short", "HEAD");
  r.edit("Индекс.md", `${LINES}без отправки\n`);
  expect(r.commit("--no-push", "Индекс.md").code).toBe(0);
  const tip = r.origin("rev-parse", "main");
  expect(r.commit("Заметка.md")).toMatchObject({ code: 0, out: "nothing to commit" });
  expect(r.origin("rev-parse", "main")).toBe(tip);

  r.elsewhere(generate);
  for (const added of ["своя правка\n", "своя правка\nещё одна\n"]) {
    r.edit("Заметка.md", LINES + added);
    const done = r.commit("Заметка.md");
    expect(done.code).toBe(0);
    expect(done.out).toContain("pushed to origin/main");
    expect(done.out).toContain(
      `apart from origin/main since commit ${first}, which was not pushed`,
    );
    expect(r.origin("show", "main:Заметка.md")).toBe((LINES + added).trim());
    expect(r.origin("show", "--name-only", "--format=%s", "main")).toBe(
      "bb(fixture): update\n\nЗаметка.md",
    );
  }
  for (const name of ["Соседняя.md", "Индекс.md"])
    expect(r.origin("show", `main:${name}`)).toBe(LINES.trim());
  expect(r.origin("show", "main:data/changed.json")).toBe('{"v":2}');
  expect(r.here("log", "--format=%s", "origin/main..HEAD")).toBe(
    "bb(fixture): update\nbb(fixture): update\nbb(fixture): update\nby hand",
  );
});

test("vault-note commit joins the local branch with origin once origin has the hand-made commit, and every edit is there once", () => {
  const r = replicas();
  const hand = r.hand("Соседняя.md", `${LINES}вручную\n`);
  r.edit("Заметка.md", `${LINES}правка А\n`);
  expect(r.commit("Заметка.md").out).toContain(`apart from origin/main since commit ${hand}`);
  const staged = r.noise();
  r.send(hand);

  r.edit("Заметка.md", `${LINES}правка А\nправка Б\n`);
  const joined = r.commit("Заметка.md");
  expect(joined).toMatchObject({ code: 0, err: "" });
  expect(joined.out).toContain("pushed to origin/main\nlocal branch now at origin/main");
  expect(r.apart()).toBe("0\t0");
  expect(r.here("rev-parse", "HEAD")).toBe(r.origin("rev-parse", "main"));
  expect(r.origin("show", "main:Заметка.md")).toBe(`${LINES}правка А\nправка Б`);
  expect(r.origin("show", "main:Соседняя.md")).toBe(`${LINES}вручную`);
  expect(r.here("for-each-ref", "refs/vault-note")).toBe("");
  expect(r.here("status", "--porcelain")).toBe(NOISE);
  expect(r.here("diff", "--cached")).toBe(staged);

  r.edit("Заметка.md", `${LINES}правка А\nправка Б\nправка В\n`);
  expect(r.commit("Заметка.md")).toMatchObject({ code: 0, err: "" });
  expect(r.apart()).toBe("0\t0");
  expect(r.origin("show", "main:Заметка.md")).toBe(`${LINES}правка А\nправка Б\nправка В`);
});

function appending(r: ReturnType<typeof replicas>) {
  let text = LINES;
  return {
    text: () => text.trim(),
    next() {
      text += `правка ${text.split("\n").length}\n`;
      r.edit("Заметка.md", text);
      return r.commit("Заметка.md");
    },
  };
}

const lacks = (all: number, never: number) =>
  `origin/main lacks ${all} commits of the branch, ${never} never pushed and ${all - never} that it holds as copies.`;

test("vault-note commit never pushes a hand-made commit and warns from the second run that the branch stays apart: whose commit, and how to push it", () => {
  const r = replicas();
  const hand = r.hand("Соседняя.md", `${LINES}вручную\n`);
  const note = appending(r);

  const calm = note.next();
  expect(calm).toMatchObject({ code: 0, err: "" });
  expect(calm.out).toContain(`apart from origin/main since commit ${hand}, which was not pushed`);
  const warned = note.next();
  expect(warned.code).toBe(0);
  expect(warned.out).toContain(`apart from origin/main since commit ${hand}, which was not pushed`);
  expect(warned.err).toMatch(
    new RegExp(
      `^vault-note: WARNING: the local branch has stayed apart from origin/main since commit ${hand}, which is still not pushed: "by hand" by Fixture, \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d\\. origin/main lacks 3 commits of the branch, 1 never pushed and 2 that it holds as copies\\.\n`,
    ),
  );
  expect(warned.err).toEndWith(
    `\nvault-note: Whether to push ${hand} is for whoever made it to decide. Do not run git pull or git push in this folder for it: vault-note commit --help shows how to push that one commit without changing a file here. Once origin/main has it, the next commit joins the branch with origin/main.`,
  );
  expect(r.origin("show", "main:Заметка.md")).toBe(note.text());
  expect(r.origin("show", "main:Соседняя.md")).toBe(LINES.trim());
  expect(() => r.origin("cat-file", "-e", hand)).toThrow();
});

test("vault-note commit never pushes a --no-push commit made after copies, names it once the earlier one is in origin, and joins origin once it is there too", () => {
  const r = replicas();
  const hand = r.hand("Соседняя.md", `${LINES}вручную\n`);
  const note = appending(r);
  note.next();
  r.edit("Индекс.md", `${LINES}без отправки\n`);
  expect(r.commit("--no-push", "Индекс.md").code).toBe(0);
  const kept = r.here("rev-parse", "--short", "HEAD");

  r.send(hand);
  const held = note.next();
  expect(held.out).toContain(`apart from origin/main since commit ${kept}, which was not pushed`);
  expect(held.err).toContain(
    `since commit ${kept}, which is still not pushed: "bb(fixture): update" by Fixture, `,
  );
  expect(held.err).toContain(lacks(3, 1));
  expect(r.origin("show", "main:Индекс.md")).toBe(LINES.trim());

  r.send(kept);
  const joined = note.next();
  expect(joined).toMatchObject({ code: 0, err: "" });
  expect(joined.out).toContain("local branch now at origin/main");
  expect(r.apart()).toBe("0\t0");
  expect(r.origin("show", "main:Заметка.md")).toBe(note.text());
  expect(r.origin("show", "main:Индекс.md")).toBe(`${LINES}без отправки`);
  expect(r.origin("show", "main:Соседняя.md")).toBe(`${LINES}вручную`);
  expect(r.here("for-each-ref", "refs/vault-note")).toBe("");
});

test("vault-note commit names the commit that has no unpushed commit before it, also when one made on top of it is older by its date, and the way of commit --help then pushes that one alone", () => {
  const r = replicas();
  tool(r.w, "git", `GIT_COMMITTER_DATE=2099-01-01T00:00:00Z exec "${Bun.which("git")!}" "$@"`);
  r.edit("Индекс.md", `${LINES}без отправки\n`);
  expect(r.commit("--no-push", "Индекс.md").code).toBe(0);
  rmSync(join(r.w.root, "bin/git"));
  const kept = r.here("rev-parse", "--short", "HEAD");
  r.here("switch", "-q", "-c", "side");
  const hand = r.hand("Соседняя.md", `${LINES}вручную\n`);
  r.here("switch", "-q", "main");
  r.here("merge", "-q", "--no-ff", "-m", "joined", "side");
  const joined = r.here("rev-parse", "HEAD");
  const note = appending(r);
  note.next();
  const held = note.next();
  expect(held.out).toContain(`apart from origin/main since commit ${kept}, which was not pushed`);
  expect(held.err).toContain(
    `since commit ${kept}, which is still not pushed: "bb(fixture): update" by Fixture, `,
  );
  expect(held.err).toContain(lacks(5, 3));

  r.send(kept);
  expect(r.origin("show", "main:Индекс.md")).toBe(`${LINES}без отправки`);
  expect(r.origin("show", "main:Соседняя.md")).toBe(LINES.trim());
  for (const commit of [hand, joined]) expect(() => r.origin("cat-file", "-e", commit)).toThrow();
});

test("vault-note commit that joins origin leaves the local branch behind it until the folder holds what origin merged into the note", () => {
  const r = replicas();
  const hand = r.hand("Соседняя.md", `${LINES}вручную\n`);
  const there = LINES.replace("первая", "первая там");
  r.elsewhere((folder) => writeFileSync(join(folder, "Заметка.md"), there));
  r.edit("Заметка.md", `${LINES}правка А\n`);
  expect(r.commit("Заметка.md").out).toContain(
    "origin/main holds Заметка.md merged with its own changes, not as in this folder",
  );
  r.send(hand);

  r.edit("Заметка.md", `${LINES}правка А\nправка Б\n`);
  const behind = r.commit("Заметка.md");
  expect(behind).toMatchObject({ code: 0, err: "" });
  expect(behind.out).toContain(
    "behind origin/main: 1 of its files differ in the folder, first Заметка.md",
  );
  expect(r.apart()).toBe("0\t4");
  expect(r.origin("show", "main:Заметка.md")).toBe(`${there}правка А\nправка Б`);

  r.edit("Заметка.md", `${there}правка А\nправка Б\n`);
  r.edit("Другая.md", "новая\n");
  expect(r.commit("Другая.md").out).toContain("local branch now at origin/main");
  expect(r.apart()).toBe("0\t0");
  expect(r.origin("show", "main:Заметка.md")).toBe(`${there}правка А\nправка Б`);
  expect(r.here("status", "--porcelain")).toBe("");
});

function pushing(r: ReturnType<typeof replicas>, then: string) {
  const git = Bun.which("git")!;
  tool(r.w, "git", `case " $* " in *" push "*) ${then};; esac\nexec "${git}" "$@"`);
  return `"${git}" "$@"`;
}

test("vault-note commit does not count as published a commit whose push origin refused", () => {
  const refused = replicas();
  const hand = refused.hand("Соседняя.md", `${LINES}вручную\n`);
  const tip = refused.origin("rev-parse", "main");
  const head = refused.here("rev-parse", "HEAD");
  const index = refused.here("ls-files", "-s");
  pushing(refused, "exit 1");
  refused.edit("Заметка.md", `${LINES}правка А\n`);
  const no = refused.commit("Заметка.md");
  expect(no).toMatchObject({ code: 2, out: "" });
  expect(no.err).toContain("vault-note: push to origin/main failed; nothing committed");
  expect(refused.here("rev-parse", "HEAD")).toBe(head);
  expect(refused.here("ls-files", "-s")).toBe(index);
  expect(refused.here("for-each-ref", "refs/vault-note")).toBe("");
  expect(refused.origin("rev-parse", "main")).toBe(tip);

  rmSync(join(refused.w.root, "bin/git"));
  expect(refused.commit("Заметка.md").out).toContain(
    `pushed to origin/main\nlocal branch stays at ${refused.here("rev-parse", "--short", "HEAD")}, apart from origin/main since commit ${hand}`,
  );
  expect(refused.origin("show", "main:Заметка.md")).toBe(`${LINES}правка А`);
  expect(refused.origin("show", "main:Соседняя.md")).toBe(LINES.trim());
});

test("vault-note commit does not count as published the commit of a run that died before its push", () => {
  const died = replicas();
  const first = died.hand("Соседняя.md", `${LINES}вручную\n`);
  pushing(died, "kill -KILL $PPID; exit 1");
  died.edit("Заметка.md", `${LINES}правка А\n`);
  expect(died.commit("Заметка.md").code).not.toBe(0);
  const local = died.here("rev-parse", "--short", "HEAD");
  expect(died.here("show", "--name-only", "--format=", "HEAD")).toBe("Заметка.md");
  rmSync(join(died.w.root, "bin/git"));
  died.send(first);

  died.edit("Другая.md", "новая\n");
  const later = died.commit("Другая.md");
  expect(later).toMatchObject({ code: 0, err: "" });
  expect(later.out).toContain(`apart from origin/main since commit ${local}, which was not pushed`);
  expect(died.origin("show", "main:Другая.md")).toBe("новая");
  expect(died.origin("show", "main:Заметка.md")).toBe(LINES.trim());
});

test.each([
  ["a push whose answer was lost", '[ -e "$HOME/lost" ] || { : >"$HOME/lost"; exit 1; }; exit 0'],
  ["a run that died right after its push", "kill -KILL $PPID; exit 1"],
])(
  "vault-note commit counts as published a commit whose change origin holds: after %s",
  (_name, after) => {
    const r = replicas();
    const hand = r.hand("Соседняя.md", `${LINES}вручную\n`);
    tool(r.w, "git", "");
    const real = pushing(r, "");
    pushing(r, `${real}; ${after}`);
    r.edit("Заметка.md", `${LINES}правка А\n`);
    const done = r.commit("Заметка.md");
    if (after.startsWith("kill")) expect(done.code).not.toBe(0);
    else expect(done.out).toContain("pushed to origin/main\nlocal branch stays at");
    expect(r.origin("show", "main:Заметка.md")).toBe(`${LINES}правка А`);
    rmSync(join(r.w.root, "bin/git"));
    r.send(hand);

    r.edit("Заметка.md", `${LINES}правка А\nправка Б\n`);
    const joined = r.commit("Заметка.md");
    expect(joined).toMatchObject({ code: 0, err: "" });
    expect(joined.out).toContain("local branch now at origin/main");
    expect(r.apart()).toBe("0\t0");
    expect(r.origin("show", "main:Заметка.md")).toBe(`${LINES}правка А\nправка Б`);
    expect(r.here("for-each-ref", "refs/vault-note")).toBe("");
  },
);

test("vault-note commit whose push went through while its answer was lost does not merge the change again into what origin has made of it since", () => {
  const r = replicas();
  r.hand("Соседняя.md", `${LINES}вручную\n`);
  const git = `"${Bun.which("git")!}"`;
  pushing(
    r,
    `[ -e "$HOME/lost" ] || { : >"$HOME/lost"; ${git} "$@" && ${git} -C "$HOME/there" pull -q origin main && ${git} -C "$HOME/there" revert --no-edit HEAD >/dev/null && ${git} -C "$HOME/there" push -q origin main; exit 1; }`,
  );
  r.edit("Заметка.md", `${LINES}правка А\n`);
  const lost = r.commit("Заметка.md");
  expect(lost.code).toBe(0);
  expect(lost.out).toContain(
    "pushed to origin/main\norigin/main holds Заметка.md merged with its own changes, not as in this folder\nlocal branch stays at",
  );
  expect(r.origin("log", "--format=%s", "-2", "main")).toBe(
    'Revert "bb(fixture): update"\nbb(fixture): update',
  );
  expect(r.origin("show", "main:Заметка.md")).toBe(LINES.trim());
  expect(
    r.here("for-each-ref", "--format=%(refname:lstrip=3) %(objectname)", "refs/vault-note"),
  ).toBe(`${r.here("rev-parse", "HEAD")} ${r.origin("rev-parse", "main~1")}`);
});

test.each([
  ["grep", 0],
  ["awk", 2],
])(
  "vault-note commit pushes no commit that was never pushed when %s fails while it tells which commits origin holds as copies",
  (name, code) => {
    const r = replicas();
    const hand = r.hand("Соседняя.md", `${LINES}вручную\n`);
    const note = appending(r);
    note.next();
    r.edit("Индекс.md", `${LINES}без отправки\n`);
    expect(r.commit("--no-push", "Индекс.md").code).toBe(0);
    const kept = r.here("rev-parse", "HEAD");
    tool(r.w, name, "exit 2");
    expect(note.next().code).toBe(code);
    for (const held of ["Соседняя.md", "Индекс.md"])
      expect(r.origin("show", `main:${held}`)).toBe(LINES.trim());
    for (const commit of [hand, kept]) expect(() => r.origin("cat-file", "-e", commit)).toThrow();
    if (code) expect(r.here("rev-parse", "HEAD")).toBe(kept);
  },
);

test.each(["rev-list", "for-each-ref", "merge-base", "ls-tree", "commit-tree"])(
  "vault-note commit takes its commit back when git %s fails before origin has it, and the same command later pushes the edit",
  (command) => {
    const r = replicas();
    r.hand("Соседняя.md", `${LINES}вручную\n`);
    const staged = r.noise();
    const head = r.here("rev-parse", "HEAD");
    const tip = r.origin("rev-parse", "main");
    tool(
      r.w,
      "git",
      `case " $* " in *" ${command} "*) exit 128;; esac\nexec "${Bun.which("git")!}" "$@"`,
    );
    r.edit("Заметка.md", `${LINES}правка А\n`);
    const failed = r.commit("Заметка.md");
    expect(failed).toMatchObject({ code: 2, out: "" });
    expect(failed.err).toContain(
      "vault-note: the run failed before origin/main took the commit; nothing committed",
    );
    expect(r.here("rev-parse", "HEAD")).toBe(head);
    expect(r.here("diff", "--cached")).toBe(staged);
    expect(r.here("for-each-ref", "refs/vault-note")).toBe("");
    expect(r.origin("rev-parse", "main")).toBe(tip);

    rmSync(join(r.w.root, "bin/git"));
    expect(r.commit("Заметка.md").out).toContain("pushed to origin/main");
    expect(r.origin("show", "main:Заметка.md")).toBe(`${LINES}правка А`);
    expect(r.origin("show", "main:Соседняя.md")).toBe(LINES.trim());
    expect(r.here("diff", "--cached")).toBe(staged);
  },
);

test("the way of commit --help to push one commit builds the merge on the commit its copy of origin was made from: when origin moves before the push nothing is sent, and nothing there is lost", () => {
  const r = replicas();
  const hand = r.hand("Соседняя.md", `${LINES}вручную\n`);
  r.elsewhere(generate, false);
  r.send(hand, 'git -C "$HOME/there" push -q origin main && git fetch -q origin main', false);
  const moved = () => [
    r.origin("show", "main:data/changed.json"),
    r.origin("ls-tree", "--name-only", "main", "data/"),
  ];
  expect(moved()).toEqual(['{"v":2}', "data/changed.json\ndata/created.json"]);
  expect(r.origin("show", "main:Соседняя.md")).toBe(LINES.trim());

  r.send(hand);
  expect(moved()).toEqual(['{"v":2}', "data/changed.json\ndata/created.json"]);
  expect(r.origin("show", "main:Соседняя.md")).toBe(`${LINES}вручную`);
});

test("the way of commit --help to push one commit sends nothing while a conflict with origin is not settled, and then the commit as settled", () => {
  const r = replicas();
  const hand = r.hand("Соседняя.md", `${LINES}вручную\n`);
  r.elsewhere((folder) => writeFileSync(join(folder, "Соседняя.md"), `${LINES}там\n`));
  const tip = r.origin("rev-parse", "main");
  r.send(hand, "", false);
  expect(r.origin("rev-parse", "main")).toBe(tip);

  r.send(hand, `printf 'улажено\\n' >"$dir/Соседняя.md" && git -C "$dir" add Соседняя.md`);
  expect(r.origin("show", "main:Соседняя.md")).toBe("улажено");
  expect(r.origin("rev-parse", "main~1")).toBe(tip);
});

test("the way of commit --help to push one commit sends nothing when a step of it fails", () => {
  const r = replicas();
  r.hand("Соседняя.md", `${LINES}вручную\n`);
  const merge = r.here("commit-tree", "HEAD^{tree}", "-p", "HEAD", "-p", "HEAD~1", "-m", "by hand");
  const tip = r.origin("rev-parse", "main");
  r.send(merge, "", false);
  expect(r.origin("rev-parse", "main")).toBe(tip);
  expect(r.here("worktree", "list").split("\n")).toHaveLength(1);
});

test("vault-note commit with the local branch locked says what was pushed and what stays, and leaves the index as it was", () => {
  const lock = (r: ReturnType<typeof replicas>, then: string) => {
    r.w.put(
      join(r.w.notes, ".git/hooks/pre-push"),
      `#!/bin/sh\n: >.git/refs/heads/main.lock\n${then}\n`,
    );
    chmodSync(join(r.w.notes, ".git/hooks/pre-push"), 0o755);
    r.edit("Заметка.md", `${LINES}своя правка\n`);
    const done = r.commit("Заметка.md");
    rmSync(join(r.w.notes, ".git/refs/heads/main.lock"));
    rmSync(join(r.w.notes, ".git/hooks/pre-push"));
    return done;
  };

  const pushed = replicas();
  pushed.elsewhere(generate);
  generate(pushed.w.notes);
  const staged = pushed.noise();
  const followed = lock(pushed, "exit 0");
  expect(followed.code).toBe(0);
  expect(followed.out).toContain("pushed to origin/main");
  expect(followed.out).toContain("behind origin/main: the branch could not be moved");
  expect(pushed.origin("show", "main:Заметка.md")).toBe(`${LINES}своя правка`);
  expect(pushed.here("show", "--name-only", "--format=", "HEAD")).toBe("Заметка.md");
  expect(pushed.here("diff", "--cached")).toBe(staged);

  const refused = replicas();
  const tip = refused.origin("rev-parse", "main");
  const kept = lock(refused, "exit 1");
  expect(kept).toMatchObject({ code: 2, out: "" });
  expect(kept.err).toContain("could not be taken back and stays local, not pushed");
  expect(refused.here("show", "--name-only", "--format=", "HEAD")).toBe("Заметка.md");
  expect(refused.commit("Заметка.md")).toMatchObject({ code: 0, out: "nothing to commit" });
  expect(refused.origin("rev-parse", "main")).toBe(tip);
});

test("vault-note commit of a stale copy merges it with origin's version, names the note that differs there and does not bring back a note origin deleted", () => {
  const r = replicas();
  r.elsewhere((folder) => {
    writeFileSync(join(folder, "Соседняя.md"), LINES.replace("первая", "первая там"));
    rmSync(join(folder, "Индекс.md"));
    writeFileSync(join(folder, "Поздняя.md"), "там\n");
  });
  r.edit("Поздняя.md", "там\n");
  r.elsewhere((folder) => rmSync(join(folder, "Поздняя.md")));
  r.edit("Заметка.md", `${LINES}своя правка\n`);
  const plain = r.commit("Заметка.md");
  expect(plain.out).toContain("behind origin/main: 2 of its files differ");
  expect(plain.out).not.toContain("merged with its own changes");

  expect(r.commit("Соседняя.md")).toMatchObject({ code: 0, out: "nothing to commit" });
  r.edit("Соседняя.md", `${LINES}своя правка\n`);
  const merged = r.commit("Соседняя.md");
  expect(merged.out).toContain("pushed to origin/main");
  expect(merged.out).toContain(
    "origin/main holds Соседняя.md merged with its own changes, not as in this folder",
  );
  expect(r.origin("show", "main:Соседняя.md")).toBe(
    `${LINES.replace("первая", "первая там")}своя правка`,
  );

  r.edit("Индекс.md", `${LINES}своя правка\n`);
  const gone = r.commit("Индекс.md");
  expect(gone.code).toBe(2);
  expect(gone.err).toContain("both sides changed Индекс.md; nothing committed");

  for (const text of ["там\n", "там\nсвоя правка\n"]) {
    r.edit("Поздняя.md", text);
    const late = r.commit("Поздняя.md");
    expect(late.code).toBe(2);
    expect(late.err).toContain(
      "vault-note: Поздняя.md is new here, but origin/main had it and deleted it; nothing committed",
    );
  }
  expect(r.origin("ls-tree", "-r", "--name-only", "main")).toBe(
    "data/changed.json\ndata/removed.json\nЗаметка.md\nСоседняя.md\nЧастично.md",
  );
});

test("vault-note commit takes a note name literally, not as a pattern that matches a neighbour", () => {
  const r = replicas();
  r.edit("Заметка[1].md", "своя\n");
  r.edit("Заметка1.md", "чужая\n");
  expect(r.commit("--no-push", "Заметка[1].md").code).toBe(0);
  expect(r.here("show", "--name-only", "--format=", "HEAD")).toBe("Заметка[1].md");
  expect(r.here("status", "--porcelain")).toBe("?? Заметка1.md");
});
