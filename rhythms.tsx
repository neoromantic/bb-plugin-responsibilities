import type { ReactNode } from "react";
import { DAY } from "./board";
import {
  dueTicks,
  looksPerDay,
  MARKS,
  rhythmRows,
  shortDay,
  startOfDay,
  watch,
  weekDay,
  type Index,
  type Mark,
  type RhythmRow,
  type Ui,
} from "./nodes";
import { DutyGlyph, Head, Twist, type Actions } from "./screen";

const AHEAD = 7;
const WIDE = { back: 42, pitch: 8, side: "sw" };
const NARROW = { back: 21, pitch: 6, side: "sn" };
type Scale = typeof WIDE;

const ORDER: Mark["kind"][] = ["run", "unfinished", "same", "now", "asked", "going"];
const RING = { stroke: "var(--bg)", strokeWidth: 2, paintOrder: "stroke" } as const;

function shape(kind: Mark["kind"], x: number, y: number) {
  if (kind === "now" || kind === "going")
    return (
      <circle
        cx={x}
        cy={y}
        r="4"
        fill="var(--look)"
        opacity={kind === "going" ? 0.5 : undefined}
        {...RING}
      />
    );
  if (kind === "same")
    return (
      <>
        <circle cx={x} cy={y} r="5" fill="var(--bg)" />
        <circle cx={x} cy={y} r="3" fill="var(--bg)" stroke="var(--look)" strokeWidth="2" />
      </>
    );
  if (kind === "asked")
    return (
      <path
        d={`M${x} ${y - 5}L${x + 5} ${y + 4}H${x - 5}Z`}
        fill="var(--ask)"
        strokeLinejoin="round"
        {...RING}
      />
    );
  if (kind === "unfinished")
    return (
      <path
        d={`M${x - 3.5} ${y - 3.5}l7 7M${x + 3.5} ${y - 3.5}l-7 7`}
        stroke="var(--sub)"
        strokeWidth="2"
        strokeLinecap="round"
      />
    );
  return (
    <>
      <circle cx={x} cy={y} r="5" fill="transparent" />
      <circle cx={x} cy={y} r="2" fill="var(--sub)" />
    </>
  );
}

const frame = (ix: Index, { back, pitch }: Scale) => {
  const from = startOfDay(ix.now) - back * DAY;
  return {
    from,
    to: from + (back + AHEAD + 1) * DAY,
    width: (back + AHEAD + 1) * pitch,
    x: (at: number) => Math.round(((at - from) / DAY) * pitch * 10) / 10,
  };
};

function Dates({ ix, scale }: { ix: Index; scale: Scale }) {
  const { from, width } = frame(ix, scale);
  const step = scale.pitch < 7 ? 14 : 7;
  const labels = Array.from(
    { length: Math.floor(scale.back / step) + 1 },
    (_, index) => scale.back - index * step,
  );
  return (
    <svg
      className={`strip ${scale.side}`}
      width={width}
      height="28"
      viewBox={`0 0 ${width} 28`}
      aria-hidden="true"
    >
      {watch(ix.board, from, ix.now).gaps[0]?.from === from && (
        <text x="3" y="9" fontSize="10.5">
          нет наблюдений
        </text>
      )}
      {labels.map((day) => (
        <text key={day} x={day * scale.pitch + 3} y="22">
          {day === scale.back ? "сегодня" : shortDay(from + day * DAY + DAY / 2)}
        </text>
      ))}
    </svg>
  );
}

function Strip({ ix, row, scale }: { ix: Index; row: RhythmRow; scale: Scale }) {
  const { from, to, width, x } = frame(ix, scale);
  const { gaps, seen } = watch(ix.board, from, ix.now);
  const ticks = dueTicks(row, from, to, ix.now);
  const weeks = Array.from(
    { length: (scale.back + AHEAD) / 7 + 1 },
    (_, index) => index * 7 * scale.pitch,
  ).filter((at) => at !== scale.back * scale.pitch);
  const tick = (at: number, end = 25) => `M${x(at)} 18V${end}`;
  return (
    <svg
      className={`strip ${scale.side}`}
      width={width}
      height="30"
      viewBox={`0 0 ${width} 30`}
      fill="none"
      aria-hidden="true"
    >
      {gaps.map((gap) => (
        <rect
          key={gap.from}
          className="gap"
          x={x(gap.from)}
          y="3"
          width={x(gap.to) - x(gap.from)}
          height="24"
          rx="2"
        >
          <title>{`Нет наблюдений · ${shortDay(gap.from)} – ${shortDay(gap.to)}`}</title>
        </rect>
      ))}
      <path className="wk" d={weeks.map((at) => `M${at + 0.5} 2V28`).join("")} />
      <path className="ax" d={seen.map((part) => `M${x(part.from)} 17.5H${x(part.to)}`).join("")} />
      {row.grid?.ahead && <path className="ax f" d={`M${x(ix.now)} 17.5H${width}`} />}
      <path className="now" d={`M${scale.back * scale.pitch + 0.5} 0V30`} />
      {ticks.past.length > 0 && (
        <path className="tk" d={ticks.past.map((at) => tick(at)).join("")} />
      )}
      {ticks.ahead.length > 0 && (
        <path className="tk f" d={ticks.ahead.map((at) => tick(at)).join("")} />
      )}
      {ticks.next !== null && (
        <g>
          <title>{`Ближайший срок · ${weekDay(ticks.next)}`}</title>
          <rect x={x(ticks.next) - 5} y="16" width="10" height="13" fill="transparent" />
          <path className="tk nx" d={tick(ticks.next, 27)} />
        </g>
      )}
      {row.marks
        .filter((mark) => mark.at >= from && mark.at <= to)
        .toSorted((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
        .map((mark) => (
          <g key={`${mark.kind}${mark.at}`} className={`m ${mark.kind}`}>
            <title>{`${MARKS[mark.kind]} · ${weekDay(mark.at)}`}</title>
            {shape(mark.kind, x(mark.at), 10)}
          </g>
        ))}
    </svg>
  );
}

const swatch = (body: ReactNode) => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
    {body}
  </svg>
);
const words = (wide: string, narrow: string) => (
  <>
    <span className="wd">{wide}</span>
    <span className="nr">{narrow}</span>
  </>
);
const LABELS: [RhythmRow["by"], string, string][] = [
  ["owner", "подтверждён тобой", "твой"],
  ["delegated", "выбран по поручению", "по поручению"],
];
const DUE = <path className="tk" d="M6 2V10" />;
const GAP = <rect className="gap" y="1" width="12" height="10" rx="2" />;
const SIGNS: [ReactNode, string, string][] = [
  [shape("now", 6, 6), "взгляд: обновил «Сейчас»", "взгляд"],
  [shape("same", 6, 6), "взгляд: карточка не менялась", "карточка та же"],
  [shape("asked", 6, 6), "взгляд: спросил тебя", "вопрос тебе"],
  [shape("unfinished", 6, 6), "взгляд не завершён", "не завершён"],
  [shape("run", 6, 6), "другой ход — причина плагину не видна", "другой ход"],
  [DUE, "срок по ритму", "срок"],
  [GAP, "нет наблюдений", "нет наблюдений"],
];

/** «Ритмы»: the whole tree of responsibilities with each rhythm, the looks that took place and the next due. */
export function RhythmsPage({
  ix,
  ui,
  setUi,
  actions,
}: {
  ix: Index;
  ui: Ui;
  setUi(next: Ui): void;
  actions: Actions;
}) {
  const rows = rhythmRows(ix, ui);
  return (
    <>
      <Head
        crumb="Ответственности"
        title={
          <>
            Ритмы
            <small>
              <span className="wd">по выбранным ритмам </span>≈ {looksPerDay(ix)} в день
            </small>
          </>
        }
      />
      <div className="c-body ry">
        {!ix.board.looksOn && (
          <p className="ry-off">Взгляды выключены: ритмы выбраны, но никого не будят.</p>
        )}
        <div className="ry-lg">
          <div>
            {LABELS.map(([by, wide, narrow]) => (
              <span key={by}>
                <span className={`chip ${by}`}>неделя</span>
                {words(wide, narrow)}
              </span>
            ))}
          </div>
          <div>
            {SIGNS.map(([sign, wide, narrow]) => (
              <span key={wide}>
                {swatch(sign)}
                {words(wide, narrow)}
              </span>
            ))}
          </div>
        </div>
        <div className="ry-tbl">
          <div className="rr hd">
            <span>Узел</span>
            <span>Ритм</span>
            <Dates ix={ix} scale={WIDE} />
            <Dates ix={ix} scale={NARROW} />
            <span className="last">Последний взгляд</span>
            <span className="next">Следующий</span>
          </div>
          {rows.length === 0 && <p className="empty">Ответственностей пока нет.</p>}
          {rows.map((row) => (
            <button
              key={row.id}
              type="button"
              className={`row rr${row.node.parentKey ? "" : " top"}${row.node.level === "спит" ? " sleep" : ""}${row.node.sprout ? " sprout" : ""}${row.open ? " open" : ""}`}
              onClick={() => actions.go(`n/${row.node.key}`)}
            >
              <span className="nd" style={{ paddingLeft: row.depth * 13 }}>
                <Twist id={row.id} hasKids={row.hasKids} open={row.open} ui={ui} setUi={setUi} />
                <DutyGlyph node={row.node} />
                <span className="ti">{row.title}</span>
              </span>
              <span className={`chip ${row.by}${row.off ? " off" : ""}`}>
                <span className="cf">{row.label.full}</span>
                <span className="cm">{row.label.mid}</span>
              </span>
              <Strip ix={ix} row={row} scale={WIDE} />
              <Strip ix={ix} row={row} scale={NARROW} />
              {row.last ? (
                <span className="last">
                  {row.last.day}
                  {row.last.result && ` · ${row.last.result}`}
                  {row.last.now && <em> — {row.last.now}</em>}
                </span>
              ) : (
                <span className="last none">—</span>
              )}
              <span className={`next${row.next.why ? " why" : ""}`}>{row.next.text}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
