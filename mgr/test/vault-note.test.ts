import { expect, test } from "bun:test";
import {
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

function tools(w: ReturnType<typeof world>) {
  if (Bun.which("lockf")) return process.env.PATH!;
  w.put(join(w.root, "bin/lockf"), '#!/bin/sh\nshift 4\nexec "$@"\n');
  chmodSync(join(w.root, "bin/lockf"), 0o755);
  return `${join(w.root, "bin")}:${process.env.PATH}`;
}

function note(w: ReturnType<typeof world>, ...args: string[]) {
  const done = Bun.spawnSync([VAULT_NOTE, ...args], {
    env: {
      PATH: tools(w),
      HOME: w.root,
      MGR_HOME: w.home,
      VAULT_DIR: w.notes,
      GIT_CONFIG_NOSYSTEM: "1",
    },
  });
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

test("vault-note commit keeps a note that conflicts with origin local and says so on every retry", () => {
  const r = replicas();
  r.elsewhere((folder) => {
    generate(folder);
    writeFileSync(join(folder, "Заметка.md"), LINES.replace("вторая", "вторая там"));
  });
  const tip = r.origin("rev-parse", "main");
  const staged = r.noise();
  r.edit("Заметка.md", LINES.replace("вторая", "вторая здесь"));

  for (const said of ["committed", "nothing to commit"]) {
    const done = r.commit("Заметка.md");
    expect(done.code).toBe(2);
    expect(done.out).toContain(said);
    expect(done.out).not.toContain("pushed");
    expect(done.err).toContain(
      "vault-note: merge with origin/main failed: both sides changed Заметка.md; commit kept locally, not pushed",
    );
  }
  expect(r.origin("rev-parse", "main")).toBe(tip);
  expect(existsSync(join(r.w.notes, ".git/MERGE_HEAD"))).toBe(false);
  expect(r.here("show", "--name-only", "--format=", "HEAD")).toBe("Заметка.md");
  expect(r.here("diff", "--cached")).toBe(staged);
  expect(r.here("status", "--porcelain")).toBe(NOISE);
});

test("vault-note commit pushes a commit an earlier run kept locally, and a push that lost a race is merged again", () => {
  const r = replicas();
  r.edit("Заметка.md", `${LINES}своя правка\n`);
  r.here("remote", "set-url", "origin", join(r.w.root, "missing.git"));
  const offline = r.commit("Заметка.md");
  expect(offline.code).toBe(2);
  expect(offline.err).toContain(
    "vault-note: fetch of origin/main failed; commit kept locally, not pushed",
  );
  r.here("remote", "set-url", "origin", join(r.w.root, "origin.git"));
  expect(r.commit("Заметка.md")).toMatchObject({
    code: 0,
    out: "nothing to commit\npushed to origin/main",
  });
  expect(r.origin("show", "main:Заметка.md")).toBe(`${LINES}своя правка`);
  expect(r.commit("Заметка.md")).toMatchObject({ code: 0, out: "nothing to commit" });

  r.elsewhere(generate, false);
  r.w.put(
    join(r.w.notes, ".git/hooks/pre-push"),
    `#!/bin/sh\n[ -e "$HOME/raced" ] && exit 0\n: >"$HOME/raced"\nunset $(git rev-parse --local-env-vars)\ngit -C "$HOME/there" push -q origin main\n`,
  );
  chmodSync(join(r.w.notes, ".git/hooks/pre-push"), 0o755);
  r.edit("Заметка.md", `${LINES}своя правка\nещё одна\n`);
  const raced = r.commit("Заметка.md");
  expect(raced.code).toBe(0);
  expect(raced.out).toContain("pushed to origin/main");
  expect(r.origin("show", "main:Заметка.md")).toBe(`${LINES}своя правка\nещё одна`);
  expect(r.origin("show", "main:data/changed.json")).toBe('{"v":2}');
});

test("vault-note commit of a stale copy merges it with origin's version and does not bring back a note origin deleted", () => {
  const r = replicas();
  r.elsewhere((folder) => {
    writeFileSync(join(folder, "Соседняя.md"), LINES.replace("первая", "первая там"));
    rmSync(join(folder, "Индекс.md"));
  });
  r.edit("Заметка.md", `${LINES}своя правка\n`);
  expect(r.commit("Заметка.md").out).toContain("behind origin/main: 2 of its files differ");

  expect(r.commit("Соседняя.md")).toMatchObject({ code: 0, out: "nothing to commit" });
  r.edit("Соседняя.md", `${LINES}своя правка\n`);
  expect(r.commit("Соседняя.md").out).toContain("pushed to origin/main");
  expect(r.origin("show", "main:Соседняя.md")).toBe(
    `${LINES.replace("первая", "первая там")}своя правка`,
  );

  r.edit("Индекс.md", `${LINES}своя правка\n`);
  const gone = r.commit("Индекс.md");
  expect(gone.code).toBe(2);
  expect(gone.err).toContain("both sides changed Индекс.md; commit kept locally, not pushed");
  expect(r.origin("ls-tree", "-r", "--name-only", "main")).not.toContain("Индекс.md");
});

test("vault-note commit takes a note name literally, not as a pattern that matches a neighbour", () => {
  const r = replicas();
  r.edit("Заметка[1].md", "своя\n");
  r.edit("Заметка1.md", "чужая\n");
  expect(r.commit("--no-push", "Заметка[1].md").code).toBe(0);
  expect(r.here("show", "--name-only", "--format=", "HEAD")).toBe("Заметка[1].md");
  expect(r.here("status", "--porcelain")).toBe("?? Заметка1.md");
});
