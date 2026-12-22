import { useEffect, useRef, useState } from "react";
import { counted, days } from "./board";
import { icons, Materials, sections, Sheet, SnapshotContent, token } from "./need-controls";
import { searchNeeds, type Hit, type NeedItem, type Queue } from "./need-queue";
import type { Snapshot } from "./needs";
import { Failure, useRun, type Actions } from "./screen";

function Result({ hit, actions }: { hit: Hit; actions: Actions }) {
  const { item, link, byUrl } = hit;
  const post = item.kind === "post" ? item.card : null;
  const [shown, setShown] = useState(false);
  const [details, setDetails] = useState("");
  const [file, setFile] = useState<{ title: string; snapshot: Snapshot }>();
  const [blocked, setBlocked] = useState(false);
  const { run, busy, error } = useRun();
  const materials = post && (post.files.length > 0 || (post.links?.length ?? 0) > 1);
  const open = (url: string) => setBlocked(!actions.openUrl(url));
  const read = (index: number, title: string) =>
    run(async () => {
      const snapshot = await actions.needFile({ id: item.id, version: item.version, index });
      if (index === -1) setDetails(snapshot.content);
      else setFile({ title, snapshot });
    });
  const facts = post
    ? [post.changed, post.context, post.tried, post.applied, post.remaining].filter(Boolean)
    : [];
  const toggle = () => {
    setShown(!shown);
    if (!shown && post?.details && !details && !busy) void read(-1, item.title);
  };
  if (file)
    return (
      <article className="nd-hit">
        <button type="button" className="nd-all" onClick={() => setFile(undefined)}>
          {icons.back}К карточке
        </button>
        <h4>{file.title}</h4>
        <SnapshotContent {...file} />
      </article>
    );
  return (
    <article className="nd-hit">
      <div className="nd-meta">
        <span className="nd-kind">{item.label}</span>
        <small>
          {sections[item.section]}
          {item.until && " до " + days.format(item.until)}
          {post && !post.automatic && " · Версия " + item.version}
        </small>
      </div>
      <h4>{item.title}</h4>
      <small>
        {link ? (
          <>
            {!byUrl && hit.caption ? <mark>{link.label}</mark> : link.label} ·{" "}
            {byUrl ? <mark>{link.url}</mark> : link.url}
          </>
        ) : (
          item.source
        )}
      </small>
      {post && post.summary !== item.title && (
        <p>
          {post.kind === "result" && <b>Вывод · </b>}
          {post.summary}
        </p>
      )}
      {item.kind === "review" && <p>{item.due.about}</p>}
      {item.kind === "stalled" && <p>{item.text}</p>}
      <div className="nd-hit-actions">
        {(facts.length > 0 || post?.details || materials) && (
          <button type="button" aria-expanded={shown} onClick={toggle}>
            Подробности {icons.chev}
          </button>
        )}
        {link && (
          <button type="button" onClick={() => open(link.url)}>
            Источник {icons.ext}
          </button>
        )}
      </div>
      {blocked && <p role="alert">BB не смог открыть ссылку на этом устройстве.</p>}
      {shown && (
        <>
          {facts.map((text, i) => (
            <p key={i}>{text}</p>
          ))}
          {busy && <p role="status">Загружаю разбор…</p>}
          {details && <p>{details}</p>}
          {materials && (
            <div className="nd-more">
              <Materials post={post} skip={link} open={open} read={busy ? undefined : read} />
            </div>
          )}
          <Failure error={error} />
        </>
      )}
    </article>
  );
}

export function NeedSearch({
  queue,
  current,
  actions,
  open,
  close,
}: {
  queue: Queue;
  current?: NeedItem;
  actions: Actions;
  open: boolean;
  close(): void;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const pasted = useRef(false);
  // eslint-disable-next-line react-hooks/purity -- only drops posts that have expired by the time the search is drawn
  const hits = open ? searchNeeds(queue, query, Date.now()) : [];
  const hit = hits.length === 1 ? hits[0] : hits.find((h) => token(h.item) === selected);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => {
    if (pasted.current && hits.length === 1) input.current?.blur();
    pasted.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new query counts: a queue refresh must not take the focus from the field
  }, [query]);
  if (!open) return null;
  const groups = Map.groupBy(hits, (h) => h.item.section + ":" + (h.link?.label ?? h.item.source));
  const hint = queue.loading
    ? "Загружаю очередь…"
    : query.trim().length < 2
      ? "Поиск во всех разделах на этом устройстве. Карточки останутся на месте."
      : !hits.length
        ? "Ничего не найдено. Проверь ссылку или имя."
        : hits.length === 1
          ? hit?.byUrl
            ? "1 совпадение по ссылке"
            : "1 совпадение"
          : counted(hits.length, "совпадение", "совпадения", "совпадений") + ". Выбери источник.";
  const back = !current
    ? "Закрыть"
    : current.kind === "post" && current.card.answer
      ? "К квитанции"
      : current.kind === "prompt" || (current.kind === "post" && current.card.kind === "question")
        ? "Вернуться к вопросу"
        : "Вернуться к карточке";
  return (
    <Sheet
      title="Поиск"
      close={close}
      footer={
        <button type="button" className="nd-b" onClick={close}>
          {back}
        </button>
      }
    >
      <label className="nd-find">
        {icons.search}
        <input
          ref={input}
          type="search"
          aria-label="Ссылка, автор или название"
          placeholder="Ссылка, автор или название"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onPaste={() => {
            pasted.current = true;
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelected("");
          }}
        />
      </label>
      <p className="nd-said" role="status">
        {hint}
        {queue.issue && " Очередь загружена не полностью."}
      </p>
      {hit ? (
        <>
          {hits.length > 1 && (
            <button className="nd-all" type="button" onClick={() => setSelected("")}>
              {icons.back}Все совпадения
            </button>
          )}
          <Result key={token(hit.item)} hit={hit} actions={actions} />
        </>
      ) : (
        hits.map(({ item, link }) => {
          const label = link?.label ?? item.source;
          const similar = groups.get(item.section + ":" + label)!.length > 1;
          return (
            <button
              type="button"
              className="nd-match"
              key={token(item)}
              onClick={() => setSelected(token(item))}
            >
              <small>
                {sections[item.section]} · {label}
                {similar && link && " · " + item.source + " · " + link.url}
              </small>
              <b>{item.title}</b>
            </button>
          );
        })
      )}
    </Sheet>
  );
}
