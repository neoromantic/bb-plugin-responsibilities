import { useEffect, useState } from "react";
import { counted, type Board } from "./board";
import { SourceDirectory } from "./source-directory";
import type { SubscriptionRevision } from "./contract";
import { Head, I, message, type Actions } from "./screen";
import {
  byTopic,
  channel,
  delivery,
  fileSource,
  family,
  shortScope,
  threadName,
  type Monitor,
  type Subscription,
} from "./subscription-labels";

type Navigation = Pick<Actions, "go" | "openThread" | "subscriptionHistory">;
type View = "subscriptions" | "sources";
const dateTime = new Intl.DateTimeFormat("ru", { dateStyle: "short", timeStyle: "short" });
const timestamp = (seconds: number) => dateTime.format(seconds * 1000);
const address = (view: View, key: string) => `monitoring/${view}/${key}`;
const interests = (n: number) => counted(n, "интерес", "интереса", "интересов");

function History({
  sub,
  monitors,
  actions,
}: {
  sub: Subscription;
  monitors: Monitor[];
  actions: Navigation;
}) {
  const [rows, setRows] = useState<SubscriptionRevision[]>();
  const [error, setError] = useState("");
  const { subscriptionHistory } = actions;
  useEffect(() => {
    let current = true;
    subscriptionHistory(sub.thread, sub.name).then(
      (result) => {
        if (!current) return;
        setRows(result);
        setError("");
      },
      (cause) => {
        if (current) setError(message(cause));
      },
    );
    return () => {
      current = false;
    };
  }, [subscriptionHistory, sub.thread, sub.name, sub.revision]);
  if (error) return <p role="alert">История недоступна · {error}</p>;
  if (!rows) return <p role="status">Загрузка истории…</p>;
  if (!rows.length) return <p>История пуста.</p>;
  return (
    <ol className="revision-list">
      {rows.map((row) => (
        <li key={row.revision}>
          <strong>Версия {row.revision}</strong> · {timestamp(row.at)}
          <p>{row.scope}</p>
          <small>
            {row.sources
              .map((id) => channel(id, monitors, row.sources.length === 1 ? row.scope : ""))
              .join(", ") || byTopic}{" "}
            · {delivery[row.tier]}
            {row.exact && " · Каждое событие"}
          </small>
        </li>
      ))}
    </ol>
  );
}

function Interest({
  sub,
  monitors,
  actions,
}: {
  sub: Subscription;
  monitors: Monitor[];
  actions: Navigation;
}) {
  const [history, setHistory] = useState(false);
  return (
    <article className="interest">
      <h4>{shortScope(sub.scope)}</h4>
      <dl className="interest-facts">
        <div>
          <dt>Где искать</dt>
          <dd>
            {sub.sources.length
              ? sub.sources.map((id) => {
                  const label = channel(id, monitors, sub.sources.length === 1 ? sub.scope : "");
                  return monitors.some((s) => s.name === id) ? (
                    <button
                      type="button"
                      className="monitor-link"
                      key={id}
                      onClick={() => actions.go(address("sources", id))}
                    >
                      {label} {I.chev}
                    </button>
                  ) : (
                    <span key={id}>{label}</span>
                  );
                })
              : byTopic}
          </dd>
        </div>
        <div>
          <dt>Когда сообщать</dt>
          <dd>
            {sub.sources.length > 0 && sub.sources.every((id) => fileSource(id))
              ? delivery.pull
              : delivery[sub.tier]}
          </dd>
        </div>
      </dl>
      {!sub.sources.length && (
        <p className="channel-note">Изменения файлов подключаются отдельно: назови папку.</p>
      )}
      {sub.sources.some((id) => fileSource(id)) &&
        sub.sources.some((id) => !fileSource(id)) &&
        sub.tier !== "pull" && <p className="channel-note">Изменения файлов остаются до чтения.</p>}
      <details
        className="interest-more"
        onToggle={(event) => {
          if (!event.currentTarget.open) setHistory(false);
        }}
      >
        <summary>Подробности</summary>
        <p className="full-scope">{sub.scope}</p>
        <p className="monitor-meta">
          Подписка · {sub.name}
          {sub.revision !== undefined && ` · Версия ${sub.revision}`}
          {sub.updatedAt !== undefined && ` · ${timestamp(sub.updatedAt)}`}
        </p>
        {sub.pending > 0 && <p>К чтению · {sub.pending}</p>}
        {sub.revision !== undefined && (
          <button
            type="button"
            className="monitor-link"
            aria-expanded={history}
            onClick={() => setHistory(!history)}
          >
            История изменений
          </button>
        )}
        {history && <History sub={sub} monitors={monitors} actions={actions} />}
      </details>
    </article>
  );
}

export function ThreadSubscriptions({
  board,
  threadId,
  actions,
}: {
  board: Board;
  threadId: string;
  actions: Navigation;
}) {
  const subs = board.subscriptions.filter((sub) => sub.thread === threadId);
  return (
    <section className="k-sec">
      <h4>
        Подписки треда <span>{subs.length}</span>
      </h4>
      {subs.length ? (
        subs.map((sub) => (
          <Interest key={sub.name} sub={sub} monitors={board.monitors} actions={actions} />
        ))
      ) : (
        <p>У этого треда пока нет подписок.</p>
      )}
    </section>
  );
}

type DirectoryItem = { id: string; title: string; subtitle: string; search: string };
function searchText(sub: Subscription, monitors: Monitor[]) {
  const scope = sub.sources.length === 1 ? sub.scope : "";
  return [sub.name, sub.scope, ...sub.sources.map((id) => channel(id, monitors, scope))]
    .join(" ")
    .toLocaleLowerCase("ru");
}

function TaskDirectory({
  board,
  selected,
  actions,
}: {
  board: Board;
  selected: string | null;
  actions: Navigation;
}) {
  const [query, setQuery] = useState("");
  const monitors = board.monitors;
  const threads = Map.groupBy(board.subscriptions, (sub) => sub.thread);
  const items: DirectoryItem[] = [...threads].map(([id, rules]) => {
    const channels = [
      ...new Set(
        rules.flatMap((sub) => (sub.sources.length ? sub.sources.map(family) : ["Подбор по теме"])),
      ),
    ];
    return {
      id,
      title: threadName(board, id),
      subtitle: channels.join(" · "),
      search: rules.map((sub) => searchText(sub, monitors)).join(" "),
    };
  });
  items.sort((a, b) => a.title.localeCompare(b.title, "ru"));
  const needle = query.trim().toLocaleLowerCase("ru");
  const visible = items.filter((item) =>
    `${item.title} ${item.subtitle} ${item.search}`.toLocaleLowerCase("ru").includes(needle),
  );
  const active =
    visible.find((item) => item.id === selected) ?? (needle || !selected ? visible[0] : undefined);
  const rules = active && threads.get(active.id);
  const selectedRules =
    needle && rules
      ? rules.toSorted(
          (a, b) =>
            Number(searchText(b, monitors).includes(needle)) -
            Number(searchText(a, monitors).includes(needle)),
        )
      : rules;
  const placeholder = "Найти тред или тему";
  return (
    <div className="monitor-workspace">
      <div className={`monitor-grid${selected ? " has-selection" : ""}`}>
        <aside className="monitor-directory">
          <div className="directory-tools">
            <h3>
              Треды <span>{visible.length}</span>
            </h3>
            <input
              type="search"
              className="search"
              placeholder={placeholder}
              aria-label={placeholder}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <nav aria-label="Треды">
            {visible.map((item) => (
              <button
                key={item.id}
                type="button"
                className="directory-item"
                aria-current={active?.id === item.id ? "true" : undefined}
                onClick={() => actions.go(address("subscriptions", item.id))}
              >
                <strong>{item.title}</strong>
                <small>{item.subtitle}</small>
              </button>
            ))}
          </nav>
          {!visible.length && (
            <p className="empty">{needle ? "Совпадений нет." : "Подписок пока нет."}</p>
          )}
        </aside>
        <section className="monitor-detail" key={active?.id}>
          <button
            className="monitor-back btn sm"
            type="button"
            onClick={() => actions.go("monitoring/subscriptions")}
          >
            ← Треды
          </button>
          {active && selectedRules && (
            <>
              <header className="task-heading">
                <h2>{active.title}</h2>
                {active.title !== active.id && (
                  <button
                    className="btn sm"
                    type="button"
                    onClick={() => actions.openThread(active.id)}
                  >
                    Открыть тред {I.out}
                  </button>
                )}
              </header>
              <h3 className="monitor-section">
                Что ему нужно <span>{interests(selectedRules.length)}</span>
              </h3>
              {selectedRules.map((sub) => (
                <Interest key={sub.name} sub={sub} monitors={monitors} actions={actions} />
              ))}
            </>
          )}
          {!active && selected && !needle && <p>У этого треда пока нет подписок.</p>}
        </section>
      </div>
    </div>
  );
}

export function Monitoring({
  board,
  now,
  view,
  selected,
  actions,
}: {
  board: Board;
  now: number;
  view: View;
  selected: string | null;
  actions: Navigation;
}) {
  return (
    <>
      <Head title={<>{I.activity}Мониторинг</>}>
        <div className="seg gv monitor-tabs" role="group" aria-label="Раздел мониторинга">
          {(["subscriptions", "sources"] as const).map((key) => (
            <button
              type="button"
              key={key}
              className={key === view ? "on" : ""}
              aria-pressed={key === view}
              onClick={() => actions.go(`monitoring/${key}`)}
            >
              {key === "subscriptions" ? "Подписки" : "Источники"}
            </button>
          ))}
        </div>
      </Head>
      {view === "sources" ? (
        <SourceDirectory board={board} now={now} selected={selected} actions={actions} />
      ) : (
        <TaskDirectory board={board} selected={selected} actions={actions} />
      )}
    </>
  );
}
