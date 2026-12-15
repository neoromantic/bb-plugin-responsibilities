import { z } from "zod";

export const advice =
  /(?:^|[.!?] )(?:предлагаю|рекомендую|по умолчанию|мой вариант|default|recommended)(?:\s*[:—–-]\s*|\s+)(?=\S)/i;

export const privateRequest =
  /one[- ]time|permission|grant access|разрешени[ея]|(?:дать|предоставить|открыть|разрешить) доступ/i;

export const sensitive =
  /password|passcode|secret|credential|1password|api[ _-]?key|token|bearer |authorization|private key|verification code|access code|pin[ -]?code|(?:sms|смс|\botp\b|2fa|touch[ -]?id)|парол|секрет|одноразов|ключ (?:доступа|api)|токен|отправь код|код(?:а|ом)? (?:из|подтвержд|входа|доступа)|(?:gh[pousr]_|github_pat_|sk-|AIza|xox[bpa]-)[\w-]{8,}/i;

export const secretInput =
  /^(?:[\d -]{4,9}|[a-zA-Z0-9+_=-]{24,})$|(?:пароль|код подтверждения|секрет|токен|token|api[ _-]?key|password)\s*[:=]\s*\S+|(?:gh[pousr]_|github_pat_|sk-|AIza|xox[bpa]-)[\w-]{8,}/i;

const line = (max: number) => z.string().trim().min(1).max(max);
const code = (max: number) => line(max).regex(/^[a-z0-9][a-z0-9._-]*$/);
export const cardKey = code(96);
const basis = z.strictObject({
  by: line(60).regex(/^[^\r\n:]+$/),
  reason: line(140),
  quote: line(480).regex(/^[^\r\n]+$/),
});
const option = z.strictObject({
  id: code(48),
  label: line(100),
  detail: line(240).optional(),
  condition: line(240).optional(),
  effect: line(240).optional(),
  basis: z.array(basis).min(1).max(6).optional(),
});
export type Option = z.infer<typeof option>;
const link = z.strictObject({
  label: line(80),
  url: line(2048).refine((url) => {
    if (/^tg:\/\/openmessage\?user_id=\d+&message_id=\d+$/.test(url)) return true;
    if (!/^https?:\/\/[^\s\\]+$/i.test(url) || !URL.canParse(url)) return false;
    const parsed = new URL(url);
    return !parsed.username && !parsed.password;
  }, "Use an HTTP(S) link without credentials or a Telegram message link"),
});
const attachment = z.strictObject({
  label: line(80),
  path: line(512).refine(
    (path) =>
      !/[\\:]/.test(path) &&
      !path.includes("\0") &&
      path.split("/").every((part) => part && !part.startsWith(".")) &&
      /\.(md|txt|log|patch|diff|json|png|jpg|jpeg|webp)$/i.test(path),
    "Use a relative path to a text file or image in this thread’s storage",
  ),
});

const body = z.strictObject({
  kind: z.enum(["question", "initiative", "result", "notice", "bookmark"]),
  title: line(120),
  summary: line(600),
  context: line(400).optional(),
  tried: line(400).optional(),
  applied: line(400).optional(),
  remaining: line(400).optional(),
  changed: line(300).optional(),
  details: line(16_000).optional(),
  links: z.array(link).min(1).max(5).optional(),
  files: z.array(attachment).min(1).max(3).optional(),
  choices: z
    .strictObject({
      mode: z.enum(["one", "many"]),
      options: z.array(option).min(1).max(6),
      split: line(200).optional(),
      condition: line(240).optional(),
    })
    .optional(),
  outcome: z
    .strictObject({ version: z.number().int().positive(), option: code(48), proof: line(80) })
    .optional(),
  undo: z.strictObject({ action: line(160), condition: line(240), proof: line(240) }).optional(),
  expiresAt: z.number().int().positive().optional(),
  backlog: z.boolean().optional(),
  private: z.boolean().optional(),
});

export const submission = body.superRefine((post, ctx) => {
  if (
    post.kind === "bookmark" &&
    (!post.links ||
      post.context ||
      post.tried ||
      post.applied ||
      post.remaining ||
      post.details ||
      post.files ||
      post.choices ||
      post.undo)
  )
    ctx.addIssue({ code: "custom", message: "A bookmark is a title, summary and links only" });
  if (post.undo && (!post.applied || post.kind !== "result"))
    ctx.addIssue({ code: "custom", message: "An undo needs a result with its applied change" });
  if (post.outcome) {
    const proofs = [...(post.files ?? []), ...(post.links ?? [])].filter(
      (p) => p.label === post.outcome!.proof,
    );
    if (post.kind !== "result" || !post.applied || proofs.length !== 1)
      ctx.addIssue({
        code: "custom",
        message:
          "An outcome needs a result with applied and one matching file or link label as proof",
      });
  }
  const options = post.choices?.options ?? [];
  if (
    new Set(options.map((item) => item.id)).size !== options.length ||
    new Set(options.map((item) => item.label)).size !== options.length
  )
    ctx.addIssue({ code: "custom", message: "Use distinct option IDs and labels" });
  const choices = post.choices;
  if (
    !choices ||
    !(choices.split || choices.condition || options.some((o) => o.basis || o.effect || o.condition))
  )
    return;
  if (
    post.kind !== "question" ||
    choices.mode !== "one" ||
    options.length < 2 ||
    !options.some((o) => o.basis) ||
    options.some((o) => !o.effect)
  )
    ctx.addIssue({
      code: "custom",
      message:
        "Compare real positions on a single-choice question with alternatives and an effect for each",
    });
  if (
    (choices.condition && options.some((o) => o.condition === choices.condition)) ||
    (options[0]?.condition && options.every((o) => o.condition === options[0]!.condition))
  )
    ctx.addIssue({ code: "custom", message: "Put a shared condition once on choices" });
  const lines = new Set(post.details?.split(/\r?\n/));
  const authors = new Map<string, string>();
  for (const option of options) {
    for (const { by, quote } of option.basis ?? []) {
      if (!lines.delete(`${by}: ${quote}`))
        ctx.addIssue({
          code: "custom",
          message:
            "Use each source once, verbatim on its own line in this version’s details as by: quote",
        });
      if (authors.has(by) && authors.get(by) !== option.id)
        ctx.addIssue({
          code: "custom",
          message: "Put common facts in the question, not on competing options",
        });
      authors.set(by, option.id);
    }
  }
  if (choices.split && new Set(authors.values()).size < 2)
    ctx.addIssue({
      code: "custom",
      message: "A disagreement needs positions on different options",
    });
});
export type Submission = z.infer<typeof submission>;

const target = { id: line(300), version: z.number().int().positive() };
const reference = z.strictObject({ ...target, source: line(160).optional() });
export type Reference = z.infer<typeof reference>;
const recipient = z.object({ id: line(160), title: z.string(), waiting: z.boolean() });
const address = z.object({
  direct: recipient.nullable(),
  owners: z.array(recipient),
});
export type Address = z.infer<typeof address>;
const mark = z.object({ ...target, read: z.boolean(), until: z.number().nullable() });
const choice = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("select"), ids: z.array(code(48)).min(1).max(6) }),
  z.strictObject({ action: z.literal("reply"), text: line(2000) }),
  z.strictObject({
    action: z.literal("correct"),
    text: line(2000),
    revision: z.number().int().positive(),
  }),
  z.strictObject({ action: z.literal("decline") }),
  z.strictObject({ action: z.literal("undo"), confirm: z.literal(true) }),
]);
export type Choice = z.infer<typeof choice>;
const attempt = z.object({
  text: z.string(),
  selected: code(48).nullish(),
  revision: z.number().int().nonnegative(),
  status: z.enum(["sending", "sent", "queued", "uncertain", "cancelled"]),
  at: z.number(),
});
export type Attempt = z.infer<typeof attempt>;
const instruction = z.strictObject({
  action: z.literal("instruct"),
  source: line(160).optional(),
  recipient: line(160),
  redirected: z.boolean(),
  checked: z.literal(true).optional(),
  revision: z.number().int().nonnegative(),
  text: line(2000),
});
export type Instruction = z.infer<typeof instruction>;
const receipt = attempt.omit({ text: true }).extend({ ...target, recipient: z.string() });
export type Receipt = z.infer<typeof receipt>;
const front = body.omit({ details: true, files: true }).extend({
  ...target,
  context: z.string().min(1).optional(),
  remaining: z.string().min(1).optional(),
  at: z.number(),
  threadId: z.string(),
  source: z.string(),
  details: z.boolean(),
  files: z.array(z.string()),
  priority: z.number(),
  lead: z.enum(["summary", "context", "tried", "applied", "remaining"]),
  automatic: z.boolean(),
  listed: z.string().optional(),
  retired: z.literal(true).optional(),
  assessed: z.boolean(),
  answer: attempt.nullable(),
  previous: attempt.nullable(),
});
export type Card = z.infer<typeof front>;
const snapshot = z.object({ type: z.enum(["text", "png", "jpeg", "webp"]), content: z.string() });
export type Snapshot = z.infer<typeof snapshot>;
const feed = z.object({
  cards: z.array(front),
  marks: z.array(mark),
  receipts: z.array(receipt),
  issue: z.string().nullable(),
});
export type Feed = z.infer<typeof feed>;
export const formQuestions = z
  .array(
    z.object({
      id: z.string().min(1),
      prompt: z.string().min(1),
      multiSelect: z.boolean(),
      allowFreeText: z.boolean(),
      required: z.boolean().default(true),
      options: z
        .array(
          z.object({
            label: z.string().min(1),
            value: z.string().min(1),
            description: z.string().optional(),
            preview: z.string().optional(),
          }),
        )
        .default([]),
    }),
  )
  .min(1);
const formAnswer = z.strictObject({
  threadId: line(160),
  ...target,
  answers: z
    .array(
      z.strictObject({
        selected: z.array(z.number().int().nonnegative()),
        freeText: line(2000).optional(),
      }),
    )
    .min(1),
});
export type FormAnswer = z.infer<typeof formAnswer>;
const prompt = z.object({
  threadId: z.string(),
  id: z.string(),
  at: z.number(),
  title: z.string(),
  text: z.string(),
  questions: formQuestions.nullable(),
  expires: z.number().nullable(),
});
export type Prompt = z.infer<typeof prompt>;
const move = z.strictObject({
  ...target,
  move: z.union([z.enum(["read", "restore"]), z.number().int().positive()]),
});
export type Move = z.infer<typeof move>;
const respond = z.strictObject({ ...target, choice: z.union([choice, instruction]) });
export type ResponseInput = z.infer<typeof respond>;
export const needContract = {
  needs: { input: z.object({}), output: feed, tags: () => ["needs"] },
  needPrompts: {
    input: z.object({ ids: z.array(z.string()) }),
    output: z.array(prompt),
    tags: () => ["needPrompts"],
  },
  moveNeed: { input: move, output: z.null() },
  needAddress: { input: reference, output: address },
  voiceReady: { input: z.strictObject({}), output: z.null() },
  voiceRead: { input: z.strictObject({ text: line(500) }), output: z.string() },
  voiceHear: { input: z.strictObject({ pcm: z.base64().min(2).max(900000) }), output: z.string() },
  answerNeed: { input: respond, output: attempt },
  answerPrompt: { input: formAnswer, output: z.null() },
  needFile: {
    input: z.strictObject({ ...target, index: z.number().int().min(-1).max(2) }),
    output: snapshot,
  },
};

export function hasPositions(post: Pick<Submission, "choices">) {
  return !!post.choices?.options.some((o) => o.basis);
}

const selectionIntro = "Выбираю только следующие действия:\n";

export function receiptText({ text, selected }: Attempt) {
  const prefix = `${selectionIntro}• [${selected}] `;
  return selected && text.startsWith(prefix) ? text.slice(prefix.length) : text;
}

export function replyText(post: Submission, response: Choice, automatic: boolean) {
  if (post.kind === "bookmark") throw new Error("У закладки нет действий");
  switch (response.action) {
    case "reply":
    case "correct":
      return response.text;
    case "decline":
      if (automatic || (!post.choices && post.kind !== "initiative" && post.kind !== "question"))
        throw new Error("У карточки нет предложения");
      return "Отклоняю предложение. Не выполняй его.";
    case "undo":
      if (!post.undo || !post.applied) throw new Error("Откат не предусмотрен");
      return `Прошу отменить только это изменение: ${post.undo.action}. Условие: ${post.undo.condition}. Сначала проверь условие. Если оно не выполнено или отмена небезопасна, остановись.`;
    case "select": {
      const options = post.choices?.options.filter((item) => response.ids.includes(item.id));
      if (
        !options?.length ||
        options.length !== response.ids.length ||
        (post.choices?.mode === "one" && options.length !== 1)
      )
        throw new Error("Проверь выбранные варианты");
      if (automatic) return options[0]!.label;
      return (
        selectionIntro +
        options.map((o) => `• [${o.id}] ${o.label}${o.detail ? " — " + o.detail : ""}`).join("\n") +
        [post.choices?.condition, ...options.map((o) => o.condition)]
          .filter(Boolean)
          .map((condition) => "\nУсловие: " + condition)
          .join("")
      );
    }
  }
}
