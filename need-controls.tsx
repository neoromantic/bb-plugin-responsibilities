import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { clock, days } from "./board";
import type { Attempt, Card, Option, Snapshot } from "./needs";
import type { NeedItem, Queue } from "./need-queue";
import { I } from "./screen";

const draw = (body: ReactNode) => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 14 14"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.3"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {body}
  </svg>
);
export const icons = {
  search: draw(
    <>
      <circle cx="6" cy="6" r="4.5" />
      <path d="m9.3 9.3 3.4 3.4" />
    </>,
  ),
  mic: draw(
    <>
      <rect x="5" y="1" width="4" height="8" rx="2" />
      <path d="M2.6 6.8a4.4 4.4 0 0 0 8.8 0M7 11.2V13" />
    </>,
  ),
  pencil: draw(<path d="M3 9.5 9.8 2.7a1.1 1.1 0 0 1 1.6 1.6L4.6 11 2 12zM8.3 4.2 10 5.9" />),
  chev: draw(
    <>
      <path d="M5.2 3 9.2 7l-4 4" />
    </>,
  ),
  back: draw(
    <>
      <path d="M8.8 3 4.8 7l4 4" />
    </>,
  ),
  list: draw(
    <>
      <path d="M5.2 3.8H12M5.2 7H12M5.2 10.2H12" />
      <path d="M2.2 3.8h.1M2.2 7h.1M2.2 10.2h.1" strokeWidth="1.7" />
    </>,
  ),
  lock: draw(
    <>
      <rect x="3" y="6.2" width="8" height="5.8" rx="1.4" />
      <path d="M4.8 6.2V4.6a2.2 2.2 0 0 1 4.4 0v1.6" />
    </>,
  ),
  q: draw(
    <>
      <path d="M2 3.4A1.4 1.4 0 0 1 3.4 2h7.2A1.4 1.4 0 0 1 12 3.4v4.8a1.4 1.4 0 0 1-1.4 1.4H6.8L4.2 12V9.6h-.8A1.4 1.4 0 0 1 2 8.2Z" />
    </>,
  ),
  pause: draw(
    <>
      <circle cx="7" cy="7" r="5.2" />
      <path d="M5.7 5v4M8.3 5v4" />
    </>,
  ),
  spark: draw(
    <>
      <path d="M7 1.8 8.3 5.7 12.2 7 8.3 8.3 7 12.2 5.7 8.3 1.8 7 5.7 5.7Z" />
    </>,
  ),
  okc: draw(
    <>
      <circle cx="7" cy="7" r="5.2" />
      <path d="M4.6 7.2 6.3 8.9 9.5 5.4" />
    </>,
  ),
  mark: draw(
    <>
      <path d="M4 2.2h6v9.6L7 9.4l-3 2.4Z" />
    </>,
  ),
  clock: draw(
    <>
      <circle cx="7" cy="7" r="5.2" />
      <path d="M7 4.2V7l1.9 1.3" />
    </>,
  ),
  file: draw(
    <>
      <path d="M4 1.8h4l2.6 2.6v7.8H4Z" />
      <path d="M8 1.8v2.6h2.6" />
    </>,
  ),
  ext: draw(
    <>
      <path d="M6 3.2H3v7.8h7.8V8M8.2 2.6h3.2v3.2M11.2 2.8 6.8 7.2" />
    </>,
  ),
  check: draw(
    <>
      <path d="M2.8 7.4 5.7 10.2 11.2 4.2" />
    </>,
  ),
  dotm: draw(
    <>
      <circle cx="7" cy="7" r="2.6" fill="currentColor" stroke="none" />
    </>,
  ),
  arrow: draw(
    <>
      <path d="M2.4 7h9M8 3.4 11.6 7 8 10.6" />
    </>,
  ),
  undo: draw(
    <>
      <path d="M4.6 3 2.2 5.4l2.4 2.4" />
      <path d="M2.4 5.4h5.8a3.3 3.3 0 0 1 0 6.6H5.4" />
    </>,
  ),
  x: draw(
    <>
      <path d="M3.5 3.5l7 7M10.5 3.5l-7 7" />
    </>,
  ),
  link: draw(
    <>
      <path d="M5.9 8.1a2.4 2.4 0 0 0 3.4 0l2-2a2.4 2.4 0 0 0-3.4-3.4l-.7.7M8.1 5.9a2.4 2.4 0 0 0-3.4 0l-2 2a2.4 2.4 0 0 0 3.4 3.4l.7-.7" />
    </>,
  ),
  up: draw(
    <>
      <path d="M7 11.4V2.8M3.4 6.2 7 2.6l3.6 3.6" />
    </>,
  ),
  bell: draw(
    <>
      <path d="M3.6 9.8V6.4a3.4 3.4 0 0 1 6.8 0v3.4l1 1.2H2.6ZM5.8 11.4a1.3 1.3 0 0 0 2.4 0" />
    </>,
  ),
};
export const groups = { waits: "Ждут тебя", today: "По ритму", anytime: "Когда удобно" };
export const sections = { open: "Очередь", later: "Отложено", done: "Разобрано" };
export const token = (item: NeedItem) => `${item.id}/${item.version}`;

export function icon(item: NeedItem) {
  switch (item.kind) {
    case "prompt":
      return item.form?.questions ? icons.q : icons.lock;
    case "stalled":
      return icons.pause;
    case "day":
    case "review":
      return I.rhythm;
    case "post":
      return {
        question: icons.q,
        result: icons.okc,
        bookmark: icons.mark,
        initiative: icons.spark,
        notice: icons.bell,
      }[item.card.kind];
  }
}

export function Sheet({
  title,
  close,
  children,
  footer,
  side,
}: {
  title: string;
  close(): void;
  children: ReactNode;
  footer?: ReactNode;
  side?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={`nd-scrim${side ? " side" : ""}`}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          e.preventDefault();
          close();
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="nd-sheet">
        <div className="grab" />
        <div className="sh-h">
          <h3>{title}</h3>
          <button className="ibtn" type="button" onClick={close} aria-label="Закрыть">
            {icons.x}
          </button>
        </div>
        <div className="sh-b">{children}</div>
        {footer && <div className="sh-f">{footer}</div>}
      </div>
    </dialog>
  );
}

export function SnapshotContent({ snapshot, title }: { snapshot: Snapshot; title: string }) {
  return snapshot.type === "text" ? (
    <div className="nd-file">{snapshot.content}</div>
  ) : (
    <img alt={title} src={`data:image/${snapshot.type};base64,${snapshot.content}`} />
  );
}

export function Materials({
  post,
  read,
  open,
  skip,
}: {
  post: Card;
  read?: (index: number, label: string) => void;
  open(url: string): void;
  skip?: NonNullable<Card["links"]>[number];
}) {
  return (
    <>
      {post.files.map((label, i) => (
        <button type="button" key={i} disabled={!read} onClick={() => read?.(i, label)}>
          {icons.file}
          <span>
            <b>{label}</b>
            <small>
              {post.outcome?.proof === label ? "Подтверждение результата" : "Сохранённая копия"}
            </small>
          </span>
          {icons.chev}
        </button>
      ))}
      {post.links
        ?.filter((link) => link !== skip)
        .map(({ label, url }, i) => (
          <button type="button" key={i} onClick={() => open(url)}>
            {icons.link}
            <span>
              <b>{label}</b>
              <small>
                {post.outcome?.proof === label && "Подтверждение · "}
                {url.startsWith("tg:") ? "Telegram" : new URL(url).host}
              </small>
            </span>
            {icons.ext}
          </button>
        ))}
    </>
  );
}

export function QueueSheet({
  queue,
  initial,
  current,
  close,
  choose,
  children,
}: {
  queue: Queue;
  initial: NeedItem["section"];
  current?: NeedItem;
  close(): void;
  choose(item: NeedItem): void;
  children?: ReactNode;
}) {
  const [tab, setTab] = useState(initial);
  const [all, setAll] = useState(false);
  const items = queue[tab];
  const row = (item: NeedItem) => (
    <button
      type="button"
      className={item === current ? "nd-q cur" : "nd-q"}
      key={token(item)}
      onClick={() => choose(item)}
    >
      {icon(item)}
      <span>
        <b>{item.title}</b>
        <small>
          {item.until && `${days.format(item.until)} в ${clock.format(item.until)} · `}
          {item.label} · {item.source}
        </small>
      </span>
    </button>
  );
  return (
    <Sheet title="Нужен ты" close={close} side>
      {children}
      <div className="nd-tabs">
        {(["open", "later", "done"] as const).map((key) => (
          <button
            type="button"
            key={key}
            aria-pressed={key === tab}
            className={tab === key ? "on" : ""}
            onClick={() => setTab(key)}
          >
            {sections[key]} <small>{queue[key].length}</small>
          </button>
        ))}
      </div>
      {!items.length ? (
        <p className="nd-qe">Пока пусто.</p>
      ) : tab !== "open" ? (
        items.map(row)
      ) : (
        (["waits", "today", "anytime"] as const).map((band) => {
          const list = items.filter((item) => item.band === band);
          if (!list.length) return null;
          const short = !all && list.length > 8;
          return (
            <Fragment key={band}>
              <div className={`nd-qh ${band[0]}`}>
                <i />
                {groups[band]} <span>{list.length}</span>
              </div>
              {(short ? list.slice(0, 5) : list).map(row)}
              {short && (
                <button type="button" className="nd-q" onClick={() => setAll(true)}>
                  <span />
                  <span>Показать ещё {list.length - 5}</span>
                </button>
              )}
            </Fragment>
          );
        })
      )}
    </Sheet>
  );
}

export function Snooze({
  close,
  select,
  expires,
}: {
  close(): void;
  select(time: number): void;
  expires?: number | null;
}) {
  const [now] = useState(Date.now);
  const inDays = (delta: number, hour: number) => {
    const date = new Date(now);
    date.setDate(date.getDate() + delta);
    return date.setHours(hour, 0, 0, 0);
  };
  const times: [string, number][] = [
    ["Через час", now + 3_600_000],
    ["Сегодня вечером", inDays(0, 19)],
    ["Завтра утром", inDays(1, 9)],
    ["Через неделю", inDays(7, 9)],
  ];
  const options = times
    .filter(([, t]) => t > now && (!expires || t < expires))
    .sort((a, b) => a[1] - b[1]);
  return (
    <Sheet title="Отложить" close={close}>
      <p className="sh-p">
        {options.length
          ? "Карточка вернётся в очередь сама, если вопрос ещё открыт. Срок ответа останется прежним."
          : "До конца срока осталось меньше часа."}
      </p>
      {options.map(([label, at]) => (
        <button type="button" className="nd-time" key={label} onClick={() => select(at)}>
          {icons.clock}
          {label}
          <span>
            {days.format(at)} · {clock.format(at)}
          </span>
        </button>
      ))}
    </Sheet>
  );
}

export function Basis({ label, children }: { label: ReactNode; children: ReactNode }) {
  const [shown, setShown] = useState(false);
  const id = useId();
  const quotes = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (shown) quotes.current?.scrollIntoView({ block: "nearest" });
  }, [shown]);
  return (
    <>
      <button
        type="button"
        className="nd-basis"
        aria-expanded={shown}
        aria-controls={id}
        onClick={() => setShown(!shown)}
      >
        <i />
        <span>{label}</span>
        {icons.chev}
      </button>
      <div ref={quotes} id={id} className="nd-quotes" hidden={!shown}>
        {children}
      </div>
    </>
  );
}

type Comparison = { source: string; version: number; answer: Attempt | null; read?: () => void };

function Position({
  option,
  active,
  comparison,
  children,
}: {
  option: Omit<Option, "id">;
  active: boolean;
  comparison: Comparison;
  children: ReactNode;
}) {
  const { answer, source, version, read } = comparison;
  const effect = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (active) effect.current?.scrollIntoView({ block: "nearest" });
  }, [active, answer?.status]);
  const receipt =
    answer &&
    {
      sending: `Передаю в «${source}»…`,
      queued: `В очереди треда «${source}»`,
      sent: `Доставлено в «${source}»`,
      cancelled: "BB отменил отправку",
      uncertain: "BB не подтвердил передачу",
    }[answer.status];
  const failed = answer?.status === "cancelled" || answer?.status === "uncertain";
  const groups = Map.groupBy(option.basis ?? [], (entry) => entry.by);
  return (
    <div className={"nd-pos" + (active ? " on" : answer?.selected ? " off" : "")}>
      {children}
      <div ref={effect} role="status" className={failed ? "nd-effect bad" : "nd-effect"}>
        {active && (
          <>
            <b>
              {answer ? (
                <>
                  {receipt} · {clock.format(answer.at)}
                </>
              ) : (
                `Ещё не отправлено в «${source}»`
              )}
            </b>
            <span>{option.effect}</span>
            {answer && (
              <span>
                {failed
                  ? "Проверь тред перед повтором."
                  : answer.status === "sent"
                    ? "Выполнение пока не подтверждено."
                    : "Доставка и выполнение пока не подтверждены."}
              </span>
            )}
          </>
        )}
      </div>
      {Array.from(groups, ([by, entries]) => (
        <Basis
          key={by}
          label={
            <>
              <b>{by}</b> · {entries[0]!.reason}
              {entries.length > 1 && ` · ещё ${entries.length - 1}`}
            </>
          }
        >
          {entries.map(({ quote }, i) => (
            <blockquote key={i}>«{quote}»</blockquote>
          ))}
          <button type="button" disabled={!read} onClick={read}>
            {source} · Весь разбор · версия {version} {icons.chev}
          </button>
        </Basis>
      ))}
    </div>
  );
}

export function Choices({
  options,
  many,
  selected,
  onChange,
  disabled,
  title,
  form,
  own,
  comparison,
}: {
  comparison?: Comparison;
  options: (Omit<Option, "id"> & { preview?: string })[];
  many: boolean;
  selected: number[];
  onChange(next: number[]): void;
  disabled: boolean;
  title: string;
  form?: boolean;
  own?: { text?: string; edit(): void };
}) {
  return (
    <div className="nd-opts" role={many ? "group" : "radiogroup"} aria-label={title}>
      {options.map((o, i) => {
        const active = selected.includes(i);
        const option = (
          <button
            key={i}
            type="button"
            disabled={disabled}
            className={many ? "nd-opt step" : form ? "nd-opt radio" : "nd-opt"}
            role={many ? "checkbox" : "radio"}
            aria-checked={active}
            onClick={() =>
              onChange(active ? selected.filter((x) => x !== i) : many ? [...selected, i] : [i])
            }
          >
            <span className="k">
              {many ? icons.check : form ? null : ("АБВГДЕЖЗИК"[i] ?? i + 1)}
            </span>
            <span>
              <b>{o.label}</b>
              {o.detail && <small>{o.detail}</small>}
              {o.condition && <span className="nd-condition">{o.condition}</span>}
              {o.preview && <pre>{o.preview}</pre>}
            </span>
          </button>
        );
        return comparison ? (
          <Position key={i} active={active} comparison={comparison} option={o}>
            {option}
          </Position>
        ) : (
          option
        );
      })}
      {own && (
        <button
          className="nd-opt own"
          type="button"
          role={many ? "checkbox" : "radio"}
          aria-checked={!!own.text}
          onClick={own.edit}
          disabled={disabled}
        >
          <span className="k">{icons.pencil}</span>
          <span>
            <b>{own.text || "Свой ответ…"}</b>
          </span>
        </button>
      )}
    </div>
  );
}
