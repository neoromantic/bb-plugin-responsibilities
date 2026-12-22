import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { rhythmName, type Node } from "./board";
import {
  activity,
  activityWords,
  changedWords,
  chronology,
  stamp,
  type Activity,
  type Threads,
} from "./duties";
import { dutyRows, unfolded, type DutyRow, type Index, type Ui } from "./nodes";
import { flip, I } from "./screen";

const CSS = String.raw`
.nx .dl { flex: 1; min-height: 0; display: flex; flex-direction: column; container: dl / inline-size; --step: 10px; }
.nx .dl-order { display: flex; gap: 2px; padding: 2px 8px 4px; position: sticky; top: 0; z-index: 2; background: var(--sidebar, var(--bg)); }
.nx .dl-order button { flex: 1 1 auto; min-width: 0; height: 22px; padding: 0 4px; border-radius: 6px; font-size: 12px; text-align: center; color: var(--sub); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nx .dl-order button:hover { color: var(--fg); background: var(--hover); }
.nx .dl-order button[aria-pressed="true"] { color: var(--fg); font-weight: 550; background: var(--hover); }
.nx .dl-order select { display: none; flex: 1; min-width: 0; height: 26px; padding: 0 4px; border: 1px solid var(--line); border-radius: 7px; background: var(--bg); color: var(--fg); font: inherit; font-size: 12.5px; }
.nx .dl-row { display: flex; flex-wrap: wrap; align-content: flex-start; column-gap: 4px; height: 26px; overflow: hidden; border-radius: 6px; padding: 0 7px 0 calc(8px + var(--d, 0) * var(--step)); width: 100%; color: var(--fg); position: relative; }
.nx .dl-main { flex: 1 1 auto; min-width: 0; height: 26px; display: flex; align-items: center; gap: 5px; }
.nx .dl-row:hover { background: var(--hover); }
.nx .dl-row.sel { background: var(--sel); box-shadow: inset 2px 0 var(--pri); }
.nx .dl-gd { position: absolute; left: 12px; top: 0; bottom: 0; width: calc(var(--d) * var(--step)); pointer-events: none; background: repeating-linear-gradient(90deg, var(--line) 0 1px, transparent 1px var(--step)); }
.nx .dl-ti { min-width: 2.5em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nx .dl-row.top .dl-ti { font-weight: 600; }
.nx .dl-row.sleep .dl-ti { opacity: .5; }
.nx .dl-row.sprout .dl-ti { color: var(--sprout); }
.nx .dl-tw { width: 16px; height: 26px; margin: 0 -3px; display: grid; place-items: center; flex: none; color: var(--sub); border-radius: 4px; }
.nx .dl-tw:hover { color: var(--fg); }
.nx .dl-tw svg { width: 12px; height: 12px; transition: transform .12s; }
.nx .dl-tw[aria-expanded="true"] { opacity: .55; }
.nx .dl-tw[aria-expanded="true"] svg { transform: rotate(90deg); }
.nx .dl-br { flex: 0 1000 auto; min-width: 3.2em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--sub); font-size: 12px; }
.nx .dl-mk { margin-left: auto; flex: none; display: flex; align-items: center; gap: 5px; padding-left: 3px; }
.nx .dl-mk .gl { width: 12px; height: 12px; }
.nx .dl-mk .zz { opacity: .6; }
.nx .dl-mk .up { color: var(--sprout); }
.nx .dl-th { font-size: 11.5px; font-weight: 700; line-height: 1; width: 9px; text-align: center; color: var(--sub); }
.nx .dl-th.waiting { color: var(--warn); }
.nx .dl-th.failed { color: var(--bad); }
.nx .dl-th.unread { color: var(--fg); font-size: 15px; }
.nx .dl-st { flex: none; height: 26px; display: flex; align-items: center; gap: 4px; color: var(--sub); font-size: 11.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.nx .dl-st.new { color: var(--fg); }
.nx .dl-list .grp:first-child { padding-top: 6px; }
@container dl (max-width: 210px) {
  .nx .dl-order button { display: none; }
  .nx .dl-order select { display: block; }
  .nx .dl-list { --step: 7px; }
  .nx .dl-st .of-day { display: none; }
  .nx .dl-row.dl-far, .nx .dl-row.dl-far .dl-main { height: 38px; }
  .nx .dl-row.dl-far .dl-main { display: grid; grid-template: 18px 14px / minmax(0, 1fr) auto auto; align-content: center; column-gap: 5px; }
  .nx .dl-row.dl-far .dl-ti { line-height: 18px; }
  .nx .dl-row.dl-far .dl-br { grid-area: 2 / 1 / 3 / -1; min-width: 0; font-size: 11px; line-height: 14px; }
  .nx .dl-row.dl-far .dl-st { height: 18px; }
}
`;

const ORDERS: { id: Ui["order"]; label: string; tip: string }[] = [
  { id: "tree", label: "Дерево", tip: "Дерево ответственностей" },
  { id: "activity", label: "Активность", tip: "Сначала узлы, чьи треды работали последними" },
  { id: "changed", label: "Изменения", tip: "Сначала узлы, чьи карточки менялись последними" },
];

const THREAD: Partial<Record<Activity["state"], [string, string]>> = {
  waiting: ["?", "ждёт твоего ответа"],
  working: ["↻", "работает"],
  failed: ["✕", "сбой"],
};
const BROKEN: [string, string] = ["✕", "сбой, фоновая работа ещё идёт"];

const scrolls: Record<Ui["order"], number> = { tree: 0, activity: 0, changed: 0 };

function scroller(list: HTMLElement) {
  for (let box: HTMLElement | null = list; box; box = box.parentElement)
    if (box.scrollHeight > box.clientHeight && getComputedStyle(box).overflowY === "auto")
      return box;
  return list;
}

const tip = (node: Node, act: Activity | null, now: number, branch: string[] = []) =>
  [
    `${node.title}${node.sprout ? " — росток, ждёт твоего «Оставить»" : node.level ? ` — ${node.level}` : ""}`,
    ...(branch.length ? [`Ветка: ${branch.toReversed().join(" › ")}`] : []),
    ...(node.rhythm != null ? [`Ритм: ${rhythmName(node.rhythm)}`] : []),
    activityWords(act, now),
    changedWords(node, now),
  ].join("\n");

export function DutyList({
  ix,
  ui,
  setUi,
  selected,
  threads,
  go,
}: {
  ix: Index;
  ui: Ui;
  setUi(next: Ui): void;
  selected: string | null;
  threads: Threads;
  go(path: string): void;
}) {
  const now = ix.now;
  const list = useRef<HTMLDivElement>(null);
  const moved = useRef(true);
  useLayoutEffect(() => {
    moved.current = true;
  }, [selected, ui.order]);
  useLayoutEffect(() => {
    const box = list.current;
    if (!moved.current || !box) return;
    const open = selected && ui.order === "tree" ? unfolded(ix, ui.flipped, selected) : ui.flipped;
    if (open !== ui.flipped) return setUi({ ...ui, flipped: open });
    moved.current = false;
    scroller(box).scrollTop = scrolls[ui.order];
    box.querySelector(".sel")?.scrollIntoView({ block: "nearest" });
  });

  const reorder = (order: Ui["order"]) => {
    // eslint-disable-next-line react-hooks/immutability -- runs when the order is switched, not during render, and keeps the scroll between mounts
    if (list.current) scrolls[ui.order] = scroller(list.current).scrollTop;
    setUi({ ...ui, order });
  };

  const marks = (node: Node, act: Activity | null, focus: boolean, sproutInside = false) => {
    const broken = act?.state === "working" && act.failed;
    const mark =
      act &&
      (broken
        ? BROKEN
        : (THREAD[act.state] ?? ("unread" in act && act.unread ? ["•", "не прочитано"] : null)));
    return (
      <span className="dl-mk">
        {focus && (
          <span className="fxm" title="В фокусе">
            ◎
          </span>
        )}
        {(node.sprout || sproutInside) && (
          <span className="up" title={node.sprout ? "Росток" : "Внутри росток"}>
            {I.sprout}
          </span>
        )}
        {node.level === "спит" && !node.sprout && (
          <span className="zz" title="Спит">
            {I.moon}
          </span>
        )}
        {mark && (
          <span
            className={`dl-th ${broken ? "failed" : act.state === "waiting" || act.state === "failed" ? act.state : mark[0] === "•" ? "unread" : ""}`}
            title={mark[1]}
          >
            {mark[0]}
          </span>
        )}
      </span>
    );
  };
  const time = (node: Node, act: Activity | null, grouped: boolean) => {
    const at =
      ui.order === "changed" ? (node.changedAt ?? null) : act && "at" in act ? act.at : null;
    if (at !== null) {
      const { day, time } = stamp(at, now, grouped);
      const fresh = ui.order !== "changed" && act && "unread" in act && act.unread ? " new" : "";
      return [
        <span key="day" className={`dl-st${fresh}`}>
          {day ?? time}
          {day && grouped && <span className="of-day">{time}</span>}
        </span>,
        day && !grouped && (
          <span key="time" className={`dl-st${fresh}`}>
            {time}
          </span>
        ),
      ];
    }
    const word =
      ui.order === "changed"
        ? "нет данных"
        : act?.state === "waiting" || act?.state === "working"
          ? "сейчас"
          : act?.state === "none"
            ? "нет треда"
            : act?.state === "unknown"
              ? "нет данных"
              : "";
    return [word && <span className="dl-st">{word}</span>, null];
  };
  const classes = (node: Node) =>
    `dl-row${node.parentKey ? "" : " top"}${node.level === "спит" ? " sleep" : ""}${node.sprout ? " sprout" : ""}${selected === node.key ? " sel" : ""}`;

  const treeRow = (row: DutyRow) => {
    const act = activity(row.node, threads);
    const [day, timeOfDay] = time(row.node, act, false);
    return (
      <button
        key={row.id}
        type="button"
        className={classes(row.node)}
        style={{ "--d": row.depth } as CSSProperties}
        title={tip(row.node, act, now)}
        onClick={() => {
          if (row.hasKids && !row.open) setUi({ ...ui, flipped: flip(ui.flipped, row.id) });
          go(`n/${row.node.key}`);
        }}
      >
        {row.depth > 0 && <i className="dl-gd" />}
        <span className="dl-main">
          <span className="dl-ti">{row.title}</span>
          {row.hasKids && (
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus -- sits in the row button, which cannot hold a second focusable control
            <span
              className="dl-tw"
              role="button"
              aria-expanded={row.open}
              aria-label={row.open ? "Свернуть" : "Развернуть"}
              onClick={(event) => {
                event.stopPropagation();
                setUi({ ...ui, flipped: flip(ui.flipped, row.id) });
              }}
            >
              {I.chev}
            </span>
          )}
          {marks(row.node, act, row.focus, row.sproutInside)}
          {day}
        </span>
        {timeOfDay}
      </button>
    );
  };

  let body: ReactNode;
  const empty = (
    <p className="empty">
      {ui.query.trim() ? "Ничего не нашлось." : "Здесь всё спокойно: вопросов, бед и ростков нет."}
    </p>
  );
  if (ui.order === "tree") {
    const rows = dutyRows(ix, ui);
    body = rows.length ? rows.map(treeRow) : empty;
  } else if (ui.order === "activity" && threads.status !== "ready") {
    body = (
      <p className="empty">
        {threads.status === "loading"
          ? "Читаю треды…"
          : "Не получилось прочитать треды BB: их активность неизвестна."}
      </p>
    );
  } else {
    const groups = chronology(ix, ui, ui.order, threads, now);
    body = groups.length
      ? groups.map((group) => (
          <section key={group.id} aria-label={group.title}>
            <div className="grp">
              {group.title}
              <span>{group.rows.length}</span>
            </div>
            {group.rows.map((row) => (
              <button
                key={row.node.key}
                type="button"
                className={`${classes(row.node)}${row.branch.length ? " dl-far" : ""}`}
                title={tip(row.node, row.activity, now, row.branch)}
                onClick={() => go(`n/${row.node.key}`)}
              >
                <span className="dl-main">
                  <span className="dl-ti">{row.node.title}</span>
                  {row.branch.length > 0 && <span className="dl-br">{row.branch.join(" ‹ ")}</span>}
                  {marks(row.node, row.activity, row.focus)}
                  {time(row.node, row.activity, true)[0]}
                </span>
              </button>
            ))}
          </section>
        ))
      : empty;
  }

  return (
    <div className="dl">
      <style>{CSS}</style>
      <div className="dl-order" role="group" aria-label="Порядок списка">
        {ORDERS.map((order) => (
          <button
            key={order.id}
            type="button"
            aria-pressed={ui.order === order.id}
            title={order.tip}
            onClick={() => reorder(order.id)}
          >
            {order.label}
          </button>
        ))}
        <select
          aria-label="Порядок списка"
          value={ui.order}
          onChange={(event) => reorder(ORDERS.find((order) => order.id === event.target.value)!.id)}
        >
          {ORDERS.map((order) => (
            <option key={order.id} value={order.id}>
              {order.label}
            </option>
          ))}
        </select>
      </div>
      <div ref={list} className={`list dl-list${ui.order === "tree" ? " dl-tree" : ""}`}>
        {body}
      </div>
    </div>
  );
}

/** The card's «Активность»: what the thread last did and when the card last changed, each with its exact moment. */
export function DutyTimes({ node, threads, now }: { node: Node; threads: Threads; now: number }) {
  return (
    <div className="k-sec">
      <h4>Активность</h4>
      <p>{activityWords(activity(node, threads), now)}</p>
      <p>{changedWords(node, now)}</p>
    </div>
  );
}
