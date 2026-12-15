import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { thread, world } from "./world.test-utils";

const runJson = (w: ReturnType<typeof world>, args: string[], stdin?: string) => {
  const done = w.mgr(["roles", ...args, "--json"], { stdin });
  if (done.code !== 0) throw new Error(`mgr roles ${args.join(" ")}: ${done.err}`);
  return JSON.parse(done.out);
};

test("roles list, save validation, optimistic conflict, disable preserves edits and remove", () => {
  const w = world([thread("thr_owner", null)]);
  const initial = runJson(w, ["list"]);
  expect(
    initial.roles.some(
      (r: { slug: string; origin: string; revision: number }) =>
        r.slug === "developer" && r.origin === "starter" && r.revision === 0,
    ),
  ).toBe(true);
  expect(
    initial.roles.some(
      (r: { slug: string; kind: string }) => r.slug === "guide" && r.kind === "system",
    ),
  ).toBe(true);

  expect(
    runJson(
      w,
      ["save"],
      JSON.stringify({
        slug: "",
        base: null,
        description: "Desc",
        model: null,
        fallback: null,
        other: null,
        worktree: false,
        readonly: false,
        canDelegate: false,
        text: "",
      }),
    ),
  ).toEqual({ ok: false, code: "empty", field: "slug" });

  expect(
    runJson(
      w,
      ["save"],
      JSON.stringify({
        slug: "too-long-role-name-that-exceeds-limit",
        base: null,
        description: "Desc",
        model: null,
        fallback: null,
        other: null,
        worktree: false,
        readonly: false,
        canDelegate: false,
        text: "",
      }),
    ),
  ).toEqual({ ok: false, code: "long", field: "slug" });

  expect(
    runJson(
      w,
      ["save"],
      JSON.stringify({
        slug: "Bad_Slug",
        base: null,
        description: "Desc",
        model: null,
        fallback: null,
        other: null,
        worktree: false,
        readonly: false,
        canDelegate: false,
        text: "",
      }),
    ),
  ).toEqual({ ok: false, code: "format", field: "slug" });

  expect(
    runJson(
      w,
      ["save"],
      JSON.stringify({
        slug: "designer",
        base: null,
        description: "   ",
        model: null,
        fallback: null,
        other: null,
        worktree: false,
        readonly: false,
        canDelegate: false,
        text: "",
      }),
    ),
  ).toEqual({ ok: false, code: "empty", field: "description" });

  expect(
    runJson(
      w,
      ["save"],
      JSON.stringify({
        slug: "designer",
        base: null,
        description: "a".repeat(161),
        model: null,
        fallback: null,
        other: null,
        worktree: false,
        readonly: false,
        canDelegate: false,
        text: "",
      }),
    ),
  ).toEqual({ ok: false, code: "long", field: "description" });

  expect(
    runJson(
      w,
      ["save"],
      JSON.stringify({
        slug: "designer",
        base: null,
        description: "UI design",
        model: "broken",
        fallback: null,
        other: null,
        worktree: false,
        readonly: false,
        canDelegate: false,
        text: "",
      }),
    ),
  ).toEqual({ ok: false, code: "format", field: "model" });

  expect(
    runJson(
      w,
      ["save"],
      JSON.stringify({
        slug: "designer",
        base: null,
        description: "UI design",
        model: "claude-code/claude-opus-5-5/high",
        fallback: null,
        other: "claude-code/claude-fable-5-2/xhigh",
        worktree: false,
        readonly: false,
        canDelegate: false,
        text: "",
      }),
    ),
  ).toEqual({ ok: false, code: "same-provider", field: "other" });

  const created = runJson(
    w,
    ["save"],
    JSON.stringify({
      slug: "designer",
      base: null,
      description: "UI design with empty body",
      model: "claude-code/claude-fable-5-2/xhigh",
      fallback: null,
      other: "codex/gpt-6.2-sol/high",
      worktree: false,
      readonly: true,
      canDelegate: false,
      text: "",
    }),
  );
  expect(created.ok).toBe(true);
  expect(created.revision).toBe(1);
  expect(existsSync(join(w.home, "roles/designer.md"))).toBe(true);

  const afterCreate = runJson(w, ["list"]);
  expect(afterCreate.roles.find((r: { slug: string }) => r.slug === "designer")).toMatchObject({
    origin: "custom",
    kind: "executor",
    model: "claude-code/claude-fable-5-2/xhigh",
    other: "codex/gpt-6.2-sol/high",
    readonly: true,
    text: "",
    revision: 1,
    changes: 1,
  });

  expect(
    runJson(
      w,
      ["save"],
      JSON.stringify({
        slug: "designer",
        base: null,
        description: "Duplicate",
        model: null,
        fallback: null,
        other: null,
        worktree: false,
        readonly: false,
        canDelegate: false,
        text: "",
      }),
    ),
  ).toEqual({ ok: false, code: "taken", field: "slug" });

  expect(
    runJson(
      w,
      ["save"],
      JSON.stringify({
        slug: "guide",
        base: null,
        description: "Duplicate system",
        model: null,
        fallback: null,
        other: null,
        worktree: false,
        readonly: false,
        canDelegate: false,
        text: "",
      }),
    ),
  ).toEqual({ ok: false, code: "system", field: "slug" });

  expect(
    runJson(
      w,
      ["save"],
      JSON.stringify({
        slug: "designer",
        base: 0,
        description: "Stale update",
        model: null,
        fallback: null,
        other: null,
        worktree: false,
        readonly: false,
        canDelegate: false,
        text: "",
      }),
    ),
  ).toEqual({ ok: false, code: "conflict", field: null });

  const noChanges = runJson(
    w,
    ["save"],
    JSON.stringify({
      slug: "designer",
      base: 1,
      description: "UI design with empty body",
      model: "claude-code/claude-fable-5-2/xhigh",
      fallback: null,
      other: "codex/gpt-6.2-sol/high",
      worktree: false,
      readonly: true,
      canDelegate: false,
      text: "",
    }),
  );
  expect(noChanges).toEqual({ ok: true, change: null, revision: 1 });

  const writerEdited = runJson(
    w,
    ["save"],
    JSON.stringify({
      slug: "writer",
      base: 0,
      description: "My writer edits",
      model: "codex/gpt-6.3-astra/high",
      fallback: null,
      other: null,
      worktree: false,
      readonly: false,
      canDelegate: false,
      text: "Custom writer text.",
    }),
  );
  expect(writerEdited).toMatchObject({ ok: true, revision: 1 });

  const disabledWriter = runJson(w, ["disable", "writer"]);
  expect(disabledWriter).toMatchObject({ ok: true, revision: 2 });
  expect(existsSync(join(w.home, "roles/writer.md"))).toBe(true);
  expect(w.mgr(["dispatch", "--as", "writer", "--prompt", "x"], { thread: "thr_owner" }).code).toBe(
    1,
  );
  expect(
    runJson(
      w,
      ["save"],
      JSON.stringify({
        slug: "writer",
        base: null,
        description: "Duplicate disabled",
        model: null,
        fallback: null,
        other: null,
        worktree: false,
        readonly: false,
        canDelegate: false,
        text: "",
      }),
    ),
  ).toEqual({ ok: false, code: "disabled-starter", field: "slug" });

  const restoredWriter = runJson(w, ["enable", "writer"]);
  expect(restoredWriter).toMatchObject({ ok: true, revision: 3 });
  const writerAfterRestore = runJson(w, ["list"]).roles.find(
    (r: { slug: string }) => r.slug === "writer",
  );
  expect(writerAfterRestore).toMatchObject({
    origin: "modified",
    description: "My writer edits",
    model: "codex/gpt-6.3-astra/high",
    text: "Custom writer text.",
  });

  const resetWriter = runJson(w, ["reset", "writer", "--base", "3"]);
  expect(resetWriter).toMatchObject({ ok: true, revision: 4 });
  expect(runJson(w, ["list"]).roles.find((r: { slug: string }) => r.slug === "writer").origin).toBe(
    "starter",
  );
  expect(existsSync(join(w.home, "roles/writer.md"))).toBe(false);

  const editedGuide = runJson(
    w,
    ["save"],
    JSON.stringify({
      slug: "guide",
      base: 0,
      description: "Edited system guide",
      model: "claude-code/claude-fable-5-2/high",
      fallback: null,
      other: null,
      worktree: true,
      readonly: true,
      canDelegate: true,
      text: "System body.",
    }),
  );
  expect(editedGuide).toMatchObject({ ok: true, revision: 1 });
  expect(
    runJson(w, ["list"]).roles.find((r: { slug: string }) => r.slug === "guide"),
  ).toMatchObject({
    origin: "modified",
    kind: "system",
    worktree: false,
    readonly: false,
    canDelegate: false,
  });
  expect(runJson(w, ["disable", "guide"])).toEqual({ ok: false, code: "system", field: null });
  expect(runJson(w, ["remove", "guide", "--base", "1"])).toEqual({
    ok: false,
    code: "system",
    field: null,
  });
  expect(runJson(w, ["reset", "guide", "--base", "1"])).toMatchObject({ ok: true, revision: 2 });

  const deleted = runJson(w, ["remove", "designer", "--base", "1"]);
  expect(deleted).toMatchObject({ ok: true, revision: null });
  expect(existsSync(join(w.home, "roles/designer.md"))).toBe(false);
  expect(
    runJson(
      w,
      ["save"],
      JSON.stringify({
        slug: "designer",
        base: 1,
        description: "Gone",
        model: null,
        fallback: null,
        other: null,
        worktree: false,
        readonly: false,
        canDelegate: false,
        text: "",
      }),
    ),
  ).toEqual({ ok: false, code: "gone", field: null });
});

test("dispatch telemetry feeds role stats, models datalist and evolution cadence due check", () => {
  const w = world([thread("thr_owner", null)]);
  expect(runJson(w, ["due"])).toEqual({ due: false, reason: "off" });

  runJson(w, ["config", "--schedule", "daily", "--mode", "propose"]);
  expect(runJson(w, ["due"])).toEqual({ due: false, reason: "no-new-dispatches" });

  w.mgr(["dispatch", "--prompt", "Разовая"], { thread: "thr_owner" });
  w.mgr(
    ["dispatch", "--as", "researcher", "--model", "codex/gpt-6.3-astra/high", "--prompt", "Поиск"],
    { thread: "thr_owner" },
  );
  const view = runJson(w, ["list"]);
  expect(view.unassigned30).toBe(1);
  expect(view.models).toContain("codex/gpt-6.3-astra/high");
  expect(view.review.schedule).toBe("daily");
  expect(view.review.nextAt).toBeNumber();
  expect(view.roles.find((r: { slug: string }) => r.slug === "researcher")).toMatchObject({
    runs30: 1,
    overrides30: 1,
  });
  expect(runJson(w, ["due"])).toEqual({ due: true, reason: "due" });
});

test("evolve, propose, apply, reject, reopen, finish, appliedToday and version-safe rollback", () => {
  const w = world([thread("thr_owner", null)]);
  w.mgr(["dispatch", "--prompt", "Без роли"], { thread: "thr_owner" });
  runJson(w, ["config", "--schedule", "daily", "--mode", "propose"]);

  const started = runJson(w, ["evolve", "--trigger", "manual", "--focus", "Нужен дизайнер"]);
  expect(started.already).toBe(false);
  expect(started.threadId).toMatch(/^thr_spawned/);
  expect(w.prompt(started.threadId)).toContain("Нужен дизайнер");
  expect(w.prompt(started.threadId)).toContain("Критерии оценки треда");
  expect(w.prompt(started.threadId)).toContain("Запрещено переобучать роль на частные кейсы");
  expect(runJson(w, ["due"])).toEqual({ due: false, reason: "active-run" });

  const duplicate = runJson(w, ["evolve", "--trigger", "manual"]);
  expect(duplicate).toEqual({ threadId: started.threadId, already: true });

  const evoFile = JSON.parse(readFileSync(join(w.home, "state/roles-evolution.json"), "utf8"));
  const runId = evoFile.active.runId as string;

  const proposed = runJson(
    w,
    [
      "propose",
      "--action",
      "create",
      "--role",
      "designer",
      "--reason",
      "Частые UI задачи без роли",
      "--evidence",
      "thr_a,thr_b",
      "--run",
      runId,
      "--file",
      "-",
    ],
    "---\ndescription: UI design\nmodel: claude-code/claude-fable-5-2/xhigh\n---\nDesign UI.\n",
  );
  expect(proposed.proposal).toMatchObject({
    action: "create",
    role: "designer",
    status: "pending",
    evidence: ["thr_a", "thr_b"],
  });

  const finished = runJson(w, ["finish", "--run", runId, "--summary", "Внесено 1 предложение"]);
  expect(finished.ok).toBe(true);
  expect(finished.view.review.running).toBeNull();
  expect(finished.view.review.last).toMatchObject({
    threadId: started.threadId,
    outcome: "proposed",
    count: 1,
    summary: "Внесено 1 предложение",
  });
  expect(finished.view.proposals).toHaveLength(1);
  expect(finished.view.proposals[0]).toMatchObject({
    slug: "designer",
    action: "create",
    threads: [
      { id: "thr_a", title: null },
      { id: "thr_b", title: null },
    ],
    changedAfter: null,
    blocked: null,
  });

  const applied = runJson(w, ["apply", proposed.proposal.id, "--base", "null"]);
  expect(applied).toMatchObject({ ok: true, revision: 1 });
  expect(runJson(w, ["list"]).proposals).toHaveLength(0);

  const hist1 = runJson(w, ["history", "--slug", "designer"]);
  expect(hist1.entries).toHaveLength(1);
  const firstHistoryId = hist1.entries[0].id as string;
  expect(hist1.entries[0]).toMatchObject({
    action: "create",
    source: "review",
    later: 0,
    undone: false,
  });

  const editedLater = runJson(
    w,
    ["save"],
    JSON.stringify({
      slug: "designer",
      base: 1,
      description: "UI design",
      model: "codex/gpt-6.3-astra/high",
      fallback: null,
      other: null,
      worktree: false,
      readonly: false,
      canDelegate: false,
      text: "V2",
    }),
  );
  expect(editedLater).toMatchObject({ ok: true, revision: 2 });

  const hist2 = runJson(w, ["history", "--slug", "designer"]);
  expect(hist2.entries[1]).toMatchObject({ id: firstHistoryId, later: 1 });
  expect(hist2.entries[0]).toMatchObject({ later: 0, fields: ["model", "text"] });
  expect(runJson(w, ["change", hist2.entries[0].id])).toMatchObject({
    before: { model: "claude-code/claude-fable-5-2/xhigh", text: "Design UI." },
    after: { model: "codex/gpt-6.3-astra/high", text: "V2" },
  });

  expect(runJson(w, ["rollback", hist2.entries[0].id, "--base", "1"])).toEqual({
    ok: false,
    code: "conflict",
    field: null,
  });

  const secondHistoryId = hist2.entries[0].id as string;
  const revertedV2 = runJson(w, ["rollback", secondHistoryId, "--base", "2"]);
  expect(revertedV2).toMatchObject({ ok: true, revision: 3 });
  expect(runJson(w, ["rollback", secondHistoryId, "--base", "3"])).toEqual({
    ok: false,
    code: "undone",
    field: null,
  });
  expect(
    runJson(w, ["list"]).roles.find((r: { slug: string }) => r.slug === "designer").model,
  ).toBe("claude-code/claude-fable-5-2/xhigh");

  const rolledBackCreate = runJson(w, ["rollback", firstHistoryId, "--base", "3"]);
  expect(rolledBackCreate).toMatchObject({ ok: true, revision: null });
  expect(runJson(w, ["list"]).roles.some((r: { slug: string }) => r.slug === "designer")).toBe(
    false,
  );

  const histAfterCreateRollback = runJson(w, ["history", "--slug", "designer"]);
  expect(histAfterCreateRollback.entries[0]).toMatchObject({
    action: "delete",
    source: "rollback",
    of: { id: firstHistoryId },
  });

  const undoTheRollback = runJson(w, [
    "rollback",
    histAfterCreateRollback.entries[0].id,
    "--base",
    "null",
  ]);
  expect(undoTheRollback).toMatchObject({ ok: true, revision: 5 });
  expect(runJson(w, ["list"]).roles.some((r: { slug: string }) => r.slug === "designer")).toBe(
    true,
  );

  runJson(w, ["config", "--mode", "apply"]);
  const run2Started = runJson(w, ["evolve", "--trigger", "scheduled"]);
  const evo2 = JSON.parse(readFileSync(join(w.home, "state/roles-evolution.json"), "utf8"));
  const autoApplied = runJson(
    w,
    [
      "propose",
      "--action",
      "update",
      "--role",
      "operator",
      "--reason",
      "Автоправка",
      "--run",
      evo2.active.runId,
      "--file",
      "-",
    ],
    "---\ndescription: Ops\nmodel: codex/gpt-6.2-sol/high\n---\nAuto updated.\n",
  );
  expect(autoApplied.proposal.status).toBe("applied");
  const fin2 = runJson(w, ["finish", "--run", evo2.active.runId]);
  expect(fin2.view.review.last).toMatchObject({
    threadId: run2Started.threadId,
    outcome: "applied",
    count: 1,
  });
  expect(fin2.view.review.appliedToday).toBe(1);

  runJson(w, ["config", "--mode", "propose"]);
  const propDisable = runJson(w, [
    "propose",
    "--action",
    "disable",
    "--role",
    "writer",
    "--reason",
    "Редко нужен",
  ]);
  expect(runJson(w, ["reject", propDisable.proposal.id])).toEqual({
    ok: true,
    change: null,
    revision: null,
  });
  expect(runJson(w, ["list"]).proposals).toHaveLength(0);
  expect(runJson(w, ["reopen", propDisable.proposal.id])).toEqual({
    ok: true,
    change: null,
    revision: null,
  });
  expect(runJson(w, ["list"]).proposals).toHaveLength(1);

  const laterUpdate = runJson(
    w,
    ["save"],
    JSON.stringify({
      slug: "writer",
      base: 0,
      description: "Edited after proposal",
      model: null,
      fallback: null,
      other: null,
      worktree: false,
      readonly: false,
      canDelegate: false,
      text: "",
    }),
  );
  expect(laterUpdate.ok).toBe(true);
  expect(runJson(w, ["list"]).proposals[0].changedAfter).toBeNumber();

  runJson(w, ["disable", "writer"]);
  expect(runJson(w, ["list"]).proposals[0].blocked).toBe("missing");
  expect(runJson(w, ["apply", propDisable.proposal.id, "--base", "2"])).toEqual({
    ok: false,
    code: "blocked",
    field: null,
  });

  writeFileSync(
    join(w.home, "state/roles-evolution.json"),
    JSON.stringify({ active: null, lastRun: null }),
  );
});

test("Set A starter set exposes the 6 executor roles, cross-provider verifier and 5 guide sections", () => {
  const w = world([thread("thr_owner", null)]);
  const help = w.mgr(["help", "dispatch"]).out;
  for (const role of ["developer", "librarian", "operator", "researcher", "verifier", "writer"]) {
    expect(help).toContain(role);
    const body = readFileSync(join(import.meta.dir, `../roles/${role}.md`), "utf8");
    expect(body).toContain("**Goal:**");
    expect(body).toContain("**Thread evaluation checklist:**");
    expect(body.match(/^- \[ \] \*\*/gm)?.length ?? 0).toBeGreaterThanOrEqual(5);
  }
  for (const hidden of ["guide", "value", "planner"]) expect(help).not.toContain(hidden);

  const againstCodex = JSON.parse(
    w.mgr(["dispatch", "--as", "verifier", "--of", "codex", "--dry-run", "--prompt", "Check"], {
      thread: "thr_owner",
    }).out,
  );
  expect(againstCodex.model).toBe("claude-code/claude-opus-5-5/high");

  const againstClaude = JSON.parse(
    w.mgr(
      ["dispatch", "--as", "verifier", "--of", "claude-code", "--dry-run", "--prompt", "Check"],
      { thread: "thr_owner" },
    ).out,
  );
  expect(againstClaude.model).toBe("codex/gpt-6.2-sol/high");

  const guideText = readFileSync(join(import.meta.dir, "../roles/guide.md"), "utf8");
  for (const section of ["Ценность", "Жизнь целиком", "Обзор недели", "Обзор месяца", "Раздробить"])
    expect(guideText).toContain(`## ${section}`);
});
