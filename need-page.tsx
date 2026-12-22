import { useEffect, useRef, useState } from "react";
import { VoiceAudio } from "./need-audio";
import { NeedCard } from "./need-card";
import { icons, QueueSheet, token } from "./need-controls";
import { NEED_CSS } from "./need-css";
import { InstructionBox, VoiceIntro } from "./need-instruction";
import { readNotice, type NeedItem, type Queue } from "./need-queue";
import { NeedSearch } from "./need-search";
import { hasPositions } from "./needs";
import { Voice, type VoiceState } from "./need-voice";
import type { Index } from "./nodes";
import { FirstRoot, I, message, type Actions } from "./screen";

let unsent: Record<string, { version: number; text: string }> = {};

export function NeedPage({ ix, queue, actions }: { ix: Index; queue: Queue; actions: Actions }) {
  const [selected, setSelected] = useState<NeedItem | null>(null);
  const [trail, setTrail] = useState<string[]>([]);
  const [tab, setTab] = useState<NeedItem["section"] | null>(null);
  const [notice, setNotice] = useState<{ text: string; restore?: NeedItem } | null>(null);
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState(unsent);
  const [searching, setSearching] = useState(false);
  const finder = useRef<HTMLButtonElement>(null);
  const [intro, setIntro] = useState(false);
  const [voice, setVoice] = useState<VoiceState | null>(null);
  const [session, setSession] = useState<Voice | null>(null);
  const audio = useRef<VoiceAudio | null>(null);
  const canMarkRead = useRef<(target: NeedItem) => boolean>(null);
  const locked = busy || !!voice;
  const all = [...queue.open, ...queue.later, ...queue.done];
  const passed = new Set(trail);
  const remaining = queue.open.filter((item) => !passed.has(token(item)));
  const latest = all.find((item) => item.id === selected?.id);
  const revised = selected && latest && latest.version !== selected.version ? latest : undefined;
  const stale = !!selected && !latest;
  const current = revised || stale ? selected! : (latest ?? remaining[0]);
  const key = current && token(current);
  const draft = current && drafts[current.id];
  const edit = (item: NeedItem, text: string) => {
    unsent = { ...unsent };
    if (text) unsent[item.id] = { text, version: item.version };
    else delete unsent[item.id];
    setDrafts(unsent);
  };
  const index = current ? queue.open.indexOf(revised ?? current) : -1;
  const section = voice && current ? queue[current.section] : queue.open;
  const offset = current ? section.indexOf(revised ?? current) + 1 : 0;
  const following =
    section.slice(offset).find((item) => !passed.has(token(item))) ??
    section.find((item) => item !== current && item !== revised && !passed.has(token(item)));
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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- pins the latest copy of the card, so it stays open after a queue refresh drops it
    if (!loading) setSelected(current ?? null);
  }, [current, loading]);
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
  const stop = (text = "Голосовой режим выключен.") => {
    audio.current?.close();
    audio.current = null;
    setSession(null);
    setVoice(null);
    setNotice({ text });
  };
  useEffect(() => {
    const hide = () => {
      if (audio.current) stop();
    };
    const changed = () => {
      if (document.hidden) hide();
    };
    window.addEventListener("pagehide", hide);
    document.addEventListener("visibilitychange", changed);
    return () => {
      window.removeEventListener("pagehide", hide);
      document.removeEventListener("visibilitychange", changed);
      audio.current?.close();
    };
  }, []);
  const start = async () => {
    if (audio.current || document.hidden) return;
    setIntro(false);
    setNotice(null);
    let mic: VoiceAudio | null = null;
    try {
      mic = new VoiceAudio();
      audio.current = mic;
      setVoice({ phase: "opening", hint: "Разреши доступ к микрофону в BB." });
      await mic.open(() => {
        if (audio.current === mic) stop("Микрофон отключён. Черновик сохранён.");
      });
      if (!mic.signal.aborted) setSession(new Voice(mic, actions, setVoice));
    } catch (cause) {
      if (audio.current === mic) stop("Не удалось включить микрофон. " + message(cause));
    }
  };
  const obsolete = stale || !!revised;
  useEffect(() => {
    if (obsolete && audio.current && !session?.sending)
      stop("Карточка изменилась. Проверь черновик перед отправкой.");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the change of the card counts: the end of a send is handled by the voice session
  }, [obsolete]);
  useEffect(() => {
    const mic = audio.current;
    if (!mic) return;
    if (!current || obsolete || (draft && draft.version !== current.version)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- stop() closes the microphone, which cannot be done during render
      stop("Карточка изменилась. Проверь черновик перед отправкой.");
      return;
    }
    if (!session) return;
    session
      .card(
        current,
        draft?.text ?? "",
        (text) => {
          if (!mic.signal.aborted) edit(current, text);
        },
        previous >= 0,
        !!following,
        () => canMarkRead.current?.(current) === true,
      )
      .then((result) => {
        if (mic.signal.aborted) return;
        if (result === "back") back();
        else if (result === "next" || result === "read") {
          if (result === "read") next(readNotice);
          else if (following || current.section === "open") next();
          if (!following) stop("Раздел пройден. Микрофон выключен.");
        } else stop();
      })
      .catch((cause) => {
        if (!mic.signal.aborted) stop("Голосовой режим выключен. " + message(cause));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one voice run per card: a rerun on a queue refresh would read the card again and lose the dictation
  }, [session, key]);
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
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- arrow keys bubble here from the buttons of the pane, which itself takes no focus
    <div
      className="nd-pane"
      onKeyDown={(e) => {
        if (
          e.altKey ||
          e.ctrlKey ||
          e.metaKey ||
          e.shiftKey ||
          locked ||
          searching ||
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
            ref={finder}
            className="ibtn nd-finder"
            disabled={locked}
            aria-label="Поиск по всем разделам"
            title="Поиск по всем разделам"
            onClick={() => setSearching(true)}
          >
            {icons.search}
            <span>Поиск</span>
          </button>
          {current && (
            <button
              className="ibtn"
              type="button"
              aria-label={voice ? "Выключить голосовой режим" : "Голосовой режим"}
              title="Голосовой режим"
              aria-pressed={!!voice}
              disabled={busy || loading || obsolete}
              onClick={() => (voice ? stop() : setIntro(true))}
            >
              {icons.mic}
            </button>
          )}
          <button
            type="button"
            className="ibtn"
            aria-label="Вернуться к предыдущей"
            disabled={previous < 0 || locked}
            onClick={back}
          >
            {icons.back}
          </button>
          <button
            type="button"
            className="nd-count"
            aria-label="Вся очередь"
            disabled={locked}
            onClick={() => setTab(current?.section ?? "open")}
          >
            {icons.list}
            {label}
          </button>
          <button
            type="button"
            className="ibtn"
            aria-label="Дальше"
            disabled={locked || !current || loading}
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
          voicing={!!voice}
          canMarkRead={canMarkRead}
          composer={
            <InstructionBox
              item={current}
              actions={actions}
              voice={voice}
              stop={() => stop()}
              text={draft?.text ?? ""}
              edit={(text) => edit(current, text)}
              sent={
                current.kind === "post" && hasPositions(current.card)
                  ? (text) => setNotice({ text })
                  : next
              }
              disabled={busy}
              obsolete={obsolete}
              setBusy={setBusy}
            />
          }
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
                ? `Карточек в очереди — ${total}. К ним можно вернуться.`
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
                  Пройти ещё раз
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
      <NeedSearch
        key={"find-" + key}
        open={searching}
        queue={queue}
        current={current}
        actions={actions}
        close={() => {
          setSearching(false);
          requestAnimationFrame(() => finder.current?.focus());
        }}
      />
      {intro && !obsolete && (
        <VoiceIntro actions={actions} start={start} close={() => setIntro(false)} />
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
