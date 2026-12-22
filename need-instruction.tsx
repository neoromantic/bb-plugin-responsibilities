import { useEffect, useRef, useState } from "react";
import { icons, Sheet } from "./need-controls";
import { delivered, instruction, reference, type NeedItem } from "./need-queue";
import { secretInput, type Address } from "./needs";
import { phases, type VoiceState } from "./need-voice";
import { message, type Actions } from "./screen";

export function VoiceIntro({
  actions,
  start,
  close,
}: {
  actions: Actions;
  start(): void;
  close(): void;
}) {
  const unsupported =
    !window.isSecureContext ||
    !navigator.mediaDevices?.getUserMedia ||
    !window.AudioContext ||
    !window.AudioWorkletNode;
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(
    unsupported ? "Открой BB по HTTPS в браузере с поддержкой микрофона и Web Audio." : "",
  );
  useEffect(() => {
    if (unsupported) return;
    actions
      .voiceReady()
      .then(() => setReady(true))
      .catch((cause) => setError(message(cause)));
  }, [actions, unsupported]);
  return (
    <Sheet
      title="Голосовой режим"
      close={close}
      footer={
        <>
          <button type="button" className="nd-b no" onClick={close}>
            Отмена
          </button>
          <button type="button" className="nd-b pri" onClick={start} disabled={!ready}>
            Включить
          </button>
        </>
      }
    >
      <p className="sh-p">
        BB читает вслух и личные заметки. После сигнала диктуй поручение. Услышишь текст и число.
        Скажи «отправить» и это число или «исправить».
      </p>
      <p className="sh-p">
        Можно сказать «пропустить», «отложить на час», «назад», «повтори», «стоп». На карточке с
        кнопкой «Прочитано» скажи «прочитано». Автору ничего не уйдёт, вернуть можно из «Разобрано».
        Во время чтения микрофон выключен.
      </p>
      <p className="sh-p">
        Речь распознаётся на Mac с BB. С телефона звук идёт туда через защищённое соединение BB. Не
        диктуй секреты. При выходе микрофон выключится.
      </p>
      {error && <p role="alert">{error}</p>}
    </Sheet>
  );
}

type Props = {
  item: NeedItem;
  actions: Actions;
  text: string;
  edit(text: string): void;
  sent(text: string): void;
  disabled: boolean;
  obsolete: boolean;
  setBusy(value: boolean): void;
  voice: VoiceState | null;
  stop(): void;
};

export function InstructionBox({
  item,
  actions,
  text,
  edit,
  sent,
  disabled,
  obsolete,
  setBusy,
  voice,
  stop,
}: Props) {
  const [address, setAddress] = useState<Address>();
  const [choose, setChoose] = useState(false);
  const [picked, setPicked] = useState("");
  const [focus, setFocus] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [checked, setChecked] = useState(false);
  const sending = useRef(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const open = !!(text || focus || error || voice || choose);
  const uncertain = item.receipt?.status === "uncertain";
  const sensitive = secretInput.test(text.trim());

  const voicing = !!voice;
  useEffect(() => {
    if (!open || voicing || obsolete) return;
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the old address must go before the new lookup, or a send could reach the old thread
    setAddress(undefined);
    setPicked("");
    actions
      .needAddress(reference(item))
      .then((value) => {
        if (active) setAddress(value);
      })
      .catch((cause) => {
        if (active) setError(message(cause));
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a queue refresh makes a new item for the same card: asking again would drop the picked recipient
  }, [open, voicing, obsolete, retry]);

  useEffect(() => {
    const field = box.current;
    if (!field) return;
    const resize = () => {
      field.style.height = "";
      if (text) field.style.height = field.scrollHeight + "px";
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [text, open]);

  const target = address?.direct ?? address?.owners.find((t) => t.id === picked);
  const recipient = voice ? voice.recipient : target?.title;
  const canSend =
    !voice &&
    !obsolete &&
    !disabled &&
    !!target &&
    !!text.trim() &&
    text.length <= 2000 &&
    !sensitive &&
    item.receipt?.status !== "sending" &&
    (!uncertain || checked);
  const send = async () => {
    if (!canSend || sending.current) return;
    sending.current = true;
    setError("");
    setBusy(true);
    try {
      const answer = await actions.answerNeed(
        instruction(item, target.id, text, !address!.direct, checked),
      );
      if (answer.status === "sent" || answer.status === "queued") {
        edit("");
        sent(delivered[answer.status] + " · " + target.title);
      } else setError(delivered[answer.status]);
    } catch (cause) {
      setError(message(cause));
      setRetry((n) => n + 1);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  const hint = obsolete
    ? "Карточка изменилась. Черновик сохранён."
    : item.kind === "prompt" || target?.waiting
      ? "Форма останется открыта. Подтверждения и секреты — только в BB."
      : item.kind === "day" || item.kind === "review"
        ? "Обзор останется без изменений."
        : item.kind === "post" && item.card.choices
          ? "Уйдёт только текст. Выбор и одобрение — отдельно."
          : "Тред получит только поручение.";
  return (
    <div
      className={"nd-say" + (open ? " open" : "")}
      onFocus={() => setFocus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false);
      }}
    >
      {voice && (
        <div className="nd-voice" data-phase={voice.phase} role="status">
          <div className="v-top">
            <i />
            <b>{phases[voice.phase]}</b>
            {voice.code && <strong>{voice.code}</strong>}
            <button type="button" onClick={stop}>
              Стоп
            </button>
          </div>
          <div className="v-line">{voice.hint}</div>
          {voice.heard && <small>Услышал «{voice.heard}»</small>}
        </div>
      )}
      {open && !obsolete && (
        <div className="nd-to">
          Кому{" "}
          <b>
            {recipient ??
              (address || (voice && voice.phase !== "opening") ? "Получатель не выбран" : "…")}
          </b>
          {!voice && address && !address.direct && address.owners.length > 0 && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setChoose(true)}
            >
              {picked ? "Изменить" : "Выбрать"}
            </button>
          )}
        </div>
      )}
      {open && !voice && !obsolete && address && !address.direct && (
        <p className="nd-warnl">
          {address.owners.length
            ? "Автор недоступен. Выбранный владелец получит только текст поручения."
            : "Нет доступных владельцев. Сохрани текст или проверь адресатов позже."}
        </p>
      )}
      <div className="nd-box">
        {icons.pencil}
        <textarea
          ref={box}
          aria-label="Поручение"
          placeholder={
            voice
              ? "Здесь появится поручение"
              : item.receipt
                ? "Ещё поручение…"
                : "Напиши поручение…"
          }
          rows={1}
          maxLength={2000}
          readOnly={!!voice || disabled}
          value={text}
          onChange={(e) => {
            edit(e.target.value);
            if (address) setError("");
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
        />
        {open && !voice && !obsolete && (
          <button
            className="nd-send"
            aria-label="Отправить поручение"
            type="button"
            disabled={!canSend}
            onMouseDown={(e) => e.preventDefault()}
            onClick={send}
          >
            Отправить <kbd>⌘↵</kbd>
          </button>
        )}
      </div>
      {!voice && open && (
        <>
          <p className="nd-prov">{hint}</p>
          {sensitive && (
            <p role="alert">Похоже на секрет или код. Введи его в защищённой форме BB.</p>
          )}
          {text.length > 2000 && <p role="alert">Сократи поручение до 2000 знаков.</p>}
          {uncertain && (
            <label className="nd-warnl">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
              />
              Я проверил тред и даю новое поручение
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          {!obsolete &&
            ((!address && error) || (address && !address.direct && !address.owners.length)) && (
              <button
                type="button"
                className="nd-s"
                onClick={() => {
                  setError("");
                  setRetry((n) => n + 1);
                }}
              >
                Проверить адресатов
              </button>
            )}
        </>
      )}
      {choose && address && (
        <Sheet title="Кому отправить поручение" close={() => setChoose(false)}>
          <p className="sh-p">
            Автор недоступен. Выбери действующего владельца. Содержимое карточки останется здесь.
          </p>
          <div className="nd-whom">
            {address.owners.map((t) => (
              <button
                type="button"
                key={t.id}
                className="nd-chip"
                aria-pressed={picked === t.id}
                onClick={() => {
                  setPicked(t.id);
                  setChoose(false);
                  box.current?.focus();
                }}
              >
                {t.title}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}
