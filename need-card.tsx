import {
  Fragment,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { clock, counted, days, questions as questionCount } from "./board";
import {
  Choices,
  groups,
  icon,
  icons,
  Materials,
  Sheet,
  SnapshotContent,
  Snooze,
  token,
} from "./need-controls";
import {
  advice,
  hasPositions,
  receiptText,
  type Attempt,
  type Card,
  type Choice,
  type FormAnswer,
  type Snapshot,
} from "./needs";
import {
  answered,
  asksForDecision,
  delivered,
  readButton,
  readNotice,
  type NeedItem,
} from "./need-queue";
import { daysAgo, type Index } from "./nodes";
import { Failure, I, useRun, type Actions } from "./screen";
import { ReviewFields } from "./values";

const facts = {
  summary: "Вывод",
  context: "Контекст",
  tried: "Попробовали",
  applied: "Внедрили",
  remaining: "Осталось",
};
const statusText = {
  sending: "Идёт отправка",
  sent: "Ответ доставлен в тред",
  queued: "Ответ в очереди треда",
  uncertain: "BB не подтвердил доставку. Проверь тред перед повтором",
  cancelled: "BB отменил отправку. Проверь тред",
};

function Receipt({ answer }: { answer: Attempt }) {
  const failed = answer.status === "uncertain" || answer.status === "cancelled";
  return (
    <div className={failed ? "nd-state bad" : "nd-state ok"}>
      {failed ? I.warn : answer.status === "sent" ? icons.check : icons.clock}
      <div>
        <b>
          {statusText[answer.status]} · {clock.format(answer.at)}
        </b>
        <small>{receiptText(answer)}</small>
      </div>
    </div>
  );
}

function QuestionNote({ card }: { card: Card }) {
  const excerpt = [card.context, card.remaining].filter(Boolean).join(" ");
  const text = card.listed ? excerpt.replace(card.listed, "").trim() : excerpt;
  if (!text) return null;
  const sentences = text.split(/(?<=[.!?]) +/);
  const limit =
    /(?:^|\s)(?:если|лишь при|только|при условии|иначе|без этого|unless|only if|provided that)(?:\s|[.,:])/i;
  const reasons = sentences.filter((line) => !limit.test(line));
  return (
    <>
      {!!reasons.length && (
        <p className="nd-lead">
          {reasons.map((line, i) => (
            <Fragment key={i}>
              {i > 0 && " "}
              {advice.test(line) ? <b>{line}</b> : line}
            </Fragment>
          ))}
        </p>
      )}
      {sentences
        .filter((line) => limit.test(line))
        .map((line, i) => (
          <p key={i} className="nd-condition">
            {line}
          </p>
        ))}
    </>
  );
}

function Facts({ card }: { card: Card }) {
  const fields = (Object.keys(facts) as Card["lead"][]).filter(
    (key) => card[key] && key !== card.lead && card[key] !== card.title,
  );
  if (!fields.length && !card.outcome) return null;
  return (
    <ul className="nd-facts">
      {fields.map((key) => (
        <li key={key}>
          <b>{key === "summary" && card.kind === "question" ? "Вопрос" : facts[key]}</b> ·{" "}
          {card[key]}
        </li>
      ))}
      {card.outcome && (
        <li>
          <b>Подтверждено</b> · по ответу на версию {card.outcome.version} · {card.outcome.proof}
        </li>
      )}
    </ul>
  );
}

const sendLabel = (label?: string) =>
  label && label.length <= 14 ? `Отправить «${label}»` : "Отправить ответ";

type Props = {
  ix: Index;
  actions: Actions;
  item: NeedItem;
  open: NeedItem[];
  after?: NeedItem;
  next(text?: string, restore?: NeedItem): void;
  list(): void;
  busy: boolean;
  setBusy(value: boolean): void;
  revised?: NeedItem;
  stale: boolean;
  replace(item: NeedItem): void;
  composer: ReactNode;
  voicing: boolean;
  canMarkRead: Ref<(target: NeedItem) => boolean>;
};

export function NeedCard({
  ix,
  actions,
  item,
  open,
  next,
  list,
  after,
  busy,
  setBusy,
  revised,
  stale,
  replace,
  composer,
  voicing,
  canMarkRead,
}: Props) {
  const post = item.kind === "post" ? item.card : null;
  const compare = !!post && hasPositions(post);
  const scroll = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const area = scroll.current!;
    const bar = dock.current!;
    const fit = () => {
      area.style.scrollPaddingBottom = bar.offsetHeight + 12 + "px";
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);
  const thread =
    item.kind === "post" ? item.card.threadId : "threadId" in item ? item.threadId : null;
  const form = item.kind === "prompt" ? item.form : null;
  const questions = form?.questions;
  const { id, version, section } = item;
  const [answers, setAnswers] = useState<FormAnswer["answers"]>(
    () => questions?.map(() => ({ selected: [] })) ?? [],
  );
  const [picked, setPicked] = useState<string[]>([]);
  const selected =
    post?.choices?.options.flatMap((o, i) => (picked.includes(o.id) ? [i] : [])) ?? [];
  const [focus, setFocus] = useState<ReadonlySet<string>>(new Set());
  const [ratings, setRatings] = useState<ReadonlyMap<string, number>>(new Map());
  const [sheet, setSheet] = useState<"reply" | "snooze" | "undo" | null>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [file, setFile] = useState<{ title: string; snapshot: Snapshot } | null>(null);
  const [blockedLink, setBlockedLink] = useState(false);
  const { error, run } = useRun();
  const act = (fn: () => Promise<unknown>) => {
    setBusy(true);
    return run(fn).finally(() => setBusy(false));
  };
  const close = () => {
    if (!busy) setSheet(null);
  };
  const move = (value: "read" | "restore" | number) =>
    act(async () => {
      await actions.moveNeed({ id, version, move: value });
      setSheet(null);
      if (value !== "restore")
        next(
          value === "read"
            ? readNotice
            : `Отложено до ${days.format(value)}, ${clock.format(value)}.`,
          item,
        );
    });
  const send = (choice: Choice) =>
    act(async () => {
      const answer = await actions.answerNeed({ id, version, choice });
      setSheet(null);
      setDraft("");
      if (
        !(compare && choice.action === "select") &&
        (answer.status === "sent" || answer.status === "queued")
      )
        next(statusText[answer.status]);
    });
  const read = (index: number, title: string) =>
    act(async () => {
      setFile({ title, snapshot: await actions.needFile({ id, version, index }) });
    });
  const openThread = () => {
    if (thread) actions.openThread(thread);
  };
  const active = section === "open" && !busy && !revised && !stale;
  const canRespond =
    item.kind === "post" && item.available && item.card.kind !== "bookmark" && !post?.retired;
  const readAt = readButton(item, selected.length > 0);
  useImperativeHandle(
    canMarkRead,
    () => (target) => active && !!readAt && token(item) === token(target),
  );
  const canUndo = canRespond && post?.applied && post.undo && !post.answer;
  const expires = post?.expiresAt ?? form?.expires;
  const choices = post?.choices;
  const multiple = choices?.mode === "many";
  const authors = [...new Set(choices?.options.flatMap((o) => o.basis?.map((b) => b.by) ?? []))];
  const steps = counted(selected.length, "шаг", "шага", "шагов");
  const options = choices && (
    <>
      {(choices.split || choices.condition) && (
        <div className="nd-split">
          {choices.split && (
            <p>
              <b>
                {authors.length === 2
                  ? `«${authors[0]}» и «${authors[1]}»`
                  : counted(authors.length, "позиция", "позиции", "позиций")}{" "}
                расходятся.
              </b>{" "}
              {choices.split}
            </p>
          )}
          {choices.condition && (
            <p className="nd-condition">Для всех вариантов · {choices.condition}</p>
          )}
        </div>
      )}
      <Choices
        many={multiple}
        title="Варианты ответа"
        options={choices.options}
        selected={
          post.answer
            ? choices.options.flatMap((o, index) => (o.id === post.answer?.selected ? [index] : []))
            : selected
        }
        comparison={
          compare
            ? {
                source: item.source,
                version,
                answer: post.answer,
                read:
                  busy || revised || stale
                    ? undefined
                    : () => read(-1, `Разбор · ${item.source} · версия ${version}`),
              }
            : undefined
        }
        onChange={(indexes) => setPicked(indexes.map((i) => choices.options[i]!.id))}
        disabled={!active || !canRespond || !!post?.answer}
      />
      {active && canRespond && !post.answer && (
        <button className="nd-own" type="button" onClick={() => setSheet("reply")}>
          {icons.pencil}Свой ответ…
        </button>
      )}
    </>
  );
  const button = (text: ReactNode, onClick: () => void, style = "pri", hold = false) => (
    <button
      type="button"
      disabled={busy || hold}
      className={`nd-b ${hold ? "hold" : style}`}
      onClick={onClick}
    >
      {text}
    </button>
  );
  const small = (text: ReactNode, onClick: () => void) => (
    <button type="button" className="nd-s" disabled={busy} onClick={onClick}>
      {text}
    </button>
  );
  const later = small("Отложить", () => setSheet("snooze"));
  const skip = small("Пропустить", () => next("Карточка осталась в очереди."));
  const source = button(<>{icons.ext}Открыть тред</>, openThread);
  let main: ReactNode;
  let secondary: ReactNode = (
    <>
      {later}
      {skip}
    </>
  );
  if (busy) {
    main = button(
      <>
        <span className="spin" />
        Подожди…
      </>,
      () => {},
    );
    secondary = null;
  } else if (stale) {
    main = button("Дальше", () => next());
    secondary = thread && small("Открыть тред", openThread);
  } else if (revised) {
    main = button(`Показать версию ${revised.version}`, () => replace(revised));
    secondary = skip;
  } else if (section !== "open") {
    main = button("Дальше", () => next());
    const restore = small("Вернуть в очередь", () => move("restore"));
    secondary = post?.retired ? null : post?.answer ? (
      <>
        {section === "done" && !answered(post) && restore}
        {canRespond && small("Исправить ответ", () => setSheet("reply"))}
        {small("Открыть тред", openThread)}
      </>
    ) : item.kind === "day" && item.today.done ? (
      small("Отменить обзор", () => act(actions.reviewUndo))
    ) : (
      restore
    );
  } else if (item.kind === "day") {
    main = button(
      "Готово",
      () =>
        act(async () => {
          await actions.review([...focus], [...ratings]);
          next("Обзор дня записан.");
        }),
      "pri",
      !focus.size && !ratings.size,
    );
  } else if (item.kind === "review") {
    main = button("Начать с проводником", () => act(() => actions.guide({ review: item.due.id })));
  } else if (questions && form) {
    const left = questions.filter(
      (q, i) => q.required && !answers[i]!.selected.length && !answers[i]!.freeText?.trim(),
    ).length;
    const hint =
      questions.length === 1
        ? questions[0]!.options.length
          ? "Выбери ответ"
          : "Напиши ответ"
        : `Ещё ${questionCount(left)}`;
    secondary = (
      <>
        {later}
        {small("Открыть тред", openThread)}
        {skip}
      </>
    );
    main = button(
      left
        ? hint
        : sendLabel(
            questions.length === 1 && !questions[0]!.multiSelect && answers[0]!.selected.length
              ? questions[0]!.options[answers[0]!.selected[0]!]!.label
              : undefined,
          ),
      () =>
        act(async () => {
          await actions.answerPrompt({
            id: form.id,
            threadId: form.threadId,
            version: form.at,
            answers: answers.map(({ selected, freeText }) =>
              freeText?.trim() ? { selected, freeText: freeText.trim() } : { selected },
            ),
          });
          next("BB принял ответ.");
        }),
      "pri",
      !!left,
    );
  } else if (!post || readAt === "secondary") {
    main = source;
    if (readAt === "secondary")
      secondary = (
        <>
          {later}
          {small("Прочитано", () => move("read"))}
          {skip}
        </>
      );
  } else {
    const decline =
      canRespond &&
      !post.automatic &&
      (post.kind === "initiative" || choices) &&
      button("Отказать", () => send({ action: "decline" }), "no");
    const reply = () => setSheet("reply");
    const approve =
      choices && selected.length
        ? button(
            multiple ? `Одобрить ${steps}` : sendLabel(choices.options[selected[0]!]!.label),
            () => send({ action: "select", ids: selected.map((i) => choices.options[i]!.id) }),
          )
        : null;
    main = (
      <>
        {decline}
        {approve ??
          (readAt === "primary"
            ? button("Прочитано", () => move("read"))
            : choices
              ? button(multiple ? "Отметь шаги" : "Выбери ответ", () => {}, "hold", true)
              : button("Написать ответ", reply))}
      </>
    );
    secondary = (
      <>
        {later}
        {post.automatic && small("Уже решено", () => move("read"))}
        {canRespond && !choices && readAt === "primary" && small("Свой ответ", reply)}
        {skip}
      </>
    );
  }
  const state =
    item.kind === "day" && item.today.done
      ? "Обзор записан"
      : section === "done"
        ? "Прочитано"
        : item.until
          ? `Отложено до ${days.format(item.until)}, ${clock.format(item.until)}`
          : null;
  const opened = ix.now - item.at;
  const why =
    item.band === "waits" && opened > 60_000
      ? `ждёт ${opened < 3_600_000 ? Math.floor(opened / 60_000) + " мин" : opened < 86_400_000 ? Math.floor(opened / 3_600_000) + " ч" : Math.floor(opened / 86_400_000) + " дн."}`
      : groups[item.band].toLowerCase();
  const origin = (
    <>
      <span role="img" aria-label={item.label}>
        {icon(item)}
      </span>
      <span>
        {item.source} ·{" "}
        {daysAgo(item.at, ix.now) === 0 ? clock.format(item.at) : days.format(item.at)}
      </span>
    </>
  );
  return (
    <>
      <div className="nd-scroll" ref={scroll}>
        <article className="nd-card" data-band={section === "open" ? item.band : ""}>
          <div className={stale ? "nd-body past" : "nd-body in"} inert={voicing}>
            {!!open.length && (
              <button
                type="button"
                className="nd-rib"
                onClick={list}
                aria-label="Показать очередь"
                disabled={busy}
              >
                {open.slice(0, 13).map((it) => (
                  <i key={token(it)} className={`${it.band[0]}${it === item ? " on" : ""}`} />
                ))}
                {open.length > 13 && <i className="more" />}
              </button>
            )}
            {revised && (
              <div className="nd-state upd">
                {icons.up}
                <span>Автор обновил карточку. Ниже прежняя версия.</span>
              </div>
            )}
            {stale && (
              <div className="nd-state">
                {icons.check}
                <span>Карточка больше не активна.</span>
              </div>
            )}
            {post?.answer
              ? !(compare && post.answer.selected) && <Receipt answer={post.answer} />
              : state && (
                  <div className="nd-state">
                    {item.until ? icons.clock : icons.check}
                    <span>{state}</span>
                  </div>
                )}
            {item.receipt && (
              <div
                className={
                  ["cancelled", "uncertain"].includes(item.receipt.status)
                    ? "nd-state bad"
                    : "nd-state ok"
                }
              >
                {item.receipt.status === "sent" ? icons.check : icons.clock}
                <div>
                  <b>
                    {delivered[item.receipt.status]} · {clock.format(item.receipt.at)}
                  </b>
                  <button
                    type="button"
                    className="nd-s"
                    onClick={() => actions.openThread(item.receipt!.recipient)}
                  >
                    Открыть тред
                  </button>
                </div>
              </div>
            )}
            {post?.changed && (
              <div className="nd-state upd">
                {icons.up}
                <div>
                  <b>Обновлено · версия {version}</b> {post.changed}
                  {post.previous && (
                    <small>
                      {statusText[post.previous.status]} · {receiptText(post.previous)}
                    </small>
                  )}
                </div>
              </div>
            )}
            <div className="nd-meta">
              {thread ? (
                <button type="button" className="nd-from" onClick={openThread} title="Открыть тред">
                  {origin}
                </button>
              ) : (
                <div className="nd-from">{origin}</div>
              )}
              {section === "open" && <span className="nd-why">{why}</span>}
            </div>
            <h3 className="nd-title">{item.title}</h3>
            {expires && !post?.automatic && (
              <p className="nd-said">
                До {days.format(expires)}, {clock.format(expires)}
              </p>
            )}
            {item.kind === "day" && (
              <ReviewFields
                ix={ix}
                today={item.today}
                picked={focus}
                setPicked={setFocus}
                states={ratings}
                setStates={setRatings}
              />
            )}
            {item.kind === "review" && <p className="nd-lead">{item.due.about}</p>}
            {item.kind === "stalled" && <p className="nd-lead">{item.text}</p>}
            {item.kind === "prompt" &&
              (questions ? (
                <>
                  {item.text && <p className="nd-lead">{item.text}</p>}
                  {questions.map((q, i) => {
                    const answer = answers[i]!;
                    const update = (value: typeof answer) =>
                      setAnswers(answers.map((a, j) => (i === j ? value : a)));
                    return (
                      <div key={q.id}>
                        {i > 0 && <h4 className="nd-h2">{q.prompt}</h4>}
                        {q.multiSelect && (
                          <p className="nd-said">Можно выбрать несколько вариантов.</p>
                        )}
                        {q.options.length > 0 ? (
                          <Choices
                            title={q.prompt}
                            many={q.multiSelect}
                            options={q.options.map((o) => ({
                              label: o.label,
                              detail: o.description,
                              preview: o.preview,
                            }))}
                            selected={answer.selected}
                            disabled={!active}
                            own={
                              q.allowFreeText
                                ? {
                                    text: answer.freeText,
                                    edit: () => {
                                      setEditing(i);
                                      setDraft(answer.freeText ?? "");
                                    },
                                  }
                                : undefined
                            }
                            onChange={(selected) =>
                              update(q.multiSelect ? { ...answer, selected } : { selected })
                            }
                          />
                        ) : (
                          q.allowFreeText && (
                            <textarea
                              className="nd-ta"
                              placeholder="Свой ответ"
                              aria-label={`Ответ · ${q.prompt}`}
                              maxLength={2000}
                              value={answer.freeText ?? ""}
                              disabled={!active}
                              onChange={(e) => update({ ...answer, freeText: e.target.value })}
                            />
                          )
                        )}
                      </div>
                    );
                  })}
                </>
              ) : (
                <div className="nd-note">
                  {icons.lock}
                  <span>{item.text}</span>
                </div>
              ))}
            {post && (
              <>
                {post.automatic ? (
                  <QuestionNote card={post} />
                ) : (
                  post[post.lead] !== item.title && <p className="nd-lead">{post[post.lead]}</p>
                )}
                {asksForDecision(post) && options}
                {!post.automatic && <Facts card={post} />}
                {!asksForDecision(post) && options}
                {canUndo && active && (
                  <div className="nd-rev">
                    <div className="t">
                      <b>Можно запросить откат</b>
                      <small>{post.undo!.action}</small>
                    </div>
                    <button className="btn" type="button" onClick={() => setSheet("undo")}>
                      {icons.undo}Откатить…
                    </button>
                  </div>
                )}
                <div className="nd-more">
                  {post.details && (
                    <button
                      type="button"
                      disabled={busy || !!revised || stale}
                      onClick={() => read(-1, "Подробный разбор")}
                    >
                      {icons.file}
                      <b>Подробный разбор</b>
                      {icons.chev}
                    </button>
                  )}
                  <Materials
                    post={post}
                    read={busy || revised || stale ? undefined : read}
                    open={(url) => setBlockedLink(!actions.openUrl(url))}
                  />
                  <button type="button" onClick={openThread}>
                    {icons.q}
                    <span>
                      <b>Тред «{item.source}»</b>
                      {item.kind === "post" && !item.available && (
                        <small>Проверь получателя поручения</small>
                      )}
                    </span>
                    {icons.ext}
                  </button>
                </div>
                {blockedLink && <p role="alert">BB не смог открыть ссылку на этом устройстве.</p>}
              </>
            )}
          </div>
          {!sheet && <Failure error={error} />}
          <div className="nd-dock" ref={dock}>
            {!voicing && (
              <div className="nd-acts">
                <div className="nd-pri">{main}</div>
                {secondary && <div className="nd-sec">{secondary}</div>}
              </div>
            )}
            {!post?.retired && composer}
          </div>
        </article>
        {after && !voicing && (
          <button type="button" className="nd-nextup" disabled={busy} onClick={() => next()}>
            Дальше
            <span>
              {after.label} · {after.title}
            </span>
            {icons.chev}
          </button>
        )}
      </div>
      {editing !== null && questions && !stale && (
        <Sheet
          title="Свой ответ"
          close={() => setEditing(null)}
          footer={
            <>
              {button("Отмена", () => setEditing(null), "no")}
              {button("Готово", () => {
                const text = draft.trim();
                setAnswers(
                  answers.map((a, i) =>
                    i === editing
                      ? {
                          selected: questions[i]!.multiSelect || !text ? a.selected : [],
                          freeText: text,
                        }
                      : a,
                  ),
                );
                setEditing(null);
              })}
            </>
          }
        >
          <p className="sh-p">{questions[editing]!.prompt}</p>
          <textarea
            className="nd-ta"
            aria-label="Твой ответ"
            maxLength={2000}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <p className="sh-p">Текст останется на карточке до отправки всей формы.</p>
        </Sheet>
      )}
      {sheet === "snooze" && !stale && !revised && (
        <Snooze close={close} select={move} expires={expires} />
      )}
      {sheet === "reply" && !stale && !revised && canRespond && post && (
        <Sheet
          title={post.answer ? "Исправить ответ" : "Свой ответ"}
          close={close}
          footer={
            <>
              {button("Отмена", close, "no")}
              {button(
                "Отправить",
                () =>
                  send(
                    post.answer
                      ? {
                          action: "correct",
                          text: draft.trim(),
                          revision: post.answer.revision + 1,
                        }
                      : { action: "reply", text: draft.trim() },
                  ),
                "pri",
                !draft.trim(),
              )}
            </>
          }
        >
          <div className="nd-to">
            Кому <b>{item.source}</b>
          </div>
          <textarea
            className="nd-ta"
            aria-label="Твой ответ"
            maxLength={2000}
            value={draft}
            placeholder="Напиши, как поступить"
            onChange={(e) => setDraft(e.target.value)}
          />
          <p className="sh-p">
            {post.answer
              ? "Исправление уйдёт новым сообщением. Предыдущий ответ останется в треде."
              : choices
                ? "Уйдёт только твой текст. Ни один вариант не будет выбран."
                : "Тред получит только этот текст."}
          </p>
          <Failure error={error} />
        </Sheet>
      )}
      {sheet === "undo" && !stale && !revised && canUndo && post?.undo && (
        <Sheet
          title="Запросить откат?"
          close={close}
          footer={
            <>
              {button("Отмена", close, "no")}
              {button("Запросить откат", () => send({ action: "undo", confirm: true }), "danger")}
            </>
          }
        >
          <dl className="nd-kv">
            <dt>Изменение</dt>
            <dd>{post.applied}</dd>
            <dt>Отменить</dt>
            <dd>{post.undo.action}</dd>
            <dt>Проверено</dt>
            <dd>{post.undo.proof}</dd>
            <dt>Условие</dt>
            <dd>{post.undo.condition}</dd>
          </dl>
          <p className="sh-p">
            Тред «{item.source}» сначала проверит условие и безопасность отмены. Результат будет в
            треде.
          </p>
          <Failure error={error} />
        </Sheet>
      )}
      {file && (
        <Sheet title={file.title} close={() => setFile(null)}>
          <SnapshotContent {...file} />
        </Sheet>
      )}
    </>
  );
}
