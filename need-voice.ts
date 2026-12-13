import type { VoiceAudio } from "./need-audio";
import { delivered, instruction, reference, type NeedItem } from "./need-queue";
import { secretInput, sensitive } from "./needs";
import type { Actions } from "./screen";

const tens = [
  "",
  "",
  "двадцать",
  "тридцать",
  "сорок",
  "пятьдесят",
  "шестьдесят",
  "семьдесят",
  "восемьдесят",
  "девяносто",
];
const ones = ["", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
function words(code: number) {
  return tens[Math.floor(code / 10)] + " " + ones[code % 10];
}

export const phases = {
  opening: "Включаю микрофон",
  speak: "Читаю",
  listen: "Слушаю",
  recognize: "Распознаю",
  confirm: "Жду фразу",
  send: "Отправляю",
};

export type VoiceState = {
  phase: keyof typeof phases;
  hint: string;
  recipient?: string;
  code?: number;
  heard?: string;
};

type VoiceActions = Pick<
  Actions,
  "needAddress" | "voiceRead" | "voiceHear" | "answerNeed" | "moveNeed"
>;

export class Voice {
  sending = false;
  private codes = Array.from({ length: 72 }, (_, i) => 21 + i + Math.floor(i / 9));
  private first = true;
  private taught = false;
  private taughtRead = false;

  constructor(
    private audio: Pick<VoiceAudio, "signal" | "play" | "listen">,
    private actions: VoiceActions,
    private show: (state: VoiceState) => void,
  ) {}

  private async say(text: string, recipient?: string, heard?: string) {
    const { signal } = this.audio;
    signal.throwIfAborted();
    this.show({ phase: "speak", hint: text, recipient, heard });
    for (const part of text.match(/.{1,400}(?:\s|$)|.{1,400}/gs) ?? []) {
      if (!part.trim()) continue;
      const wav = await this.actions.voiceRead(part.trim());
      signal.throwIfAborted();
      await this.audio.play(wav);
      signal.throwIfAborted();
    }
  }

  async card(
    item: NeedItem,
    draft: string,
    edit: (text: string) => void,
    canBack: boolean,
    hasNext: boolean,
    canRead: () => boolean,
  ) {
    const { signal } = this.audio;
    this.sending = false;
    const { direct } = await this.actions.needAddress(reference(item));
    signal.throwIfAborted();
    const secure = item.kind === "prompt" && !item.form?.questions;
    const blocked = item.receipt?.status === "uncertain" || item.receipt?.status === "sending";
    const recipient = direct?.title;
    const lead =
      item.kind === "post"
        ? item.card[item.card.lead]
        : item.kind === "review"
          ? item.due.about
          : "";
    const description = [
      item.label,
      item.title,
      lead && !sensitive.test(lead) && lead !== item.title && lead,
    ]
      .filter(Boolean)
      .join(". ")
      .replace(/([.?!])\./g, "$1");
    const brief = secure
      ? "Защищённый запрос. Ответь в BB."
      : sensitive.test(description) || secretInput.test(item.title)
        ? "Проверь карточку на экране."
        : description.length > 230
          ? description.slice(0, 230) + "…"
          : description;
    const intro = [
      brief,
      !direct
        ? "Адресата выбери на экране. Могу сохранить черновик."
        : !secure && "Кому. " + recipient + (direct.waiting ? ". Форма останется открыта." : "."),
      blocked && "Проверь предыдущее поручение в треде.",
    ]
      .filter(Boolean)
      .join(" ");
    let prompt = intro;
    let mode: "command" | "dictate" | "append" | "confirm" =
      draft && !secure ? "confirm" : "command";
    if (this.first && !secure && !draft) prompt += " Диктуй поручение.";
    if (this.first) prompt += " Команды. Пропустить, отложить на час, назад, повтори, стоп.";
    this.first = false;
    let heard = "";
    let misses = 0;
    for (;;) {
      let code: number | undefined;
      if (mode === "confirm") {
        if (
          !direct ||
          blocked ||
          secretInput.test(draft) ||
          sensitive.test(draft) ||
          draft.length > 2000
        ) {
          prompt +=
            " Черновик не отправлен. Проверь его на экране. Скажи исправить или пропустить.";
          mode = "dictate";
        } else {
          if (!this.codes.length) {
            await this.say("Закончу здесь. Включи голос снова, чтобы продолжить.");
            return "stop";
          }
          const random = crypto.getRandomValues(new Uint32Array(1))[0]!;
          code = this.codes.splice(random % this.codes.length, 1)[0]!;
          prompt += ` Для «${recipient}». ${draft.replace(/[.]+$/, "")}. Число ${words(code)}. Скажи «отправить» и это число.`;
          if (!this.taught) prompt += " Или исправить, добавить, отмена.";
          this.taught = true;
        }
      }
      if (!this.taughtRead && mode === "command" && canRead()) {
        prompt += " Здесь можно сказать «прочитано».";
        this.taughtRead = true;
      }
      await this.say(prompt.trim(), recipient, heard);
      const offerRead = mode === "command" && canRead();
      this.show({
        phase: code ? "confirm" : "listen",
        recipient,
        code,
        heard,
        hint: code
          ? `Скажи «отправить ${code}» или «исправить», «добавить», «отмена»`
          : (offerRead
              ? "Диктуй. Прочитано\u00a0· пропустить"
              : (secure ? "" : mode === "append" ? "Диктуй продолжение. " : "Диктуй поручение. ") +
                "Пропустить") + "\u00a0· отложить\u00a0· назад\u00a0· повтори\u00a0· стоп",
      });
      const input = await this.audio.listen();
      signal.throwIfAborted();
      if (input.issue === "quiet") {
        await this.say("Не слышу речи. Выключаю микрофон.");
        return "stop";
      }
      this.show({ phase: "recognize", hint: "Распознаю на Mac…", recipient });
      const raw = input.pcm ? (await this.actions.voiceHear(input.pcm)).trim() : "";
      signal.throwIfAborted();
      const command = raw
        .toLowerCase()
        .replace(/ё/g, "е")
        .replace(/[.!?…]+$/, "")
        .replace(/\s+/g, " ")
        .trim();
      heard = secretInput.test(raw) || sensitive.test(raw) || secure ? "" : raw;
      if (command === "стоп" || command === "остановить") return "stop";
      if (command === "назад" || command === "вернуться") {
        if (canBack) return "back";
        prompt = "Это первая карточка.";
        continue;
      }
      const skip = command === "пропустить" || command === "дальше";
      const later = command === "отложить" || command === "отложить на час";
      const read = command === "прочитано";
      const send =
        code && (command === "отправить " + code || command === "отправить " + words(code));
      if (skip || later || (read && mode === "command" && !secure) || send) {
        let result = "Пропускаю.";
        if (read) {
          if (!offerRead || !canRead()) {
            prompt = "Здесь нет кнопки «Прочитано». Скажи пропустить или стоп.";
            continue;
          }
          await this.actions.moveNeed({ id: item.id, version: item.version, move: "read" });
          result = "Прочитано.";
        } else if (later) {
          const move = Date.now() + 3600000;
          const expires =
            item.kind === "post"
              ? item.card.expiresAt
              : item.kind === "prompt"
                ? item.form?.expires
                : null;
          if (item.section !== "open" || (expires && move >= expires)) {
            prompt = "Эту карточку нельзя отложить на час. Скажи пропустить или стоп.";
            continue;
          }
          await this.actions.moveNeed({ id: item.id, version: item.version, move });
          result = "Отложено на час.";
        } else if (send) {
          this.sending = true;
          this.show({ phase: "send", hint: "Отправляю поручение…", recipient, heard });
          const answer = await this.actions.answerNeed(instruction(item, direct!.id, draft));
          result = delivered[answer.status] + ".";
          if (answer.status !== "sent" && answer.status !== "queued") {
            await this.say(result, recipient);
            return "stop";
          }
          edit("");
        }
        await this.say(
          result + (hasNext ? "" : " Раздел пройден. Выключаю микрофон."),
          recipient,
          heard,
        );
        return read ? "read" : "next";
      }
      if (command === "повтори" || command === "повторить" || command === "прослушать") {
        prompt = intro;
      } else if (secure) {
        prompt = "Защищённый запрос. Скажи пропустить, отложить или стоп.";
      } else if (command === "исправить" || command === "добавить") {
        mode = command === "добавить" ? "append" : "dictate";
        prompt = mode === "append" ? "Диктуй продолжение." : "Диктуй заново.";
      } else if (command === "отмена" || command === "отменить") {
        edit("");
        draft = "";
        mode = "command";
        prompt = "Черновик удалён. Диктуй заново.";
      } else if (
        !heard ||
        read ||
        code ||
        /^(?:отправить|отправь|да|нет|подтверждаю|одобрить)(?: |$)/.test(command) ||
        /^[([]/.test(raw)
      ) {
        if (++misses >= 3) {
          await this.say("Не удалось понять. Ничего не отправлено. Выключаю микрофон.");
          return "stop";
        }
        prompt =
          input.issue === "long"
            ? "Слишком длинная фраза. Скажи короче."
            : raw && !heard
              ? "Возможный секрет. Вводи такие данные только в BB."
              : "Не понял. Ничего не отправлено.";
      } else {
        draft = mode === "append" ? (draft + " " + raw).trim() : raw;
        edit(draft);
        mode = "confirm";
        prompt = "";
        misses = 0;
      }
    }
  }
}
