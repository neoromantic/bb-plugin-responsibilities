import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { thread, world } from "./world.test-utils";

const runJson = (w: ReturnType<typeof world>, args: string[], stdin?: string) => {
  const done = w.mgr(["roles", ...args, "--json"], { stdin });
  if (done.code !== 0) throw new Error(`mgr roles ${args.join(" ")}: ${done.err}`);
  return JSON.parse(done.out);
};

test("roles list, save, reset, delete and system role protection", () => {
  const w = world([thread("thr_owner", null)]);
  const initial = runJson(w, ["list"]);
  expect(
    initial.roles.some(
      (r: { slug: string; origin: string }) => r.slug === "developer" && r.origin === "starter",
    ),
  ).toBe(true);
  expect(
    initial.roles.some(
      (r: { slug: string; kind: string }) => r.slug === "guide" && r.kind === "system",
    ),
  ).toBe(true);

  const created = runJson(
    w,
    ["save", "designer"],
    JSON.stringify({
      description: "UI design",
      model: "claude-code/claude-fable-5-2/xhigh",
      worktree: false,
      body: "# Designer\n\nDesign screens.",
    }),
  );
  const designer = created.roles.find((r: { slug: string }) => r.slug === "designer");
  expect(designer).toMatchObject({
    origin: "custom",
    kind: "executor",
    model: "claude-code/claude-fable-5-2/xhigh",
    worktree: false,
  });
  expect(existsSync(join(w.home, "roles/designer.md"))).toBe(true);

  const modified = runJson(
    w,
    ["save", "developer"],
    JSON.stringify({
      description: "Custom dev",
      model: "codex/gpt-6.3-astra/high",
      worktree: true,
      body: "# Developer\n\nCustom instructions.",
    }),
  );
  expect(modified.roles.find((r: { slug: string }) => r.slug === "developer").origin).toBe(
    "modified",
  );

  const reset = runJson(w, ["reset", "developer"]);
  expect(reset.roles.find((r: { slug: string }) => r.slug === "developer").origin).toBe("starter");
  expect(existsSync(join(w.home, "roles/developer.md"))).toBe(false);

  const disabled = runJson(w, ["delete", "writer"]);
  expect(disabled.roles.find((r: { slug: string }) => r.slug === "writer").origin).toBe("disabled");
  expect(w.mgr(["dispatch", "--as", "writer", "--prompt", "x"], { thread: "thr_owner" }).code).toBe(
    1,
  );

  const restored = runJson(w, ["reset", "writer"]);
  expect(restored.roles.find((r: { slug: string }) => r.slug === "writer").origin).toBe("starter");

  const deleted = runJson(w, ["delete", "designer"]);
  expect(deleted.roles.some((r: { slug: string }) => r.slug === "designer")).toBe(false);
  expect(existsSync(join(w.home, "roles/designer.md"))).toBe(false);

  expect(w.mgr(["roles", "delete", "guide"]).code).toBe(1);
  expect(w.mgr(["roles", "reset", "unknown"]).code).toBe(1);
  expect(
    w.mgr(["roles", "save", "bad-model"], {
      stdin: JSON.stringify({ model: "broken", body: "# Bad\n\nx" }),
    }).code,
  ).toBe(1);
});

test("dispatch telemetry feeds role stats and evolution cadence due check", () => {
  const w = world([thread("thr_owner", null)]);
  expect(runJson(w, ["due"])).toEqual({ due: false, reason: "off" });

  runJson(w, ["config", "--cadence", "daily", "--mode", "propose"]);
  expect(runJson(w, ["due"])).toEqual({ due: false, reason: "no-new-dispatches" });

  w.mgr(["dispatch", "--prompt", "Разовая"], { thread: "thr_owner" });
  w.mgr(
    ["dispatch", "--as", "researcher", "--model", "codex/gpt-6.3-astra/high", "--prompt", "Поиск"],
    { thread: "thr_owner" },
  );
  const view = runJson(w, ["list"]);
  expect(view.unassigned30d).toBe(1);
  expect(view.roles.find((r: { slug: string }) => r.slug === "researcher")).toMatchObject({
    runs30d: 1,
    runsTotal: 1,
    modelOverrides30d: 1,
  });
  expect(runJson(w, ["due"])).toEqual({ due: true, reason: "due" });
});

test("evolve, propose, apply, dismiss, finish and version-safe revert", () => {
  const w = world([thread("thr_owner", null)]);
  w.mgr(["dispatch", "--prompt", "Без роли"], { thread: "thr_owner" });
  runJson(w, ["config", "--cadence", "daily", "--mode", "propose"]);

  const started = runJson(w, ["evolve", "--trigger", "manual", "--note", "Нужен дизайнер"]);
  expect(started.alreadyRunning).toBe(false);
  expect(started.threadId).toMatch(/^thr_spawned/);
  expect(w.prompt(started.threadId)).toContain("Нужен дизайнер");
  expect(runJson(w, ["due"])).toEqual({ due: false, reason: "active-run" });

  const duplicate = runJson(w, ["evolve", "--trigger", "manual"]);
  expect(duplicate.alreadyRunning).toBe(true);
  expect(duplicate.threadId).toBe(started.threadId);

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
      started.runId,
      "--file",
      "-",
    ],
    "---\ndescription: UI design\nmodel: claude-code/claude-fable-5-2/xhigh\n---\n# Designer\n\nDesign UI.\n",
  );
  expect(proposed.proposal).toMatchObject({
    action: "create",
    role: "designer",
    status: "pending",
    evidence: ["thr_a", "thr_b"],
  });

  const finished = runJson(w, [
    "finish",
    "--run",
    started.runId,
    "--summary",
    "Внесено 1 предложение",
  ]);
  expect(finished.ok).toBe(true);
  expect(finished.view.evolution.active).toBeNull();
  expect(finished.view.evolution.lastRun).toMatchObject({
    runId: started.runId,
    status: "done",
    summary: "Внесено 1 предложение",
  });
  expect(runJson(w, ["due"])).toEqual({ due: false, reason: "interval-not-elapsed" });

  const applied = runJson(w, ["apply", proposed.proposal.id]);
  expect(applied.roles.find((r: { slug: string }) => r.slug === "designer").origin).toBe("custom");
  expect(applied.proposals[0].status).toBe("applied");

  const firstHistoryId = applied.history[0].id;
  expect(applied.history[0].undoable).toBe(true);

  const editedLater = runJson(
    w,
    ["save", "designer"],
    JSON.stringify({ model: "codex/gpt-6.3-astra/high", body: "# Designer\n\nV2" }),
  );
  expect(editedLater.history.find((h: { id: string }) => h.id === firstHistoryId).undoable).toBe(
    false,
  );
  expect(w.mgr(["roles", "revert", firstHistoryId]).code).toBe(1);

  const secondHistoryId = editedLater.history[0].id;
  const revertedV2 = runJson(w, ["revert", secondHistoryId]);
  expect(revertedV2.roles.find((r: { slug: string }) => r.slug === "designer").model).toBe(
    "claude-code/claude-fable-5-2/xhigh",
  );
  expect(revertedV2.history.find((h: { id: string }) => h.id === firstHistoryId).undoable).toBe(
    true,
  );

  const revertedCreate = runJson(w, ["revert", firstHistoryId]);
  expect(revertedCreate.roles.some((r: { slug: string }) => r.slug === "designer")).toBe(false);

  runJson(w, ["config", "--mode", "apply"]);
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
      "--file",
      "-",
    ],
    "---\ndescription: Ops\nmodel: codex/gpt-6.2-sol/high\n---\n# Operator\n\nAuto updated.\n",
  );
  expect(autoApplied.proposal.status).toBe("applied");
  expect(autoApplied.view.roles.find((r: { slug: string }) => r.slug === "operator")).toMatchObject(
    {
      origin: "modified",
      model: "codex/gpt-6.2-sol/high",
    },
  );

  runJson(w, ["config", "--mode", "propose"]);
  const dismisser = runJson(w, [
    "propose",
    "--action",
    "disable",
    "--role",
    "writer",
    "--reason",
    "Редко нужен",
  ]);
  const dismissed = runJson(w, ["dismiss", dismisser.proposal.id]);
  expect(dismissed.proposals[0].status).toBe("dismissed");
  expect(dismissed.roles.find((r: { slug: string }) => r.slug === "writer").origin).toBe("starter");
});

test("Set A starter set exposes the 6 executor roles, cross-provider verifier and 5 guide sections", () => {
  const w = world([thread("thr_owner", null)]);
  const help = w.mgr(["help", "dispatch"]).out;
  for (const role of ["developer", "librarian", "operator", "researcher", "verifier", "writer"])
    expect(help).toContain(role);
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
