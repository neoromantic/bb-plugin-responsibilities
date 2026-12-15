import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DAY } from "./board";
import type { Role, RoleFields } from "./contract";
import { lineDiff, ModelId, RoleDiff } from "./role-diff";
import {
  changedFields,
  descriptionError,
  formatDayTime,
  formatHistoryDay,
  formatNextReview,
  modelError,
  otherModelError,
  parseModelParts,
  refusalText,
  slugError,
} from "./role-labels";

const baseFields: RoleFields = {
  description: "Implement code.",
  model: "claude-code/claude-opus-5-5/high",
  fallback: null,
  other: null,
  worktree: true,
  readonly: false,
  canDelegate: false,
  text: "",
};

test("lineDiff preserves 2 context lines around edits and skips spans of 4+ unchanged lines", () => {
  const before = Array.from({ length: 12 }, (_, idx) => `Line ${idx + 1}`).join("\n");
  const after = before.replace("Line 1\n", "Line 1 updated\n");
  const items = lineDiff(before, after);
  expect(
    items.some(
      (item) => item.kind === "line" && item.op.kind === "del" && item.op.text === "Line 1",
    ),
  ).toBe(true);
  expect(
    items.some(
      (item) => item.kind === "line" && item.op.kind === "add" && item.op.text === "Line 1 updated",
    ),
  ).toBe(true);
  const skipped = items.find((item) => item.kind === "skip");
  expect(skipped && skipped.kind === "skip" ? skipped.lines.length : 0).toBe(9);
  expect(lineDiff("", "")).toEqual([]);
});

test("RoleDiff and ModelId render accessible markers and break points after slashes", () => {
  const html = renderToStaticMarkup(
    <RoleDiff
      before={{
        ...baseFields,
        text: ["A", "B", "C", "D", "E", "F", "G"].join("\n"),
      }}
      after={{
        ...baseFields,
        model: "antigravity-plus/gemini-pro-orchestrator-neon",
        canDelegate: true,
        text: ["A updated", "B", "C", "D", "E", "F", "G"].join("\n"),
      }}
    />,
  );
  expect(html).toContain('<del><span class="rl-sr">было: </span>');
  expect(html).toContain('<ins><span class="rl-sr">стало: </span>');
  expect(html).toContain("antigravity-plus/<wbr/>gemini-pro-orchestrator-neon");
  expect(html).toContain("Запускает подтреды");
  expect(html).toContain("… 4 строки без изменений");
  expect(html).toContain("Удалено: ");
  expect(html).toContain("Добавлено: ");

  expect(renderToStaticMarkup(<ModelId value={null} />)).toBe("по умолчанию BB");
});

test("role validation, changedFields and refusal messages match UI spec", () => {
  const roles: Role[] = [
    {
      ...baseFields,
      slug: "developer",
      kind: "executor",
      origin: "starter",
      revision: 0,
      starter: null,
      runs30: 0,
      overrides30: 0,
      changes: 0,
    },
    {
      ...baseFields,
      slug: "writer",
      kind: "executor",
      origin: "disabled",
      revision: 0,
      starter: baseFields,
      runs30: 0,
      overrides30: 0,
      changes: 0,
    },
    {
      ...baseFields,
      slug: "guide",
      kind: "system",
      origin: "starter",
      revision: 0,
      starter: null,
      runs30: 0,
      overrides30: 0,
      changes: 0,
    },
  ];

  expect(slugError("", roles, true)?.code).toBe("empty");
  expect(slugError("Bad Name", roles, true)?.code).toBe("format");
  expect(slugError("a".repeat(33), roles, true)?.code).toBe("long");
  expect(slugError("developer", roles, true)).toMatchObject({ code: "taken", link: "open" });
  expect(slugError("writer", roles, true)).toMatchObject({
    code: "disabled-starter",
    link: "enable",
  });
  expect(slugError("guide", roles, true)).toMatchObject({ code: "system", link: null });
  expect(slugError("developer", roles, false)).toBeNull();

  expect(descriptionError("  ")).toContain("Опиши роль");
  expect(descriptionError("x".repeat(161))).toContain("161");
  expect(descriptionError("Valid summary.")).toBeNull();

  expect(modelError("")).toBeNull();
  expect(modelError("broken")).toContain("provider/model");
  expect(parseModelParts("antigravity-plus/gemini-4-carbon")).toEqual({
    provider: "antigravity-plus",
    model: "gemini-4-carbon",
    effort: null,
  });
  expect(
    otherModelError("claude-code/claude-fable-5-2/xhigh", "claude-code/claude-opus-5-5/high"),
  ).toContain("claude-code");
  expect(otherModelError("codex/gpt-6.2-sol/high", "claude-code/claude-opus-5-5/high")).toBeNull();

  expect(changedFields(baseFields, { ...baseFields, worktree: false, text: "New" })).toEqual([
    "worktree",
    "text",
  ]);

  expect(refusalText("conflict", null)).toContain("Роль изменилась");
  expect(refusalText("undone", null)).toContain("уже откачена");
  expect(refusalText("same-provider", "other", { mainProvider: "codex" })).toContain("codex");
});

test("date formatters label today, yesterday and scheduled timestamps in Russian", () => {
  const now = Date.UTC(2026, 11, 15, 10, 0);
  expect(formatDayTime(now, now)).toStartWith("сегодня, ");
  expect(formatDayTime(now - DAY, now)).toStartWith("вчера, ");
  expect(formatHistoryDay(now, now)).toBe("Сегодня");
  expect(formatHistoryDay(now - DAY, now)).toBe("Вчера");
  expect(formatNextReview(now + DAY, now)).toStartWith("завтра, около ");
});
