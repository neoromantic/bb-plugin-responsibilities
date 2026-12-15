import { Fragment, useState } from "react";
import { counted } from "./board";
import type { RoleFieldKey, RoleFields } from "./contract";
import { changedFields, FIELD } from "./role-labels";

export type DiffOp = { kind: "ctx" | "add" | "del"; text: string };
export type DiffItem =
  { kind: "line"; op: DiffOp; id: number } | { kind: "skip"; lines: string[]; id: number };

const CONTEXT_LINES = 2;
const MIN_SKIP_LINES = 4;

/** Computes a line-by-line LCS diff with two context lines and collapsible unchanged spans. */
export function lineDiff(beforeText: string, afterText: string) {
  const before = beforeText === "" ? [] : beforeText.split("\n");
  const after = afterText === "" ? [] : afterText.split("\n");
  const m = before.length;
  const n = after.length;
  const ops: DiffOp[] = [];

  if (m === 0 && n === 0) return [] as DiffItem[];

  if (m * n > 250_000) {
    let prefix = 0;
    while (prefix < m && prefix < n && before[prefix] === after[prefix]) {
      ops.push({ kind: "ctx", text: before[prefix]! });
      prefix++;
    }
    let suffix = 0;
    while (
      suffix < m - prefix &&
      suffix < n - prefix &&
      before[m - 1 - suffix] === after[n - 1 - suffix]
    ) {
      suffix++;
    }
    for (let i = prefix; i < m - suffix; i++) ops.push({ kind: "del", text: before[i]! });
    for (let j = prefix; j < n - suffix; j++) ops.push({ kind: "add", text: after[j]! });
    for (let k = m - suffix; k < m; k++) ops.push({ kind: "ctx", text: before[k]! });
  } else {
    const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
    for (let i = m - 1; i >= 0; i--) {
      const row = dp[i]!;
      const next = dp[i + 1]!;
      for (let j = n - 1; j >= 0; j--) {
        row[j] = before[i] === after[j] ? next[j + 1]! + 1 : Math.max(next[j]!, row[j + 1]!);
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (before[i] === after[j]) {
        ops.push({ kind: "ctx", text: before[i]! });
        i++;
        j++;
      } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
        ops.push({ kind: "del", text: before[i]! });
        i++;
      } else {
        ops.push({ kind: "add", text: after[j]! });
        j++;
      }
    }
    while (i < m) ops.push({ kind: "del", text: before[i++]! });
    while (j < n) ops.push({ kind: "add", text: after[j++]! });
  }

  const keep = Array.from({ length: ops.length }, () => false);
  for (let i = 0; i < ops.length; i++) {
    if (ops[i]!.kind === "ctx") continue;
    for (
      let d = Math.max(0, i - CONTEXT_LINES);
      d <= Math.min(ops.length - 1, i + CONTEXT_LINES);
      d++
    ) {
      keep[d] = true;
    }
  }

  const items: DiffItem[] = [];
  let idx = 0;
  let nextId = 0;
  while (idx < ops.length) {
    if (keep[idx]) {
      items.push({ kind: "line", op: ops[idx]!, id: nextId++ });
      idx++;
      continue;
    }
    const start = idx;
    while (idx < ops.length && !keep[idx]) idx++;
    const hidden = ops.slice(start, idx).map((op) => op.text);
    if (hidden.length < MIN_SKIP_LINES) {
      for (const text of hidden)
        items.push({ kind: "line", op: { kind: "ctx", text }, id: nextId++ });
    } else {
      items.push({ kind: "skip", lines: hidden, id: nextId++ });
    }
  }
  return items;
}

/** Renders `provider/model[/effort]` with break opportunities after `/` and no clipping. */
export function ModelId({ value }: { value: string | null }) {
  if (!value) return <>по умолчанию BB</>;
  const parts = value.split("/");
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 && (
            <>
              /<wbr />
            </>
          )}
          {part}
        </Fragment>
      ))}
    </>
  );
}

function renderFieldValue(field: RoleFieldKey, value: string | boolean | null) {
  if (typeof value === "boolean") return <>{value ? "включено" : "выключено"}</>;
  if (field === "model" || field === "fallback" || field === "other") {
    return (
      <span className="rl-mid">
        <ModelId value={value} />
      </span>
    );
  }
  return <>{value || "—"}</>;
}

/** Renders changed metadata fields and line-by-line instruction diff between two role snapshots. */
export function RoleDiff({ before, after }: { before: RoleFields; after: RoleFields }) {
  const [expanded, setExpanded] = useState<number[]>([]);
  const metaFields = changedFields(before, after).filter((field) => field !== "text");
  const textChanged = before.text !== after.text;
  const items = textChanged ? lineDiff(before.text, after.text) : [];

  return (
    <>
      {metaFields.length > 0 && (
        <dl className="rl-chg">
          {metaFields.map((field) => (
            <Fragment key={field}>
              <dt>{FIELD[field].title}</dt>
              <dd>
                <del>
                  <span className="rl-sr">было: </span>
                  {renderFieldValue(field, before[field])}
                </del>
                <span className="to" aria-hidden="true">
                  →
                </span>
                <ins>
                  <span className="rl-sr">стало: </span>
                  {renderFieldValue(field, after[field])}
                </ins>
              </dd>
            </Fragment>
          ))}
        </dl>
      )}
      {textChanged && (
        <div className="rl-diff" role="group" aria-label="Изменения в инструкции">
          {items.map((item) => {
            if (item.kind === "skip") {
              if (expanded.includes(item.id)) {
                return item.lines.map((line, offset) => (
                  <div key={`${item.id}-${offset}`} className="dl ctx">
                    <span className="sg" aria-hidden="true" />
                    <span className="tx">{line}</span>
                  </div>
                ));
              }
              return (
                <button
                  key={item.id}
                  type="button"
                  className="skip"
                  onClick={() => setExpanded((cur) => [...cur, item.id])}
                >
                  … {counted(item.lines.length, "строка", "строки", "строк")} без изменений
                </button>
              );
            }
            const { op } = item;
            return (
              <div key={item.id} className={`dl ${op.kind}`}>
                <span className="sg" aria-hidden="true">
                  {op.kind === "add" ? "+" : op.kind === "del" ? "−" : ""}
                </span>
                <span className="tx">
                  {op.kind === "add" && <span className="rl-sr">Добавлено: </span>}
                  {op.kind === "del" && <span className="rl-sr">Удалено: </span>}
                  {op.text}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
