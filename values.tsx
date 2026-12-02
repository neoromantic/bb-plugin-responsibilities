import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  counted,
  days,
  plural,
  type Board,
  type Dispute,
  type Influence,
  type Node,
  type ValueEvent,
} from "./board";
import {
  activity,
  ago,
  daysAgo,
  localDay,
  EVENT_WORD,
  eventWho,
  Index,
  lanes,
  levers,
  linkSentence,
  measureLine,
  sheet,
  till,
  trial,
  unnamed,
  when,
} from "./nodes";
import {
  Chip,
  Conversation,
  Failure,
  Glyph,
  Head,
  I,
  LevelSection,
  NoteLink,
  stateColor,
  StateBar,
  useRun,
  ValueGlyph,
  type Actions,
  type Chat,
} from "./screen";

const said = (quote: string) => (quote.startsWith("«") ? quote : `«${quote}»`);

type Today = NonNullable<NonNullable<Board["reviews"]>["today"]>;

/** The day's review from «Жизнь целиком»: what matters today (up to three, the focus of the day) and how the values of the day are. */
export function ReviewCard({ ix, today, actions }: { ix: Index; today: Today; actions: Actions }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [other, setOther] = useState<string | null>(null);
  const [states, setStates] = useState<ReadonlyMap<string, number>>(
    () =>
      new Map(
        today.toAssess.flatMap((row) => (row.prefill ? [[row.key, row.prefill.s] as const] : [])),
      ),
  );
  const { busy, error, run } = useRun();
  if (today.done) {
    const chosen = ix.board.focus
      .filter((focus) => focus.by === "review:day")
      .map((focus) => ix.title(focus.key));
    return (
      <div className="done">
        <span className="ok">✓</span>
        <span>
          <b>Обзор дня:</b> пройден
          {chosen.length ? `; сегодня в фокусе — ${chosen.join(", ")}` : ""}
        </span>
        <button
          type="button"
          className="link"
          disabled={busy}
          onClick={() => run(actions.reviewUndo)}
        >
          Отменить
        </button>
        <Failure error={error} />
      </div>
    );
  }
  const offered = new Set(today.focusCandidates.map((candidate) => candidate.key));
  const query = other?.trim().toLowerCase() ?? "";
  const found = query
    ? ix.board.nodes
        .filter(
          (node) =>
            node.kind !== "limit" &&
            node.key !== ix.root &&
            !picked.has(node.key) &&
            node.title.toLowerCase().includes(query),
        )
        .slice(0, 6)
    : [];
  const pick = (key: string) => {
    const next = new Set(picked);
    if (!next.delete(key) && next.size < 3) next.add(key);
    setPicked(next);
  };
  return (
    <article className="ask rev">
      <div className="ask-meta">
        <span>Жизнь целиком · обзор дня</span>
        <span className="due you">минута</span>
      </div>
      <h3>Что тебе сегодня важнее?</h3>
      <p className="ctx">До трёх: ценность, проект или человек. Это фокус на сегодня.</p>
      <div className="rpick">
        {[
          ...today.focusCandidates,
          ...[...picked].filter((key) => !offered.has(key)).map((key) => ({ key, why: null })),
        ].map((candidate) => {
          const node = ix.node(candidate.key);
          return (
            <button
              key={candidate.key}
              type="button"
              className={`tag2${picked.has(candidate.key) ? " on" : ""}`}
              aria-pressed={picked.has(candidate.key)}
              title={candidate.why ?? undefined}
              onClick={() => pick(candidate.key)}
            >
              {node && <Glyph node={node} />}
              {ix.title(candidate.key)}
            </button>
          );
        })}
        {other === null ? (
          <button
            type="button"
            className="tag2 plain"
            style={{ cursor: "pointer" }}
            onClick={() => setOther("")}
          >
            Другое…
          </button>
        ) : (
          <input
            className="search"
            style={{ flex: "0 1 220px", height: 26 }}
            autoFocus
            value={other}
            onChange={(event) => setOther(event.target.value)}
            placeholder="Ценность, проект, человек"
            aria-label="Найти узел"
            onKeyDown={(event) => event.key === "Escape" && setOther(null)}
          />
        )}
      </div>
      {found.length > 0 && (
        <div className="rpick" style={{ marginTop: 6 }}>
          {found.map((node) => (
            <button
              key={node.key}
              type="button"
              className="tag2"
              disabled={picked.size >= 3}
              onClick={() => {
                pick(node.key);
                setOther(null);
              }}
            >
              <Glyph node={node} />
              {node.title}
            </button>
          ))}
        </div>
      )}
      {today.toAssess.length > 0 && <h3 style={{ marginTop: 16 }}>Как сейчас?</h3>}
      {today.toAssess.map((row) => (
        <div key={row.key} className="rrow">
          <span className="rn">
            {ix.title(row.key)}
            {row.prefill && <small>{row.prefill.text}. Верно?</small>}
          </span>
          <span className="try">
            {ix.board.arithmetic.states.map((word, index) => (
              <button
                key={word}
                type="button"
                className={states.get(row.key) === index - 2 ? "on" : ""}
                onClick={() => setStates(new Map(states).set(row.key, index - 2))}
              >
                {word}
              </button>
            ))}
          </span>
        </div>
      ))}
      <div className="ask-foot" style={{ justifyContent: "flex-end" }}>
        <button
          type="button"
          className="btn pri"
          disabled={busy || (!picked.size && !states.size)}
          onClick={() => run(() => actions.review([...picked], [...states]))}
        >
          Готово
        </button>
      </div>
      <p className="note">
        Оценки лягут на схему. У недели, месяца, квартала и года свои обзоры, длиннее.
      </p>
      <Failure error={error} />
    </article>
  );
}

/** The card's «Фокус»: raised attention for a while, or ordinary attention with a way to raise it for a week. */
export function FocusSection({ ix, node, actions }: { ix: Index; node: Node; actions: Actions }) {
  const { busy, error, run } = useRun();
  const focus = ix.focus(node.key);
  return (
    <div className="k-sec">
      <h4>Фокус{focus && <span>{till(focus.till, ix.now)}</span>}</h4>
      {focus ? (
        <>
          <div className="fxrow">
            <span>◎ В фокусе: {focus.reason ?? ix.who(focus.by)}.</span>
            <button
              type="button"
              className="btn sm"
              disabled={busy}
              onClick={() => run(() => actions.focus(node.key, false))}
            >
              Снять
            </button>
          </div>
          <p className="hint">
            Просыпается чаще, вопросы идут первыми, при равных доводах перевешивает. Принципы
            сильнее фокуса.
          </p>
        </>
      ) : (
        <div className="fxrow">
          <span className="via">Обычное внимание.</span>
          <button
            type="button"
            className="btn sm"
            disabled={busy}
            onClick={() => run(() => actions.focus(node.key, true))}
          >
            ◎ Взять в фокус
          </button>
        </div>
      )}
      <Failure error={error} />
    </div>
  );
}

const KIND_WORD = {
  value: "ценность",
  goal: "цель",
  limit: "ограничение",
  responsibility: "ответственность",
} as const;
const capital = (text: string) => text.replace(/^./, (first) => first.toUpperCase());
const times = (factor: number) =>
  `×${Math.abs(factor - 1 / 3) < 1e-6 ? "⅓" : Math.round(factor * 100) / 100}`;

function Pips({ ix, link, actions }: { ix: Index; link: Influence; actions: Actions }) {
  const { busy, error, run } = useRun();
  const word = ix.strengthWord(link.strength);
  return (
    <span
      className={`pips w${link.strength}`}
      title={
        link.strength
          ? `${word} ${times(ix.factor(link.strength))}`
          : `${word} — нажми на полоску, чтобы назвать`
      }
    >
      {[1, 2, 3].map((n) => (
        <button
          key={n}
          type="button"
          className={n <= link.strength ? "on" : ""}
          disabled={busy}
          aria-label={ix.strengthWord(n)}
          onClick={() => run(() => actions.setStrength(link.id, link.strength === n ? 0 : n))}
        />
      ))}
      {error && <span className="via"> не получилось</span>}
    </span>
  );
}

type View = "scheme" | "links" | "disputes";

export function LifePage({
  ix,
  view,
  actions,
  selected,
  onSelect,
  onCard,
}: {
  ix: Index;
  view: View;
  actions: Actions;
  selected: string | null;
  onSelect(key: string | null): void;
  onCard(): void;
}) {
  const open = ix.board.disputes.filter((dispute) => !dispute.principle).length;
  const reviewed = ix.board.reviews?.today?.done;
  const tabs = (
    <div className="seg gv" role="tablist">
      {(
        [
          ["scheme", "Схема"],
          ["links", "Связи"],
          ["disputes", "Споры"],
        ] as const
      ).map(([id, title]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={view === id}
          className={view === id ? "on" : ""}
          onClick={() => actions.go(id === "scheme" ? "life" : `life/${id}`)}
        >
          {title}
          {id === "disputes" && open > 0 && <span className="cnt">{open}</span>}
        </button>
      ))}
    </div>
  );
  return (
    <>
      <Head crumb="Ценности" title={<>{I.life}Жизнь целиком</>} onCard={onCard}>
        <button type="button" className="btn" onClick={() => actions.go("")}>
          {reviewed ? "✓ Обзор дня" : "Обзор дня"}
        </button>
        {ix.root && <GuideButton k={ix.root} actions={actions} />}
      </Head>
      <div className="c-body">
        {view === "scheme" ? (
          <div className="col map full">
            <div className="maptop">
              {tabs}
              {ix.board.focus.length > 0 && <span className="fl">В фокусе</span>}
              {ix.board.focus.map((focus) => (
                <button
                  key={focus.key}
                  type="button"
                  className="fxc"
                  title={focus.reason ?? `взял в фокус: ${ix.who(focus.by)}`}
                  onClick={() =>
                    actions.go(
                      `${ix.node(focus.key)?.kind === "responsibility" ? "n" : "v"}/${focus.key}`,
                    )
                  }
                >
                  ◎ {ix.title(focus.key)}
                  <small>{till(focus.till, ix.now)}</small>
                </button>
              ))}
            </div>
            <Scheme ix={ix} actions={actions} selected={selected} onSelect={onSelect} />
          </div>
        ) : (
          <div className="col map">
            <div className="maptop">{tabs}</div>
            {view === "links" ? (
              <Links ix={ix} actions={actions} />
            ) : (
              <Disputes ix={ix} actions={actions} />
            )}
          </div>
        )}
      </div>
    </>
  );
}

function GuideButton({
  k,
  actions,
  label = "Проработать",
  className = "btn pri",
  split = false,
}: {
  k: string;
  actions: Actions;
  label?: string;
  className?: string;
  split?: boolean;
}) {
  const { busy, error, run } = useRun();
  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      title={error ? `Не получилось: ${error}` : undefined}
      onClick={() => run(() => actions.guide({ key: k, split }))}
    >
      {busy ? "Запускаю…" : label}
    </button>
  );
}

const ZOOM = { min: 0.5, max: 1.4, step: 0.12 };

function Scheme({
  ix,
  actions,
  selected,
  onSelect,
}: {
  ix: Index;
  actions: Actions;
  selected: string | null;
  onSelect(key: string | null): void;
}) {
  const [moved, setMoved] = useState<ReadonlyMap<string, { x: number; y: number }>>(new Map());
  const [hover, setHover] = useState<string | null>(null);
  const [tried, setTried] = useState<{ key: string; s: number } | null>(null);
  const [zoom, setZoom] = useState<number | "fit" | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);
  useLayoutEffect(() => {
    const element = wrap.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => setTried(null), [selected]);
  const page = sheet(ix, new Map([...Object.entries(ix.board.layout), ...moved]));
  const fit = width ? Math.min(1, (width - 22) / page.width) : 1;
  const scale = zoom === "fit" ? fit : (zoom ?? Math.max(fit, 0.82));
  const shift = tried ? trial(ix, tried.key, tried.s) : new Map<string, number>();
  const focus = hover ?? selected;
  const stateOf = (node: Node) => (tried?.key === node.key ? tried.s : node.assessment?.s);
  const badge = (key: string) => {
    const d = shift.get(key);
    return d ? (
      <span
        className={`shb ${d > 0 ? "pos" : "neg"}`}
        title={`Примерка: ${d > 0 ? "поднимется" : "просядет"}`}
      >
        {(d > 0 ? "▲" : "▼").repeat(Math.abs(d) >= 2 ? 2 : 1)}
      </span>
    ) : null;
  };
  const tap = (key: string) => {
    if (dragged.current) return;
    if (selected !== key) onSelect(key);
    else actions.go(`v/${key}`);
  };
  const down = (event: ReactPointerEvent, key: string | null) => {
    if (event.button) return;
    const element = wrap.current!;
    const start = {
      x: event.clientX,
      y: event.clientY,
      left: element.scrollLeft,
      top: element.scrollTop,
    };
    const block = key ? page.blocks.find((one) => one.node.key === key) : undefined;
    dragged.current = false;
    let place: { x: number; y: number } | null = null;
    const move = (next: PointerEvent) => {
      const dx = next.clientX - start.x;
      const dy = next.clientY - start.y;
      if (!dragged.current && Math.hypot(dx, dy) < 5) return;
      dragged.current = true;
      if (block) {
        const at = {
          x: Math.round(Math.max(0, block.x + dx / scale)),
          y: Math.round(Math.max(0, block.y + dy / scale)),
        };
        place = at;
        setMoved((old) => new Map(old).set(block.node.key, at));
      } else {
        element.scrollLeft = start.left - dx;
        element.scrollTop = start.top - dy;
      }
    };
    const up = () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      if (block && place) void actions.place(block.node.key, place.x, place.y).catch(() => {});
      setTimeout(() => (dragged.current = false), 0);
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
  };
  return (
    <>
      <div className="dgbox">
        <div className="dgw" ref={wrap} onPointerDown={(event) => down(event, null)}>
          <div className="dgs" style={{ width: page.width * scale, height: page.height * scale }}>
            <div
              className="dg"
              style={{ width: page.width, height: page.height, transform: `scale(${scale})` }}
              onClick={(event) => {
                if (event.target === event.currentTarget && !dragged.current) {
                  onSelect(null);
                  setTried(null);
                }
              }}
            >
              <svg className="dge" width={page.width} height={page.height} aria-hidden="true">
                <defs>
                  {(
                    [
                      ["p", "var(--up)"],
                      ["n", "var(--bad)"],
                      ["z", "var(--sub)"],
                    ] as const
                  ).map(([tone, colour]) => (
                    <marker
                      key={tone}
                      id={`nx-m${tone}`}
                      viewBox="0 0 9 9"
                      markerWidth="8"
                      markerHeight="8"
                      refX="1"
                      refY="4.5"
                      orient="auto"
                      markerUnits="userSpaceOnUse"
                    >
                      <path d="M0 1 8.4 4.5 0 8Z" style={{ fill: colour }} />
                    </marker>
                  ))}
                </defs>
                {page.edges.map((edge) => {
                  const off = focus !== null && !edge.keys.includes(focus);
                  return (
                    <Fragment key={edge.id}>
                      <path
                        className={`de t${edge.tone}${off ? " off" : ""}`}
                        d={edge.d}
                        strokeWidth={[1.4, 1.1, 2, 3.4][edge.strength]}
                        strokeDasharray={edge.strength ? undefined : "4 4"}
                        markerEnd={`url(#nx-m${edge.tone})`}
                      >
                        <title>{edge.tip}</title>
                      </path>
                      {edge.tone !== "z" && edge.strength > 0 && (
                        <path
                          className={`df${off ? " off" : ""}`}
                          d={edge.d}
                          strokeWidth={[0, 1.1, 1.6, 2.4][edge.strength]}
                        />
                      )}
                      {edge.loop && (
                        <text className="lp" x={edge.loop.x} y={edge.loop.y}>
                          <title>Влияют друг на друга: петля, усиливает сама себя</title>↻ петля
                        </text>
                      )}
                    </Fragment>
                  );
                })}
              </svg>
              {page.blocks.map(({ node, x, y, h, chips, rest }) => {
                const limit = node.kind === "limit";
                const sleep = !limit && node.level === "спит";
                const s = stateOf(node);
                const pressure = ix.pressure(node.key);
                const touched = ix.lastTouch(node.key);
                const focused = Boolean(ix.focus(node.key));
                const tip = limit
                  ? `${node.title} — ограничение: действует всегда`
                  : `${node.title} — ${node.assessment ? `${ix.word(node.assessment.s)} (${ix.who(node.assessment.by)}, ${when(node.assessment.at, ix.now)})` : "нет оценки"} · уровень «${node.level ?? "спит"}» · ${touched ? `обращались: ${touched}` : "к ней ещё не обращались"}`;
                return (
                  <div
                    key={node.key}
                    role="button"
                    tabIndex={0}
                    className={`dn${limit ? " lim" : ""}${sleep ? " zz" : ""}${s != null && !limit ? " st" : ""}${selected === node.key ? " sel" : ""}${focused ? " fx" : ""}${tried?.key === node.key ? " tr" : ""}`}
                    style={{
                      left: x,
                      top: y,
                      height: h,
                      ...(s != null ? { ["--stc" as string]: stateColor(s) } : {}),
                    }}
                    title={tip}
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      down(event, node.key);
                    }}
                    onPointerEnter={() => setHover(node.key)}
                    onPointerLeave={() => setHover(null)}
                    onClick={(event) => {
                      event.stopPropagation();
                      tap(node.key);
                    }}
                    onKeyDown={(event) => event.key === "Enter" && tap(node.key)}
                  >
                    <div className="d1">
                      <ValueGlyph node={node} s={s} />
                      <b>{node.title}</b>
                      {focused && <span className="fxm">◎</span>}
                      {badge(node.key) ??
                        ((pressure.down > 0 || pressure.up > 0) && (
                          <span className="prs" title="Сколько связей сейчас роняют и поднимают её">
                            {pressure.down > 0 && <i className="pd">▼{pressure.down}</i>}
                            {pressure.up > 0 && <i className="pu">▲{pressure.up}</i>}
                          </span>
                        ))}
                    </div>
                    <div className="d2">
                      {limit ? (
                        <span>ограничение</span>
                      ) : s == null ? (
                        <span>
                          {sleep ? "спит" : "нет оценки"}
                          {!chips.length && rest.length ? ` · внутри ${rest.length}` : ""}
                        </span>
                      ) : (
                        <>
                          <StateBar s={s} />
                          <span>
                            {ix.word(s)}
                            {node.stale && tried?.key !== node.key ? " · давно" : ""}
                          </span>
                        </>
                      )}
                      {touched && (
                        <span className="ag" title="Когда к ней обращались">
                          {touched}
                        </span>
                      )}
                    </div>
                    {(chips.length > 0 || (s != null && rest.length > 0)) && (
                      <div className="dk">
                        {chips.map((chip) => {
                          const cs = stateOf(chip);
                          return (
                            <button
                              key={chip.key}
                              type="button"
                              className={`kc${selected === chip.key ? " sel" : ""}${ix.focus(chip.key) ? " fx" : ""}`}
                              title={`${chip.title} — ${chip.assessment ? ix.word(chip.assessment.s) : "нет оценки"}${chip.inside.length > 1 ? ` · лежит ещё в: ${chip.inside.slice(1).map(ix.title).join(", ")}` : ""}`}
                              onPointerEnter={() => setHover(chip.key)}
                              onPointerLeave={() => setHover(node.key)}
                              onClick={(event) => {
                                event.stopPropagation();
                                tap(chip.key);
                              }}
                            >
                              <i
                                style={
                                  cs == null
                                    ? undefined
                                    : { background: stateColor(cs), borderColor: "transparent" }
                                }
                              />
                              {chip.title}
                              {ix.openDispute(chip.key) ? " ⟷" : ""}
                              {badge(chip.key)}
                            </button>
                          );
                        })}
                        {rest.length > 0 && (
                          <span className="more" title={rest.map((kid) => kid.title).join(", ")}>
                            {chips.length ? "+" : "внутри "}
                            {rest.length}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              {page.shelf.length > 0 && (
                <div className="shelf" style={{ top: page.height - 54, left: 16 }}>
                  <span>Пока ни с чем не связаны</span>
                  {page.shelf.map((node) => (
                    <button
                      key={node.key}
                      type="button"
                      className={`kc${selected === node.key ? " sel" : ""}`}
                      title={`${node.title} — ${node.level ?? "спит"}, ${node.assessment ? ix.word(node.assessment.s) : "нет оценки"}`}
                      onClick={() => tap(node.key)}
                    >
                      <i
                        style={
                          node.assessment
                            ? {
                                background: stateColor(node.assessment.s),
                                borderColor: "transparent",
                              }
                            : undefined
                        }
                      />
                      {node.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
        <span className="zm">
          <button
            type="button"
            title="Мельче"
            aria-label="Мельче"
            onClick={() => setZoom(Math.max(ZOOM.min, scale - ZOOM.step))}
          >
            −
          </button>
          <button
            type="button"
            title="Вписать целиком"
            aria-label="Вписать целиком"
            onClick={() => setZoom("fit")}
          >
            ⤢
          </button>
          <button
            type="button"
            title="Крупнее"
            aria-label="Крупнее"
            onClick={() => setZoom(Math.min(ZOOM.max, scale + ZOOM.step))}
          >
            +
          </button>
        </span>
      </div>
      <SelectionBar
        ix={ix}
        actions={actions}
        selected={selected}
        tried={tried}
        onTry={setTried}
        shift={shift}
      />
      <div className="lg">
        <span title="Источник в хорошем состоянии">
          <i className="ln" />
          поднимает
        </span>
        <span title="Источник в плохом состоянии или это ограничение">
          <i className="ln down" />
          роняет
        </span>
        <span title="Источник ровно или ещё не оценён">
          <i className="ln z" />
          молчит
        </span>
        <span>
          <i className="ln w3" />
          определяюще
        </span>
        <span>
          <i className="ln w2" />
          явно
        </span>
        <span>
          <i className="ln w0" />
          сила не названа
        </span>
        <span title="Сколько связей сейчас роняют и поднимают эту ценность">
          <b className="neg">▼</b> <b className="pos">▲</b> давят на неё сейчас
        </span>
      </div>
    </>
  );
}

function SelectionBar({
  ix,
  actions,
  selected,
  tried,
  onTry,
  shift,
}: {
  ix: Index;
  actions: Actions;
  selected: string | null;
  tried: { key: string; s: number } | null;
  onTry(next: { key: string; s: number } | null): void;
  shift: Map<string, number>;
}) {
  const { busy, error, run } = useRun();
  const node = selected ? ix.node(selected) : undefined;
  if (!node)
    return (
      <div className="selbar hint0">
        Наведи на ценность — останутся её связи. Нажми — примеришь другое состояние. Ещё раз —
        откроется она сама.
      </div>
    );
  const open = (
    <button type="button" className="btn sm pri" onClick={() => actions.go(`v/${node.key}`)}>
      Открыть →
    </button>
  );
  if (node.kind === "limit")
    return (
      <div className="selbar">
        <ValueGlyph node={node} />
        <b>{node.title}</b>
        <span className="via">
          ограничение · роняет:{" "}
          {ix
            .outs(node.key)
            .map((link) => ix.title(link.to))
            .join(", ") || "пока ничего не названо"}
        </span>
        <span className="grow" />
        {open}
      </div>
    );
  const touched = ix.lastTouch(node.key);
  const focused = Boolean(ix.focus(node.key));
  const ups = [...shift].filter(([, d]) => d > 0).map(([key]) => ix.title(key));
  const downs = [...shift].filter(([, d]) => d < 0).map(([key]) => ix.title(key));
  const current = tried?.key === node.key ? tried.s : node.assessment?.s;
  return (
    <div className="selbar two">
      <div className="sb1">
        <ValueGlyph node={node} />
        <b>{node.title}</b>
        <span className="via">
          {node.assessment
            ? `${ix.word(node.assessment.s)} · ${ix.who(node.assessment.by)}, ${when(node.assessment.at, ix.now)}`
            : "нет оценки"}{" "}
          · {node.level ?? "спит"}
          {touched ? ` · обращались: ${touched}` : ""}
        </span>
        <span className="grow" />
        <button
          type="button"
          className="btn sm"
          disabled={busy}
          onClick={() => run(() => actions.focus(node.key, !focused))}
        >
          {focused ? "◎ Снять фокус" : "◎ В фокус"}
        </button>
        <button type="button" className="btn sm" onClick={() => actions.go(`v/${node.key}/talk`)}>
          Поговорить
        </button>
        {open}
      </div>
      <div className="sb2">
        <span className="via">Примерить:</span>
        <span className="try">
          {ix.board.arithmetic.states.map((word, index) => (
            <button
              key={word}
              type="button"
              className={current === index - 2 ? "on" : ""}
              onClick={() => onTry({ key: node.key, s: index - 2 })}
            >
              {word}
            </button>
          ))}
        </span>
        {tried?.key === node.key ? (
          <>
            <span className="tres">
              {ups.length > 0 && (
                <>
                  <b className="pos">▲</b> {ups.join(", ")}{" "}
                </>
              )}
              {downs.length > 0 && (
                <>
                  <b className="neg">▼</b> {downs.join(", ")}
                </>
              )}
              {!ups.length && !downs.length && "по связям ничего не сдвинется"}
            </span>
            <button type="button" className="btn sm ghost" onClick={() => onTry(null)}>
              Сбросить
            </button>
          </>
        ) : (
          <span className="via">и увидеть, что сдвинется по связям</span>
        )}
      </div>
      <Failure error={error} />
    </div>
  );
}

function Links({ ix, actions }: { ix: Index; actions: Actions }) {
  const links = ix.valueLinks();
  const hint = (n: number) =>
    n === 0
      ? "нажми на полоску, чтобы назвать"
      : n === 3
        ? "сильнее, чем ценность влияет на себя сама"
        : n === 2
          ? "один к одному"
          : "связь есть, но не определяющая";
  return (
    <>
      {[3, 2, 1, 0].map((n) => {
        const rows = links
          .filter((link) => link.strength === n)
          .toSorted((a, b) => ix.title(a.from).localeCompare(ix.title(b.from), "ru"));
        return (
          <Fragment key={n}>
            <div className="sect" style={n === 3 ? { marginTop: 14 } : undefined}>
              {capital(ix.strengthWord(n))}{" "}
              <span>
                {n ? `${times(ix.factor(n))} — ` : ""}
                {hint(n)}
              </span>
            </div>
            {rows.length ? (
              rows.map((link, index) => {
                const next = rows[index + 1];
                const quote =
                  link.quote && !(next && next.from === link.from && next.quote === link.quote)
                    ? link.quote
                    : null;
                return (
                  <div key={link.id} className="lk" title={linkSentence(ix, link)}>
                    <div className="lk1">
                      <Chip ix={ix} k={link.from} actions={actions} />
                      <span className={`arr${link.sign < 0 ? " neg" : ""}`}>
                        {link.sign < 0 ? "роняет" : "поднимает"} →
                      </span>
                      <Chip ix={ix} k={link.to} actions={actions} />
                      <span className="grow" />
                      <Pips ix={ix} link={link} actions={actions} />
                    </div>
                    {quote && <div className="lq">{said(quote)}</div>}
                  </div>
                );
              })
            ) : (
              <p className="empty" style={{ padding: "2px 0" }}>
                Пока ни одной.
              </p>
            )}
          </Fragment>
        );
      })}
    </>
  );
}

function Side({ ix, side, actions }: { ix: Index; side: Dispute["a"]; actions: Actions }) {
  if (!side.key) return <span className="tag2 plain">{side.text}</span>;
  return (
    <>
      <Chip ix={ix} k={side.key} actions={actions} />
      {side.text && <span className="via">«{side.text}»</span>}
    </>
  );
}

export function DisputeCard({
  ix,
  dispute,
  actions,
}: {
  ix: Index;
  dispute: Dispute;
  actions: Actions;
}) {
  const { busy, error, run } = useRun();
  return (
    <article className={`spor${dispute.principle ? "" : " open"}`}>
      <div className="sp-top">
        <Side ix={ix} side={dispute.a} actions={actions} />
        <span className="vs">⟷</span>
        <Side ix={ix} side={dispute.b} actions={actions} />
        {dispute.inside !== ix.root && (
          <span className="via" style={{ marginLeft: "auto" }}>
            внутри «{ix.title(dispute.inside)}»
          </span>
        )}
      </div>
      {dispute.principle ? (
        <>
          <div className="sp-pr">
            <b>{dispute.principle}</b>
            <button
              type="button"
              className="btn sm ghost"
              disabled={busy}
              onClick={() => run(() => actions.reopenDispute(dispute.id))}
            >
              Переиграть
            </button>
          </div>
          {dispute.applied > 0 && (
            <div className="sp-use">
              Применялся {counted(dispute.applied, "раз", "раза", "раз")} ·{" "}
              <button type="button" className="link" onClick={() => actions.go("journal")}>
                в журнале
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="sp-pr todo">
          <span>Принципа нет: этот спор ещё никто не решал.</span>
        </div>
      )}
      <Failure error={error} />
    </article>
  );
}

function Disputes({ ix, actions }: { ix: Index; actions: Actions }) {
  const open = ix.board.disputes.filter((dispute) => !dispute.principle);
  const done = ix.board.disputes.filter((dispute) => dispute.principle);
  return (
    <>
      <p className="lead" style={{ margin: "14px 0 0" }}>
        Спор — две ценности роняют друг друга. Решает его принцип.
      </p>
      {open.length > 0 && (
        <>
          <div className="sect">
            Открытые <span>ждут твоего «что важнее»</span>
          </div>
          {open.map((dispute) => (
            <DisputeCard key={dispute.id} ix={ix} dispute={dispute} actions={actions} />
          ))}
        </>
      )}
      {done.length > 0 && <div className="sect">Решены принципом</div>}
      {done.map((dispute) => (
        <DisputeCard key={dispute.id} ix={ix} dispute={dispute} actions={actions} />
      ))}
      {!ix.board.disputes.length && <p className="empty">Споров пока нет.</p>}
    </>
  );
}

const RHYTHMS: Record<string, string> = {
  day: "День",
  week: "Неделя",
  month: "Месяц",
  quarter: "Квартал",
  year: "Год",
};

/** The card of «Жизнь целиком»: its reviews, what moves the rest most, and what is not named yet. */
export function LifeCard({ ix, actions }: { ix: Index; actions: Actions }) {
  const values = ix.values().filter((node) => node.kind !== "limit");
  const lever = levers(ix);
  const top = lever[0]?.weight ?? 1;
  const open = unnamed(ix);
  const todo = (count: number, text: string, names: string[], go: () => void) =>
    count > 0 && (
      <button type="button" className="todo" onClick={go}>
        <b>{count}</b>
        <span>
          {text}
          {names.length > 0 && <small>{names.join(", ")}</small>}
        </span>
      </button>
    );
  return (
    <>
      <div className="k-head">
        <div className="kt">
          {I.life}
          Жизнь целиком
        </div>
        <div className="ks">
          <span>{counted(values.length, "ценность", "ценности", "ценностей")}</span>
          <span>{counted(ix.valueLinks().length, "влияние", "влияния", "влияний")}</span>
          <span>{counted(ix.board.disputes.length, "спор", "спора", "споров")}</span>
        </div>
      </div>
      {ix.board.reviews && ix.board.reviews.rhythms.length > 0 && (
        <div className="k-sec">
          <h4>
            Обзоры<span>спрашивает тебя сама</span>
          </h4>
          {ix.board.reviews.rhythms.map((rhythm) => (
            <div key={rhythm.id} className="rh">
              <b>{RHYTHMS[rhythm.id] ?? rhythm.id}</b>
              <span>
                {rhythm.about}
                {rhythm.next && (
                  <small>
                    {localDay(rhythm.next) < ix.now - 86_400_000
                      ? `пора, с ${days.format(localDay(rhythm.next))}`
                      : `следующий: ${daysAgo(rhythm.next, ix.now) === 0 ? "сегодня" : days.format(localDay(rhythm.next))}`}
                  </small>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
      {lever.length > 0 && (
        <div className="k-sec">
          <h4>
            Рычаги<span>сумма названных сил</span>
          </h4>
          {lever.map(({ node, weight }) => (
            <button
              key={node.key}
              type="button"
              className="lev"
              onClick={() => actions.go(`v/${node.key}`)}
            >
              <span>{node.title}</span>
              <i>
                <i style={{ width: `${(100 * weight) / top}%` }} />
              </i>
              <b>{Math.round(weight * 10) / 10}</b>
            </button>
          ))}
          <p className="hint">Что сильнее всего двигает остальное.</p>
        </div>
      )}
      <div className="k-sec">
        <h4>Ещё не названо</h4>
        {todo(
          open.disputes.length,
          plural(open.disputes.length, "открытый спор", "открытых спора", "открытых споров"),
          open.disputes.map(ix.disputeTitle),
          () => actions.go("life/disputes"),
        )}
        {todo(
          open.weak.count,
          `${plural(open.weak.count, "связь", "связи", "связей")} без силы, из ${open.weak.of}`,
          [],
          () => actions.go("life/links"),
        )}
        {todo(
          open.noWords.length,
          "без твоих слов",
          open.noWords.map((node) => node.title),
          () => ix.root && actions.guide({ key: ix.root }),
        )}
        {todo(
          open.drafts.length,
          plural(open.drafts.length, "черновое название", "черновых названия", "черновых названий"),
          open.drafts.map((node) => node.title),
          () => actions.go(`v/${open.drafts[0]!.key}`),
        )}
        {todo(
          open.lone.length,
          "ни с чем не связаны",
          open.lone.map((node) => node.title),
          () => ix.root && actions.guide({ key: ix.root }),
        )}
        {ix.root && (
          <div style={{ marginTop: 10 }}>
            <GuideButton
              k={ix.root}
              actions={actions}
              label="Проработать «Жизнь целиком»"
              className="btn"
            />
          </div>
        )}
      </div>
    </>
  );
}

function History({ ix, node }: { ix: Index; node: Node }) {
  const points = node.assessments.filter((one) => daysAgo(one.at, ix.now) <= 13);
  if (points.length < 2) return null;
  const xy = points.map(
    (one) =>
      [12 + ((13 - daysAgo(one.at, ix.now)) / 13) * 256, 34 - (one.s + 2) * 6.5, one] as const,
  );
  const d =
    xy
      .map(([x, y], index) => (index ? `H${x.toFixed(0)}V${y}` : `M${x.toFixed(0)} ${y}`))
      .join("") + "H272";
  return (
    <svg
      className="sth"
      width="284"
      height="50"
      viewBox="0 0 284 50"
      aria-label="Оценки за две недели"
    >
      <path d={d} />
      {xy.map(([x, y, one]) => (
        <circle key={one.at} cx={x.toFixed(0)} cy={y} r="3.2" style={{ fill: stateColor(one.s) }}>
          <title>{`${ix.word(one.s)} · ${ix.who(one.by)}, ${when(one.at, ix.now)}`}</title>
        </circle>
      ))}
      <text x="2" y="48">
        2 недели назад
      </text>
      <text x="282" y="48" textAnchor="end">
        сегодня
      </text>
    </svg>
  );
}

const ROW_H = 32;
const ROW_GAP = 5;
const STROKE = [
  { strokeWidth: 1.3, strokeDasharray: "3 3" },
  { strokeWidth: 1 },
  { strokeWidth: 2.2 },
  { strokeWidth: 3.8 },
];

function Ties({ links, side }: { links: Influence[]; side: "l" | "r" }) {
  const h = links.length * ROW_H + (links.length - 1) * ROW_GAP;
  const hub = h / 2;
  return (
    <svg className="ties" viewBox={`0 0 58 ${h}`} height={h} aria-hidden="true">
      <defs>
        {(
          [
            ["p", "var(--up)"],
            ["n", "var(--bad)"],
          ] as const
        ).map(([tone, colour]) => (
          <marker
            key={tone}
            id={`nx-t${side}${tone}`}
            viewBox="0 0 9 9"
            markerWidth="9"
            markerHeight="9"
            refX="0.5"
            refY="4.5"
            orient="auto"
            markerUnits="userSpaceOnUse"
          >
            <path d="M0 1 8.4 4.5 0 8Z" style={{ fill: colour }} />
          </marker>
        ))}
      </defs>
      {links.map((link, index) => {
        const y = index * (ROW_H + ROW_GAP) + ROW_H / 2;
        const spread = hub + (index - (links.length - 1) / 2) * Math.min(5, 30 / links.length);
        const [x1, y1, x2, y2] = side === "l" ? [3, y, 46, spread] : [3, spread, 46, y];
        const d = (x2 - x1) / 2;
        const neg = link.sign < 0;
        return (
          <path
            key={link.id}
            className={`ge${neg ? " neg" : ""}`}
            d={`M${x1} ${y1}C${x1 + d} ${y1} ${x2 - d} ${y2} ${x2} ${y2}`}
            {...STROKE[link.strength]}
            markerEnd={`url(#nx-t${side}${neg ? "n" : "p"})`}
          />
        );
      })}
    </svg>
  );
}

function Influences({ ix, node, actions }: { ix: Index; node: Node; actions: Actions }) {
  const ins = ix.ins(node.key);
  const outs = ix.outs(node.key);
  const pressure = ix.pressure(node.key);
  const mutual = (key: string) =>
    ins.some((link) => link.from === key) && outs.some((link) => link.to === key);
  const now = (link: Influence) =>
    link.now == null ? (
      <span className="nw tz" title="У источника нет оценки: что связь делает сейчас, неизвестно">
        ?
      </span>
    ) : link.now < 0 ? (
      <span className="nw tn" title="Сейчас роняет">
        ▼
      </span>
    ) : link.now > 0 ? (
      <span className="nw tp" title="Сейчас поднимает">
        ▲
      </span>
    ) : (
      <span className="nw tz" title="Сейчас молчит: источник ровно">
        ·
      </span>
    );
  const row = (link: Influence, key: string) => {
    const other = ix.node(key);
    const duty = other?.kind === "responsibility";
    return (
      <div key={link.id} className="inf" title={linkSentence(ix, link)}>
        <button
          type="button"
          className="nm"
          onClick={() => actions.go(`${duty ? "n" : "v"}/${key}`)}
        >
          {other && <Glyph node={other} />}
          <span>{ix.title(key)}</span>
        </button>
        {duty ? (
          <span className="loop">{other.sprout ? "росток" : "действует"}</span>
        ) : (
          <>
            {mutual(key) && (
              <span className="loop" title="Влияют друг на друга">
                ↻
              </span>
            )}
            {now(link)}
            <Pips ix={ix} link={link} actions={actions} />
          </>
        )}
      </div>
    );
  };
  const none = (
    <div className="none2">
      Пока ничего не названо. <GuideButton k={node.key} actions={actions} className="link" />
    </div>
  );
  const quotes = (links: Influence[]) => [
    ...new Set(links.flatMap((link) => (link.quote ? [link.quote] : []))),
  ];
  const seen = new Set([node.key, ...outs.map((link) => link.to)]);
  const further = outs.flatMap((link) => {
    const next = ix
      .outs(link.to)
      .filter((after) => !seen.has(after.to) && ix.node(after.to)?.kind !== "responsibility");
    return next.length ? [[link.to, next.map((after) => ix.title(after.to))] as const] : [];
  });
  const left = ins.toSorted(
    (a, b) =>
      Number(ix.node(a.from)?.kind === "responsibility") -
      Number(ix.node(b.from)?.kind === "responsibility"),
  );
  return (
    <div className="tie">
      <div className="th thl">Что влияет на неё</div>
      <div className="tgap" />
      <div className="th thr">На что влияет она</div>
      <div className="tcol l">
        {left.length ? (
          <>
            {left.map((link) => row(link, link.from))}
            <Ties links={left} side="l" />
          </>
        ) : (
          none
        )}
      </div>
      <div className="hub">
        <div>
          <div className="hb">
            <ValueGlyph node={node} />
            <span>{node.title}</span>
          </div>
          {(pressure.down > 0 || pressure.up > 0) && (
            <div className="hbp">
              {pressure.down > 0 && <span className="tn">▼ {pressure.down} </span>}
              {pressure.up > 0 && <span className="tp">▲ {pressure.up}</span>}
            </div>
          )}
        </div>
      </div>
      <div className="tcol r">
        {outs.length ? (
          <>
            {outs.map((link) => row(link, link.to))}
            <Ties links={outs} side="r" />
          </>
        ) : (
          none
        )}
      </div>
      <div className="tnote l">
        {quotes(ins).map((quote) => (
          <p key={quote} className="lq">
            {said(quote)}
          </p>
        ))}
      </div>
      <div className="tgap" />
      <div className="tnote r">
        {quotes(outs).map((quote) => (
          <p key={quote} className="lq">
            {said(quote)}
          </p>
        ))}
        {further.map(([key, names]) => (
          <p key={key} className="far">
            Дальше, через «{ix.title(key)}»: {names.join(", ")}.
          </p>
        ))}
      </div>
    </div>
  );
}

const MARKS: Record<ValueEvent["kind"], [string, string]> = {
  trigger: ["▶", "tg"],
  ask: ["○", ""],
  principle: ["◆", ""],
  talk: ["●", ""],
  assess: ["■", ""],
};
function Mark({ event }: { event: ValueEvent }) {
  if (event.kind === "assess")
    return (
      <i
        className="em as"
        style={event.s != null ? { background: stateColor(event.s) } : undefined}
        title={event.text}
      />
    );
  const [glyph, tone] = MARKS[event.kind];
  return (
    <span className={`em ${tone}`} title={event.text}>
      {glyph}
    </span>
  );
}

function Lanes({ ix, node, actions }: { ix: Index; node: Node; actions: Actions }) {
  const rows = lanes(ix, node.key);
  if (!rows.length)
    return (
      <div className="none2">
        К ней ещё никто не обращался, и она никого не будила. Узлы появятся здесь, когда спросят её
        или когда она разбудит их сама.
      </div>
    );
  const feed = ix.events(node.key).slice(0, 6);
  return (
    <>
      <div className="lanes">
        <div className="lrow hd">
          <div>кто</div>
          <div>
            <span>2 недели назад</span>
            <span>сегодня</span>
          </div>
        </div>
        {rows.map((lane) => (
          <div key={lane.who} className="lrow">
            <div className="ln1">
              {lane.node ? (
                <button
                  type="button"
                  className="lnn"
                  onClick={() =>
                    actions.go(
                      `${lane.node!.kind === "responsibility" ? "n" : "v"}/${lane.node!.key}`,
                    )
                  }
                >
                  <Glyph node={lane.node} />
                  <span>{lane.title}</span>
                </button>
              ) : (
                <span className="lnn">
                  {lane.who === ix.board.owner.id ? I.user : I.life}
                  <span>{lane.title}</span>
                </span>
              )}
              <small>{lane.rel}</small>
            </div>
            <div className="ln2">
              {lane.cells.map((events, index) => (
                <div key={index}>
                  {events.map((event) => (
                    <Mark key={event.at + event.kind} event={event} />
                  ))}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="lgd">
        <span>
          <b className="tg">▶</b>она разбудила узел
        </span>
        <span>
          <b>○</b>узел спросил её
        </span>
        <span>
          <b>◆</b>решено её принципом
        </span>
        <span>
          <b>■</b>оценка
        </span>
        <span>
          <b>●</b>разговор с тобой
        </span>
      </div>
      {feed.map((event) => (
        <div key={event.at + event.kind} className="ev">
          <span className="tm">{when(event.at, ix.now)}</span>
          <Mark event={event} />
          <span>
            <b>{eventWho(ix, event)}</b> · {event.text}
          </span>
        </div>
      ))}
    </>
  );
}

function Assess({ ix, node, actions }: { ix: Index; node: Node; actions: Actions }) {
  const { busy, error, run } = useRun();
  const state = node.assessment;
  return (
    <div className="stp">
      <div className="stl">
        <div className="st1">
          <StateBar s={state?.s} big />
          <b>{state ? capital(ix.word(state.s)) : "Нет оценки"}</b>
          <span className="via">
            {state
              ? `${ix.who(state.by)} · ${when(state.at, ix.now)}${node.stale ? " · пора обновить" : ""}`
              : "её ещё никто не оценивал"}
          </span>
        </div>
        <div className="st2">
          <span className="try" role="group" aria-label="Оценить сейчас">
            {ix.board.arithmetic.states.map((word, index) => (
              <button
                key={word}
                type="button"
                className={state?.s === index - 2 ? "on" : ""}
                disabled={busy}
                title="Оценить сейчас"
                onClick={() => run(() => actions.assess(node.key, index - 2))}
              >
                {word}
              </button>
            ))}
          </span>
        </div>
        <Failure error={error} />
      </div>
      <History ix={ix} node={node} />
    </div>
  );
}

function Picture({ ix, node, actions }: { ix: Index; node: Node; actions: Actions }) {
  const limit = node.kind === "limit";
  const focus = ix.focus(node.key);
  const words = node.sections["Что это"];
  const parents = node.inside.filter((key) => key !== ix.root);
  const kids = ix.kids(node.key);
  const disputes = ix.disputesOf(node.key);
  const measure = measureLine(ix, node);
  return (
    <>
      <div className="kind">
        {KIND_WORD[node.kind]}
        {limit ? "" : ` · ${node.level ?? "спит"}`}
        {node.draftTitle ? " · название черновое" : ""}
        {focus ? ` · ◎ в фокусе, ${till(focus.till, ix.now)}` : ""}
      </div>
      {words ? (
        <p className="words">{words}</p>
      ) : (
        <p className="words none">
          Своими словами пока не сказано.{" "}
          <GuideButton k={node.key} actions={actions} className="link" />
        </p>
      )}
      {parents.length > 0 && (
        <div className="tags inrow">
          <span className="via">Лежит внутри</span>
          {parents.map((key) => (
            <Chip key={key} ix={ix} k={key} actions={actions} />
          ))}
        </div>
      )}
      {!limit && <Assess ix={ix} node={node} actions={actions} />}
      <div className="sect">
        Влияния сейчас <span>▲ ▼ — что связь делает при нынешних состояниях</span>
      </div>
      <Influences ix={ix} node={node} actions={actions} />
      {!limit && (
        <>
          <div className="sect">
            Кто с ней работал <span>узлы, обзоры и ты за две недели</span>
          </div>
          <Lanes ix={ix} node={node} actions={actions} />
        </>
      )}
      {disputes.length > 0 && (
        <>
          <div className="sect">Споры и принципы</div>
          {disputes.map((dispute) => (
            <DisputeCard key={dispute.id} ix={ix} dispute={dispute} actions={actions} />
          ))}
        </>
      )}
      {!limit && (
        <>
          <div className="sect">
            Внутри <span>{kids.length || ""}</span>
            <span style={{ marginLeft: "auto" }}>
              <GuideButton
                k={node.key}
                actions={actions}
                label="Раздробить"
                className="link"
                split
              />
            </span>
          </div>
          {kids.length ? (
            <div className="tiles">
              {kids.map((kid) => (
                <button
                  key={kid.key}
                  type="button"
                  className="tile"
                  onClick={() => actions.go(`v/${kid.key}`)}
                >
                  <div className="tn">
                    <ValueGlyph node={kid} />
                    {kid.title}
                  </div>
                  <div className="ts">
                    {kid.kind === "limit" ? (
                      "ограничение"
                    ) : (
                      <>
                        <StateBar s={kid.assessment?.s} />
                        <span>
                          {kid.assessment ? ix.word(kid.assessment.s) : "нет оценки"} ·{" "}
                          {kid.level ?? "спит"}
                        </span>
                      </>
                    )}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="none2">
              Пока цельная. Когда в ней станут различимы части, раздроби её: части родятся спящими.
            </div>
          )}
        </>
      )}
      {measure && (
        <>
          <div className="sect">
            Мерило <span>{measure}</span>
          </div>
          {node.progress && (
            <div className="bar">
              <i
                style={{
                  width: `${Math.min(100, (100 * node.progress.value) / node.progress.target)}%`,
                }}
              />
            </div>
          )}
        </>
      )}
    </>
  );
}

/** A value: «Картина» first, «Разговор» second; a limit has only its picture. */
export function ValuePage({
  ix,
  node,
  talk,
  actions,
  chat,
  onCard,
}: {
  ix: Index;
  node: Node;
  talk: boolean;
  actions: Actions;
  chat: Chat;
  onCard(): void;
}) {
  const limit = node.kind === "limit";
  const conversation = talk && !limit;
  const { busy, error, run } = useRun();
  const asleep = node.level === "спит" && (
    <div className="banner sleep">
      <span style={{ color: "var(--sub)" }}>{I.moon}</span>
      <div className="bt">
        <b>Спит.</b> Хранит определение и принципы, сама никого не будит.
        <Failure error={error} />
      </div>
      <button
        type="button"
        className="btn sm"
        disabled={busy}
        onClick={() => run(() => actions.setLevel(node.key, "советуется"))}
      >
        Разбудить
      </button>
    </div>
  );
  return (
    <>
      <Head
        crumb={`Ценности${node.inside[0] && node.inside[0] !== ix.root ? ` › ${ix.title(node.inside[0])}` : ""}`}
        title={
          <>
            <ValueGlyph node={node} />
            {node.title}
          </>
        }
        onCard={onCard}
      >
        <button type="button" className="btn" onClick={() => actions.go(`life/scheme/${node.key}`)}>
          На схеме
        </button>
        {!limit && <GuideButton k={node.key} actions={actions} />}
      </Head>
      {!limit && (
        <div className="subtabs">
          <div className="seg gv" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={!conversation}
              className={conversation ? "" : "on"}
              onClick={() => actions.go(`v/${node.key}`)}
            >
              Картина
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={conversation}
              className={conversation ? "on" : ""}
              onClick={() => actions.go(`v/${node.key}/talk`)}
            >
              Разговор
            </button>
          </div>
        </div>
      )}
      {conversation ? (
        <Conversation
          threadId={node.threadId}
          lead={asleep || null}
          chat={chat}
          start={node.level === "спит" ? null : () => actions.talk(node.key)}
        />
      ) : (
        <div className="c-body">
          <div className="col val">
            <Picture ix={ix} node={node} actions={actions} />
          </div>
        </div>
      )}
    </>
  );
}

/** The card of a value mirrors the card of a responsibility: level, focus, state, activity, sources, what is inside. */
export function ValueCard({ ix, node, actions }: { ix: Index; node: Node; actions: Actions }) {
  const { busy, error, run } = useRun();
  const kids = ix.kids(node.key);
  const head = (
    <div className="k-head">
      <div className="kt">
        <ValueGlyph node={node} />
        {node.title}
      </div>
      <div className="ks">
        <span>{KIND_WORD[node.kind]}</span>
        <span>
          {node.inside.some((key) => key !== ix.root)
            ? `внутри: ${node.inside
                .filter((key) => key !== ix.root)
                .map(ix.title)
                .join(", ")}`
            : "Жизнь целиком"}
        </span>
      </div>
    </div>
  );
  const words = (
    <>
      <details open>
        <summary>Твоими словами</summary>
        <div className="tx">{node.sections["Что это"] ?? "Пока не сказано."}</div>
      </details>
      <NoteLink ix={ix} node={node} actions={actions} />
    </>
  );
  if (node.kind === "limit")
    return (
      <>
        {head}
        <div className="k-sec">
          <h4>Что это</h4>
          <p className="hint" style={{ margin: 0 }}>
            Ограничение: условие, а не тред. Действует, пока ты его не снимешь.
          </p>
        </div>
        {words}
      </>
    );
  const life = activity(ix, node.key);
  const max = Math.max(1, ...life.byDay);
  const state = node.assessment;
  return (
    <>
      {head}
      {node.draftTitle && (
        <div className="k-sec">
          <div className="banner sleep wrap">
            <div className="bt">
              <b>Название черновое.</b> Его предложила система, не ты.
              <Failure error={error} />
            </div>
            <button
              type="button"
              className="btn sm"
              disabled={busy}
              onClick={() => run(() => actions.keepTitle(node.key))}
            >
              Оставить
            </button>
            <GuideButton
              k={node.key}
              actions={actions}
              label="Назвать по-своему"
              className="btn sm ghost"
            />
          </div>
        </div>
      )}
      <LevelSection ix={ix} node={node} actions={actions} value />
      <FocusSection ix={ix} node={node} actions={actions} />
      <div className="k-sec">
        <h4>
          Состояние<span>{state ? when(state.at, ix.now) : ""}</span>
        </h4>
        <div className="strow">
          <StateBar s={state?.s} big />
          <b>{state ? ix.word(state.s) : "нет оценки"}</b>
        </div>
        <p className="hint">
          {state
            ? `Оценил: ${ix.who(state.by)}.${node.stale ? " Пора обновить." : ""}`
            : "Оценит обзор или она сама, когда проснётся."}{" "}
          Пересмотр: {node.review === "день" ? "в обзоре дня" : "в обзоре недели"} и по обращению.
        </p>
      </div>
      <div className="k-sec">
        <h4>
          Активность<span>14 дней</span>
        </h4>
        {ix.events(node.key).length ? (
          <>
            <div className="vit" style={{ marginTop: 0 }}>
              <div>
                <b>{life.asked}</b>
                <span>спросили её</span>
              </div>
              <div>
                <b>{life.woke}</b>
                <span>разбудила</span>
              </div>
              <div>
                <b>{life.assessed}</b>
                <span>оценок</span>
              </div>
            </div>
            <div className="spark" title="Обращения по дням">
              {life.byDay.map((count, index) =>
                count ? (
                  <i key={index} style={{ height: `${Math.max(22, (100 * count) / max)}%` }} />
                ) : (
                  <i key={index} className="z" />
                ),
              )}
            </div>
            <div className="axis">
              <span>2 недели назад</span>
              <span>сегодня</span>
            </div>
            <div style={{ marginTop: 9 }}>
              {life.last.map((event) => (
                <div key={event.at + event.kind} className="ep">
                  <span>{ago(event.at, ix.now)}</span>
                  <span>{eventWho(ix, event)}</span>
                  <span>{EVENT_WORD[event.kind]}</span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="hint" style={{ margin: 0 }}>
            К ней ещё никто не обращался.
          </p>
        )}
      </div>
      {kids.length > 0 && (
        <div className="k-sec">
          <h4>
            Внутри <span>{kids.length}</span>
          </h4>
          <div className="mos2">
            {kids.map((kid) => (
              <button
                key={kid.key}
                type="button"
                aria-label={kid.title}
                title={`${kid.title} — ${kid.assessment ? ix.word(kid.assessment.s) : "нет оценки"}, ${kid.level ?? "спит"}`}
                style={
                  kid.assessment
                    ? { background: stateColor(kid.assessment.s), borderColor: "transparent" }
                    : undefined
                }
                onClick={() => actions.go(`v/${kid.key}`)}
              />
            ))}
          </div>
        </div>
      )}
      {node.principles && node.principles.length > 0 && (
        <div className="k-sec">
          <h4>
            Принципы<span>{node.principles.length}</span>
          </h4>
          {node.principles.map((principle) => (
            <div key={principle.text} className="pr">
              {principle.text}
              {principle.from && (
                <small>
                  из{" "}
                  {principle.from
                    .replace(/^\[\[|\]\]$/g, "")
                    .split("|")[0]!
                    .split("/")
                    .at(-1)}
                </small>
              )}
            </div>
          ))}
        </div>
      )}
      {words}
    </>
  );
}
