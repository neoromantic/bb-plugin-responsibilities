import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { questions as questionCount } from "./board";
import { sensitive } from "./need-model";
import { formQuestions, type FormAnswer, type Prompt } from "./needs";

type Interactions = BbPluginApi["sdk"]["threads"]["interactions"];
type Interaction = Awaited<ReturnType<Interactions["get"]>>;
const codexQuestions = z.object({
  questions: z
    .array(
      z.strictObject({
        title: z.string().min(1),
        options: z.array(z.string().min(1)).optional(),
      }),
    )
    .min(1),
});
const privateRequest =
  /one[- ]time|permission|grant access|разрешени[ея]|(?:дать|предоставить|открыть) доступ/i;

export function describePrompt({
  threadId,
  id,
  createdAt,
  expiresAt,
  payload,
  origin,
}: Interaction) {
  let title = "Запрос BB";
  let text = "Открой тред, чтобы продолжить.";
  let questions: Prompt["questions"] = null;
  if (payload.kind === "approval") {
    title = "Нужно подтверждение";
    text = "Проверь разрешения и подтверди действие в треде.";
  } else if (payload.kind === "user_question") {
    title = payload.questions[0]!.prompt;
    questions = formQuestions.parse(payload.questions);
  } else if (payload.kind === "plugin" && origin?.kind === "plugin") {
    if (origin.pluginId === "secrets") {
      title = "Запрос секрета";
      text = "Введи данные только в защищённой форме BB.";
    } else if (origin.pluginId === "provider-codex" && origin.rendererId === "async-question") {
      const form = codexQuestions.safeParse(payload.data);
      if (form.success)
        questions = form.data.questions.map(({ title, options }, i) => ({
          id: `question-${i + 1}`,
          prompt: title,
          multiSelect: false,
          allowFreeText: true,
          required: true,
          options: (options ?? []).map((label, n) => ({ label, value: `option-${n + 1}` })),
        }));
    } else if (
      origin.pluginId === "ask-user-question" &&
      origin.rendererId === "ask-user-question"
    ) {
      const form = z.object({ questions: formQuestions }).safeParse(payload.data);
      if (form.success) questions = form.data.questions;
    }
  }
  if (questions) {
    const content = JSON.stringify(questions);
    if (sensitive.test(content) || privateRequest.test(content)) {
      questions = null;
      title = "Ответь в защищённой форме BB";
    } else {
      title = questions[0]!.prompt;
      text =
        questions.length > 1
          ? `В форме ${questionCount(questions.length)}. Ответы уйдут вместе.`
          : "";
    }
  }
  return {
    id,
    threadId,
    at: createdAt,
    expires: expiresAt ?? null,
    title,
    text,
    questions,
  } satisfies Prompt;
}

export async function answerForm(interactions: Interactions, input: FormAnswer) {
  const { id, threadId, version } = input;
  const target = { threadId, interactionId: id };
  const request = await interactions.get(target);
  if (
    request.id !== id ||
    request.threadId !== threadId ||
    request.createdAt !== version ||
    request.status !== "pending" ||
    (request.expiresAt && request.expiresAt <= Date.now())
  )
    throw new Error("Вопрос уже закрыт или изменился");
  const { questions } = describePrompt(request);
  if (!questions || questions.length !== input.answers.length) throw new Error("Ответь в форме BB");
  const answers = Object.fromEntries(
    questions.map((q, i) => {
      const { selected, freeText } = input.answers[i]!;
      if (
        (q.required && !selected.length && !freeText) ||
        (freeText && !q.allowFreeText) ||
        (!q.multiSelect && selected.length + Number(!!freeText) > 1) ||
        new Set(selected).size !== selected.length ||
        selected.some((index) => !q.options[index])
      )
        throw new Error("Проверь ответ на вопрос");
      return [
        q.id,
        {
          selected: selected.map((index) => q.options[index]!.value),
          ...(freeText ? { freeText } : {}),
        },
      ];
    }),
  );
  const response =
    request.payload.kind === "user_question"
      ? await interactions.resolve({ ...target, resolution: { kind: "user_answer", answers } })
      : await interactions.respond({ ...target, value: { answers } });
  if (response.status !== "resolved") throw new Error("Проверь состояние ответа в треде");
  return null;
}
