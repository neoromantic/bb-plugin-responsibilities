import { useEffect, useState } from "react";
import { NeedCard } from "./need-card";
import { icons, QueueSheet, token } from "./need-controls";
import { NEED_CSS } from "./need-css";
import type { NeedItem, Queue } from "./need-queue";
import type { Index } from "./nodes";
import { FirstRoot, I, message, type Actions } from "./screen";

export function NeedPage({ ix, queue, actions }: { ix: Index; queue: Queue; actions: Actions }) {
  const [selected, setSelected] = useState<NeedItem | null>(null);
  const [trail, setTrail] = useState<string[]>([]);
  const [tab, setTab] = useState<NeedItem["section"] | null>(null);
  const [notice, setNotice] = useState<{ text: string; restore?: NeedItem } | null>(null);
  const [busy, setBusy] = useState(false);
  const all = [...queue.open, ...queue.later, ...queue.done];
  const passed = new Set(trail);
  const remaining = queue.open.filter((item) => !passed.has(token(item)));
  const latest = all.find((item) => item.id === selected?.id);
  const revised =
    selected?.kind === "post" && latest && latest.version !== selected.version ? latest : undefined;
  const stale = !!selected && !latest;
  const current = revised || stale ? selected! : (latest ?? remaining[0]);
  const key = current && token(current);
  const index = current ? queue.open.indexOf(revised ?? current) : -1;
  const following =
    queue.open.slice(index + 1).find((item) => !passed.has(token(item))) ??
    remaining.find((item) => item !== current && item !== revised);
  const total = queue.open.length;
  const loading = queue.loading && !selected;
  const previous = trail.findLastIndex((k) => k !== key && all.some((item) => token(item) === k));
  const show = (item: NeedItem | undefined) => {
    if (key && item !== current) setTrail([...trail, key]);
    setSelected(item ?? null);
    setTab(null);
    setNotice(null);
  };
  useEffect(() => {
    if (!loading) setSelected(current ?? null);
  }, [key, loading]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4800);
    return () => clearTimeout(timer);
  }, [notice]);
  const back = () => {
    if (previous < 0 || busy) return;
    setSelected(all.find((item) => token(item) === trail[previous])!);
    setTrail(trail.slice(0, previous));
    setNotice(null);
  };
  const next = (text?: string, restore?: NeedItem) => {
    show(following);
    if (text) setNotice({ text, restore });
  };
  const restore = async (item: NeedItem) => {
    setBusy(true);
    try {
      await actions.moveNeed({ id: item.id, version: item.version, move: "restore" });
      setSelected(item);
      setTrail(trail.filter((k) => k !== token(item)));
      setNotice(null);
    } catch (cause) {
      setNotice({ text: message(cause) });
    } finally {
      setBusy(false);
    }
  };
  const label = loading
    ? "…"
    : !current
      ? total
        ? `Осталось ${total}`
        : "Пусто"
      : index >= 0
        ? `${index + 1} из ${total}`
        : stale
          ? "Закрыто"
          : current.section === "later"
            ? "Отложено"
            : "Разобрано";

  return (
    <div
      className="nd-pane"
      onKeyDown={(e) => {
        if (
          e.altKey ||
          e.ctrlKey ||
          e.metaKey ||
          e.shiftKey ||
          busy ||
          tab ||
          (e.target as HTMLElement).closest("dialog,textarea,input,[contenteditable=true]")
        )
          return;
        if (e.key === "ArrowLeft") back();
        if (e.key === "ArrowRight" && current) next();
      }}
    >
      <style>{NEED_CSS}</style>
      <div className="c-head nd-head">
        <div className="tt">
          <h2>{I.user}Нужен ты</h2>
        </div>
        <div className="nd-nav">
          <button
            type="button"
            className="ibtn"
            aria-label="Вернуться к предыдущей"
            disabled={previous < 0 || busy}
            onClick={back}
          >
            {icons.back}
          </button>
          <button
            type="button"
            className="nd-count"
            aria-label="Вся очередь"
            disabled={busy}
            onClick={() => setTab(current?.section ?? "open")}
          >
            {icons.list}
            {label}
          </button>
          <button
            type="button"
            className="ibtn"
            aria-label="Дальше"
            disabled={busy || !current || loading}
            onClick={() => next()}
          >
            {icons.chev}
          </button>
        </div>
      </div>
      {queue.issue && (
        <div role="status" className="nd-issue">
          {queue.issue}
        </div>
      )}
      {loading ? (
        <div className="nd-empty" role="status">
          Загружаю очередь…
        </div>
      ) : current ? (
        <NeedCard
          key={key}
          item={current}
          ix={ix}
          actions={actions}
          busy={busy}
          setBusy={setBusy}
          open={queue.open}
          after={following}
          next={next}
          list={() => setTab("open")}
          revised={revised}
          stale={stale}
          replace={show}
        />
      ) : (
        <div className="nd-scroll">
          <div className="nd-empty">
            <div className="mk">{total ? icons.list : icons.check}</div>
            <h3>
              {total
                ? "Очередь пройдена"
                : queue.issue
                  ? "Очередь загружена не полностью"
                  : "Никто не ждёт"}
            </h3>
            <p>
              {total
                ? `Пропущено карточек — ${total}. Они остались в очереди.`
                : "Всё, что решено без тебя, — в журнале."}
            </p>
            <div className="acts">
              {total > 0 ? (
                <button
                  className="nd-b pri"
                  type="button"
                  onClick={() => {
                    setTrail([]);
                    setSelected(null);
                  }}
                >
                  Пройти пропущенные
                </button>
              ) : (
                <button className="nd-b" type="button" onClick={() => actions.go("journal")}>
                  Журнал
                </button>
              )}
              <button
                className="nd-b"
                type="button"
                onClick={() => setTab(total ? "open" : "done")}
              >
                {total ? "Вся очередь" : "Разобрано"}
              </button>
              {queue.later.length > 0 && (
                <button className="nd-b" type="button" onClick={() => setTab("later")}>
                  Отложено · {queue.later.length}
                </button>
              )}
            </div>
            {!ix.board.nodes.length && <FirstRoot actions={actions} />}
          </div>
        </div>
      )}
      {tab && (
        <QueueSheet
          queue={queue}
          initial={tab}
          current={current}
          close={() => setTab(null)}
          choose={show}
        >
          {!ix.board.nodes.length && <FirstRoot actions={actions} />}
        </QueueSheet>
      )}
      {notice && (
        <div className="nd-toast" role="status">
          <span>{notice.text}</span>
          {notice.restore && (
            <button type="button" disabled={busy} onClick={() => restore(notice.restore!)}>
              Вернуть
            </button>
          )}
        </div>
      )}
    </div>
  );
}
