import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { clock, counted, sameDay, type Board } from "./board";
import { I, type Actions } from "./screen";
import { channel, family, threadName, type Monitor } from "./subscription-labels";

type Navigation = Pick<Actions, "go" | "openThread">;
const groups = ["Веб", "Переписка", "Работа", "Другие"] as const;
type Group = (typeof groups)[number];
const groupKey = (name: Group) => "group/" + name;
const collapsedKey = "responsibilities.monitoring.collapsedSources";
const dateTime = new Intl.DateTimeFormat("ru", { dateStyle: "short", timeStyle: "short" });

function groupFor(id: string) {
  switch (family(id)) {
    case "Веб":
      return "Веб";
    case "Gmail":
    case "Почта":
    case "Telegram":
    case "WhatsApp":
    case "Messenger":
      return "Переписка";
    case "GitHub":
    case "Linear":
    case "Заметки":
    case "Файлы":
    case "Напоминание":
    case "Состояние сервиса":
    case "Изменения":
      return "Работа";
    default:
      return "Другие";
  }
}

function title(source: Monitor) {
  if (source.label) return source.label;
  return source.name.startsWith("web:") ? source.name.slice(4) : channel(source.name, []);
}

const addressed = (s: Monitor) => s.explicitOnly || s.pullOnly;
const reasons: Record<string, string> = {
  offline: "Нет сети",
  network: "Не удалось подключиться",
  timeout: "Источник не ответил вовремя",
  rate_limit: "Сервис ограничил частоту запросов",
  upstream: "Сервис временно недоступен",
  auth: "Проблема с доступом",
  config: "Ошибка настройки",
  schema: "Изменился формат данных",
  executable: "Не удалось запустить проверку",
};

const statusOf = (source: Monitor) => source.status;

function statusText(source: Monitor, now: number) {
  switch (statusOf(source)) {
    case "pending":
      return "Ждёт первой проверки";
    case "ok":
      return "Проверка прошла";
    case "retrying": {
      if (source.nextRetry == null || source.nextRetry * 1000 <= now) return "Ожидает повтора";
      const at = source.nextRetry * 1000;
      return sameDay(at, now) ? `Повтор в ${clock.format(at)}` : `Повтор · ${dateTime.format(at)}`;
    }
    case "error":
      return "Ошибка источника";
  }
}

function Source({
  board,
  source,
  now,
  actions,
}: {
  board: Board;
  source: Monitor;
  now: number;
  actions: Navigation;
}) {
  const owner = board.nodes.find((node) => node.key === source.owner);
  const subscribers = Map.groupBy(
    board.subscriptions.filter((sub) => sub.sources.includes(source.name)),
    (sub) => sub.thread,
  );
  const status = statusOf(source);
  const retry = status === "retrying" || status === "error";
  const reason = retry && source.reason && reasons[source.reason];
  const showRetryTime =
    source.nextRetry != null &&
    (status === "error" || (status === "retrying" && source.nextRetry * 1000 <= now));
  return (
    <>
      <h2>{title(source)}</h2>
      <p className="source-subtitle">
        {groupFor(source.name)} · {addressed(source) ? "По явной подписке" : "Общий канал"}
      </p>
      <dl className="interest-facts source-facts">
        <div>
          <dt>Состояние при последней проверке</dt>
          <dd className={status === "error" ? "monitor-error" : undefined}>
            {statusText(source, now)}
            {reason && ` · ${reason}`}
          </dd>
        </div>
        <div>
          <dt>Последняя успешная проверка</dt>
          <dd>{source.healthy === null ? "Пока нет" : dateTime.format(source.healthy * 1000)}</dd>
        </div>
        {retry && source.lastAttempt != null && (
          <div>
            <dt>Последняя попытка</dt>
            <dd>{dateTime.format(source.lastAttempt * 1000)}</dd>
          </div>
        )}
        {showRetryTime && (
          <div>
            <dt>Повтор назначен на</dt>
            <dd>{dateTime.format(source.nextRetry! * 1000)}</dd>
          </div>
        )}
        <div>
          <dt>Отвечает за источник</dt>
          <dd>
            {owner ? (
              <button
                className="monitor-link"
                type="button"
                onClick={() =>
                  actions.go(`${owner.kind === "responsibility" ? "n" : "v"}/${owner.key}`)
                }
              >
                {owner.title} {I.chev}
              </button>
            ) : board.subscriptionTitles?.[source.owner] ? (
              <button
                className="monitor-link"
                type="button"
                onClick={() => actions.openThread(source.owner)}
              >
                {threadName(board, source.owner)} {I.out}
              </button>
            ) : (
              source.owner || "Не указан"
            )}
          </dd>
        </div>
        <div>
          <dt>Интервал проверки</dt>
          <dd>
            {source.interval % 60 === 0 ? `${source.interval / 60} мин` : `${source.interval} с`}
          </dd>
        </div>
      </dl>
      <h3 className="monitor-section">Явные подписчики</h3>
      <p className="source-explanation">
        {addressed(source)
          ? "По явной подписке. События доступны тредам, которые выбрали этот источник."
          : "Из общих каналов система также подбирает события по теме. Здесь показаны треды, которые выбрали этот источник явно."}
      </p>
      {subscribers.size ? (
        <ul className="subscriber-list">
          {[...subscribers].map(([thread, rules]) => (
            <li key={thread}>
              <button
                type="button"
                className="monitor-link"
                onClick={() => actions.go(`monitoring/subscriptions/${thread}`)}
              >
                {threadName(board, thread)} {I.chev}
              </button>
              <small>{counted(rules.length, "интерес", "интереса", "интересов")}</small>
            </li>
          ))}
        </ul>
      ) : (
        <p>Явных подписчиков пока нет.</p>
      )}
      <details className="interest-more">
        <summary>Данные источника</summary>
        <code>{source.name}</code>
        {status === "error" && source.error && source.error !== source.reason && (
          <p>{source.error}</p>
        )}
        {source.failures > 0 && <p>Неудачных попыток подряд · {source.failures}</p>}
      </details>
    </>
  );
}

export function SourceDirectory({
  board,
  now,
  selected,
  actions,
}: {
  board: Board;
  now: number;
  selected: string | null;
  actions: Navigation;
}) {
  const [query, setQuery] = useState("");
  const [closed, setClosed] = useState(
    () => new Set(globalThis.localStorage?.getItem(collapsedKey)?.split("|").filter(Boolean)),
  );
  const [focus, setFocus] = useState("");
  const grid = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const tree = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const previous = useRef(selected);
  const typeahead = useRef({ text: "", at: 0 });
  const monitors = board.monitors;
  const tick = monitors[0]?.lastTick;
  const stale = tick != null && now - tick * 1000 >= 6 * 60_000;
  const needle = query.trim().toLocaleLowerCase("ru");
  const all = groups
    .map((group) => ({
      group,
      rows: monitors
        .filter((s) => groupFor(s.name) === group)
        .sort((a, b) => title(a).localeCompare(title(b), "ru")),
    }))
    .filter((section) => section.rows.length);
  const grouped = all
    .map(({ group, rows }) => ({
      group,
      open: Boolean(needle) || !closed.has(group),
      rows: needle
        ? rows.filter((source) => {
            const owner =
              board.nodes.find((node) => node.key === source.owner)?.title ??
              board.subscriptionTitles?.[source.owner];
            return [source.name, title(source), group, family(source.name), source.owner, owner]
              .join(" ")
              .toLocaleLowerCase("ru")
              .includes(needle);
          })
        : rows,
    }))
    .filter((section) => section.rows.length);
  const visible = grouped.flatMap((section) => section.rows);
  const active = selected ? monitors.find((source) => source.name === selected) : all[0]?.rows[0];
  const keys = grouped.flatMap(({ group, rows, open }) => [
    groupKey(group),
    ...(open ? rows.map((s) => s.name) : []),
  ]);
  const tabStop = keys.includes(focus)
    ? focus
    : active && keys.includes(active.name)
      ? active.name
      : keys[0];
  const element = (key: string) =>
    tree.current?.querySelector<HTMLElement>(`[data-source-key="${CSS.escape(key)}"]`);
  const narrow = () => grid.current !== null && grid.current.clientWidth <= 600;
  function choose(id: string, replace = false) {
    actions.go(`monitoring/sources/${id}`, replace);
  }
  useEffect(() => {
    const old = previous.current;
    previous.current = selected;
    if (selected && narrow()) back.current?.focus();
    if (old && !selected) (element(old) ?? search.current)?.focus();
  }, [selected]);
  function toggle(group: Group) {
    if (needle) return;
    const next = new Set(closed);
    if (!next.delete(group)) next.add(group);
    setClosed(next);
    globalThis.localStorage?.setItem(collapsedKey, [...next].join("|"));
  }
  function move(key: string | undefined) {
    if (!key) return;
    element(key)?.focus();
    if (!key.startsWith("group/") && !narrow()) choose(key, true);
  }
  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    const item = (event.target as HTMLElement).closest<HTMLElement>("[data-source-key]");
    const key = item?.dataset.sourceKey;
    if (!key || event.ctrlKey || event.metaKey || event.altKey) return;
    const index = keys.indexOf(key);
    const section = grouped.find(
      (g) => groupKey(g.group) === key || g.rows.some((s) => s.name === key),
    );
    if (!section) return;
    const header = key === groupKey(section.group);
    switch (event.key) {
      case "ArrowDown":
        move(keys[index + 1]);
        break;
      case "ArrowUp":
        move(keys[index - 1]);
        break;
      case "Home":
        move(keys[0]);
        break;
      case "End":
        move(keys.at(-1));
        break;
      case "ArrowRight":
        if (header && !section.open) toggle(section.group);
        else if (header) move(section.rows[0]?.name);
        break;
      case "ArrowLeft":
        if (!header) move(groupKey(section.group));
        else if (section.open) toggle(section.group);
        break;
      case " ":
      case "Enter":
        if (header) toggle(section.group);
        else choose(key);
        break;
      default: {
        if (event.key.length !== 1 || event.key === "/") return;
        // eslint-disable-next-line react-hooks/purity -- runs on a key press, not during render
        const now = Date.now();
        const text =
          (now - typeahead.current.at < 650 ? typeahead.current.text : "") +
          event.key.toLocaleLowerCase("ru");
        typeahead.current = { text, at: now };
        move(
          [...keys.slice(index + 1), ...keys.slice(0, index + 1)].find((k) =>
            element(k)?.dataset.title?.toLocaleLowerCase("ru").startsWith(text),
          ),
        );
      }
    }
    event.preventDefault();
    event.stopPropagation();
  }
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- / and Escape bubble here from the search field, the tree and the buttons
    <div
      className="monitor-workspace source-workspace"
      onKeyDown={(e) => {
        if (
          e.key === "/" &&
          e.target !== search.current &&
          !e.metaKey &&
          !e.ctrlKey &&
          !(selected && narrow())
        ) {
          e.preventDefault();
          e.stopPropagation();
          search.current?.focus();
        }
        if (e.key === "Escape" && (query || (selected && narrow()))) {
          e.preventDefault();
          e.stopPropagation();
          if (selected && narrow()) actions.go("monitoring/sources");
          else if (query) {
            setQuery("");
            search.current?.focus();
          }
        }
      }}
    >
      {!board.collector && (
        <p className="source-freshness">Сборщик выключен — новые сигналы не собираются.</p>
      )}
      {board.collector && monitors.length > 0 && (
        <p className="source-freshness">
          {tick == null
            ? "Время последнего запуска проверок неизвестно"
            : `${stale ? "Нет свежих данных · последний запуск проверок" : "Проверки · последний запуск"} · ${dateTime.format(tick * 1000)}`}
        </p>
      )}
      <div ref={grid} className={`monitor-grid source-grid${selected ? " has-selection" : ""}`}>
        <aside className="monitor-directory">
          <div className="directory-tools">
            <h3>
              Источники{" "}
              <span>{needle ? `${visible.length} из ${monitors.length}` : monitors.length}</span>
            </h3>
            <input
              ref={search}
              type="search"
              className="search"
              aria-label="Найти источник"
              placeholder="Найти источник"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  e.stopPropagation();
                  move(visible[0] && keys.includes(visible[0].name) ? visible[0].name : keys[0]);
                }
              }}
            />
          </div>
          {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- focus is on the treeitems, one of which is always the tab stop */}
          <div
            className="source-tree"
            role="tree"
            ref={tree}
            aria-label="Источники"
            onKeyDown={keyboard}
            onFocus={(e) => setFocus((e.target as HTMLElement).dataset.sourceKey ?? "")}
          >
            {grouped.map(({ group, rows, open }) => {
              const key = groupKey(group);
              const problem = !open && rows.some((source) => statusOf(source) === "error");
              const waiting = !open && rows.some((source) => statusOf(source) === "retrying");
              const groupStatus = problem
                ? "Есть ошибка источника"
                : waiting
                  ? "Есть источники в ожидании повтора"
                  : "";
              const current = !open && rows.some((s) => s.name === active?.name);
              return (
                <div
                  className="source-section"
                  role="treeitem"
                  aria-expanded={open}
                  aria-label={[`${group}, ${rows.length}`, groupStatus].filter(Boolean).join(" · ")}
                  key={group}
                  tabIndex={tabStop === key ? 0 : -1}
                  data-source-key={key}
                  data-title={group}
                >
                  {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events -- the treeitem around it has the focus, and the tree handles Enter, Space and arrows */}
                  <div
                    className={`source-group${current ? " contains-current" : ""}`}
                    onClick={() => {
                      element(key)?.focus();
                      toggle(group);
                    }}
                  >
                    {I.chev}
                    <span>{group}</span>
                    {groupStatus && (
                      <span
                        className={problem ? "monitor-error" : "source-wait"}
                        title={groupStatus}
                        aria-hidden="true"
                      >
                        {problem ? "⚠" : "↻"}
                      </span>
                    )}
                    <small>{rows.length}</small>
                  </div>
                  {open && (
                    <div role="group">
                      {rows.map((source) => {
                        const name = title(source);
                        const mode = addressed(source) ? "По явной подписке" : "Общий канал";
                        const status = statusOf(source);
                        const description = [name, mode, statusText(source, now)].join(" · ");
                        return (
                          <button
                            type="button"
                            role="treeitem"
                            key={source.name}
                            className="source-row"
                            aria-label={description}
                            title={description}
                            data-source-key={source.name}
                            data-title={name}
                            aria-selected={source.name === active?.name}
                            tabIndex={tabStop === source.name ? 0 : -1}
                            onClick={() => choose(source.name)}
                          >
                            <span>{name}</span>
                            {status === "error" && (
                              <small className="monitor-error" aria-hidden="true">
                                ⚠
                              </small>
                            )}
                            {status === "retrying" && (
                              <small className="source-wait" aria-hidden="true">
                                ↻
                              </small>
                            )}
                            {addressed(source) && (
                              <small className="source-explicit" aria-hidden="true" title={mode}>
                                ◇
                              </small>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {!visible.length && (
            <p className="empty">{needle ? "Совпадений нет." : "Источников пока нет."}</p>
          )}
        </aside>
        <section className="monitor-detail">
          <button
            ref={back}
            className="monitor-back btn sm"
            type="button"
            onClick={() => actions.go("monitoring/sources")}
          >
            ← Источники
          </button>
          {active ? (
            <Source key={active.name} board={board} source={active} now={now} actions={actions} />
          ) : (
            selected && <p>Этого источника больше нет в реестре.</p>
          )}
        </section>
      </div>
    </div>
  );
}
