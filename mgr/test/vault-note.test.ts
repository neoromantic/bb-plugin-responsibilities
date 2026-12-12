import { expect, test } from "bun:test";
import { join } from "node:path";
import { world } from "./world.test-utils";

const VAULT_NOTE = join(import.meta.dir, "../bin/vault-note");

function note(w: ReturnType<typeof world>, ...args: string[]) {
  const done = Bun.spawnSync([VAULT_NOTE, ...args], {
    env: { PATH: process.env.PATH!, HOME: w.root, MGR_HOME: w.home, VAULT_DIR: w.notes },
  });
  return {
    code: done.exitCode,
    out: done.stdout.toString().trim(),
    err: done.stderr.toString().trim(),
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
  ).toContain("bb(fixture): --help");
  expect(git("log", "-1", "--format=%s")).toBe("bb(fixture): --help");
});
