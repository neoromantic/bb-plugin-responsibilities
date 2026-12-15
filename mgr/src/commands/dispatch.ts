import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { bb } from "../lib/bb";
import { levelOf, loadCards, sections } from "../lib/cards";
import { recordDispatched } from "../lib/executors";
import { clip, MGR, OWNER_NAME, stamp, VAULT } from "../lib/home";
import { ownerOf } from "../lib/node";
import {
  appendDispatchLog,
  executorRoles,
  formatModelSpec,
  modelFlags,
  parseModelSpec,
  resolveRole,
} from "../lib/roles";

export const name = "dispatch";
const POOLED: Record<string, string> = { codex: "codex", "claude-code": "claude" };
const QUOTE_CHARS = 4000;
const BARE_HEADING =
  /^(?:#+\s*)?(?:цель|источники|границы|готово|задача|goal|sources|limits|done):?\s*$/i;

const roleSummaryLine = (role: ReturnType<typeof executorRoles>[number]) =>
  [
    role.slug,
    [role.model, role.other].filter(Boolean).join(" | "),
    role.worktree ? "(worktree)" : "",
    role.readonly ? "(readonly)" : "",
  ]
    .filter(Boolean)
    .join(" ");

export const summary = `[--as ROLE] (--prompt "task" | --prompt-file PATH|-) [--model provider/model[/effort]] [--of provider] [--worktree | --no-worktree] [--quote-msg N|@thread:ID#msg=N] [--big] [--topic | --routine] [--fork] [--title "…"] [--dry-run] — one task in a new child thread you own, from any BB thread; --as is optional when no preset fits; --model replaces the role's model for this task; BB wakes you when it ends a turn, you accept the result and close it with mgr close (--routine: hidden worker; --topic: a conversation with the owner, wakes you only when stuck; --fork: a copy of your thread, it sends you its verdict with bb thread tell); one JSON line · roles and their models: ${executorRoles()
  .map(roleSummaryLine)
  .join(", ")}`;

type Out = {
  status: "spawned" | "dry-run" | "error";
  threadId?: string;
  role?: string;
  mode?: "fork" | "brief";
  model?: string;
  worktree?: boolean;
  warnings?: string[];
  quoted?: string[];
  reason?: string;
  prompt?: string;
};

const normalizeTask = (raw: string) =>
  raw
    .replace(/\r\n?/g, "\n")
    .trim()
    .replace(/\n{3,}/g, "\n\n");

function taskTitle(task: string) {
  const lines = task
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const chosen = lines.find((line) => !BARE_HEADING.test(line)) ?? lines[0] ?? "Задача";
  const clean = chosen
    .replace(/^(?:#+\s*|\*+\s*|-\s*|\d+\.\s*)+/, "")
    .replace(/^(?:цель|задача|goal):\s*/i, "")
    .trim();
  return clip(clean || chosen, 60);
}

function parseQuoteRef(raw: string, callerId: string) {
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) return { threadId: callerId, seq: trimmed };
  const match = trimmed.match(/^(?:@thread:)?(thr_[a-zA-Z0-9_-]+)#msg=(\d+)$/);
  if (!match) throw new Error("--quote-msg expects a message number or @thread:thr_...#msg=N");
  return { threadId: match[1]!, seq: match[2]! };
}

async function fetchQuotes(refs: { threadId: string; seq: string }[]) {
  if (!refs.length) return { quotes: [] as string[], labels: [] as string[] };
  const fetched = await Promise.all(
    refs.map(async ({ threadId, seq }) => {
      const res = await bb(["thread", "log", threadId, "--message", seq]);
      const msg = res?.message as { createdAt?: number; text?: string } | undefined;
      if (!msg?.text?.trim()) throw new Error(`message ${threadId}#msg=${seq} not found or empty`);
      return {
        label: `${threadId}#msg=${seq}`,
        at: msg.createdAt ?? Date.now(),
        text: msg.text.trim(),
      };
    }),
  );
  let left = QUOTE_CHARS;
  const quotes: string[] = [];
  const labels: string[] = [];
  for (const item of fetched) {
    if (left <= 0) break;
    const piece = clip(item.text, left);
    left -= piece.length;
    quotes.push(`${stamp(new Date(item.at))} · ${item.label}\n${piece}`);
    labels.push(item.label);
  }
  return { quotes, labels };
}

async function dispatch(argv: string[], out: Out) {
  const { values } = parseArgs({
    args: argv,
    options: {
      as: { type: "string" },
      big: { type: "boolean" },
      of: { type: "string" },
      model: { type: "string" },
      title: { type: "string" },
      topic: { type: "boolean" },
      routine: { type: "boolean" },
      fork: { type: "boolean" },
      worktree: { type: "boolean" },
      "no-worktree": { type: "boolean" },
      "quote-msg": { type: "string", multiple: true },
      "dry-run": { type: "boolean" },
      prompt: { type: "string" },
      "prompt-file": { type: "string" },
    },
  });
  if (values.topic && values.routine)
    throw new Error("--routine and --topic are mutually exclusive");
  if (values.fork && values.routine)
    throw new Error(
      "--fork and --routine are mutually exclusive: routine work starts from a brief",
    );
  if (values.worktree && values["no-worktree"])
    throw new Error("--worktree and --no-worktree are mutually exclusive");
  const callerId = process.env.BB_THREAD_ID;
  if (!callerId) throw new Error("dispatch runs inside a BB thread: BB_THREAD_ID is not set");

  const activeRoles = executorRoles();
  const role = values.as;
  const roleMeta = role ? resolveRole(role) : null;
  const roleError = `--as is one of: ${activeRoles.map((item) => item.slug).join(", ")}`;
  if (role && !roleMeta) throw new Error(roleError);
  if (role) out.role = role;

  if ((values.prompt === undefined) === (values["prompt-file"] === undefined))
    throw new Error('give the task once: --prompt "…" or --prompt-file PATH (- reads stdin)');
  const task = normalizeTask(
    values.prompt ??
      (values["prompt-file"] === "-"
        ? await Bun.stdin.text()
        : readFileSync(values["prompt-file"]!, "utf8")),
  );
  if (!task) throw new Error("the task is empty");

  if (values.of && !/^[a-z0-9-]+$/.test(values.of))
    throw new Error("--of expects a provider id (e.g. codex, claude-code)");
  if (values.model && !parseModelSpec(values.model))
    throw new Error(
      "--model is provider/model or provider/model/effort: claude-code/claude-fable-5-2/xhigh",
    );
  if (values.model && values.big)
    throw new Error("--big sets the effort itself: give --big or --model, not both");
  if (values.fork && role === "verifier")
    throw new Error("a verifier is an independent check: it starts from a brief, never --fork");

  const quoteRefs = (values["quote-msg"] ?? []).map((raw) => parseQuoteRef(raw, callerId));
  const models = values.model
    ? [values.model]
    : roleMeta
      ? [roleMeta.model, roleMeta.other].filter((item): item is string => Boolean(item))
      : [];
  if (models.length > 1 && !values.of)
    throw new Error(
      `${role} needs --of <provider>: the provider that did the work; it runs on the other one`,
    );
  const chosen = values.of
    ? models.find((candidate) => !candidate.startsWith(`${values.of}/`))
    : models[0];
  if (models.length && !chosen)
    throw new Error(
      values.model
        ? `--model is on ${values.of}, the provider that did the work (--of): the executor runs on the other one`
        : `${role} has no model outside ${values.of}`,
    );
  let model = chosen ? parseModelSpec(chosen) : null;

  const cards = loadCards();
  const caller = bb(["thread", "show", callerId]);
  const [{ thread, environment }, owner, quoted, status] = await Promise.all([
    caller,
    caller.then(({ thread }) => ownerOf(callerId, cards, thread)),
    fetchQuotes(quoteRefs),
    model && roleMeta?.fallback && !values.fork && !values.model
      ? bb(["pool", "status"]).catch(() => null)
      : null,
  ]);
  const card = owner?.card;
  if (card && card.kind !== "responsibility")
    throw new Error(
      `${card.key} is a ${card.kind}: it does no work itself. Give the task to a node that affects it: bb thread tell $(mgr thread KEY)`,
    );

  if (model && status && roleMeta?.fallback) {
    const pool: {
      accounts: { provider: string; status: string }[];
      routing: Record<string, boolean>;
    } = status;
    const hasQuota = (provider: string) => {
      const poolKey = POOLED[provider];
      if (!poolKey) return true;
      const own = pool.accounts.filter(
        (account) =>
          pool.routing[poolKey] && account.provider === poolKey && account.status !== "disabled",
      );
      return !own.length || own.some((account) => account.status !== "exhausted");
    };
    const spare = parseModelSpec(roleMeta.fallback);
    if (
      spare &&
      !hasQuota(model.provider) &&
      hasQuota(spare.provider) &&
      spare.provider !== values.of
    ) {
      out.reason = `every ${model.provider} account is out of quota: ${role} runs on ${roleMeta.fallback} instead of ${chosen}`;
      model = spare;
    }
  }

  if (thread.canSpawnChild === false)
    throw new Error(
      `BB will not give ${callerId} a child thread (its hierarchy limit): do the task in this thread; never start it without a parent`,
    );
  out.mode = values.fork ? "fork" : "brief";
  if (values.fork && values.model && model!.provider !== thread.providerId)
    throw new Error(
      `a fork stays on the caller's provider ${thread.providerId}: give a ${thread.providerId} model or drop --fork`,
    );
  if (values.fork && model && model.provider !== thread.providerId) {
    out.reason = [
      out.reason,
      `a fork stays on the caller's provider ${thread.providerId}: it keeps its own model instead of ${formatModelSpec(model)}`,
    ]
      .filter(Boolean)
      .join("; ");
    model = null;
  }
  if (values.big) {
    if (!model || model.provider !== "claude-code")
      throw new Error("--big requires a claude-code model (or give --model without --big)");
    model = { ...model, effort: "ultracode" };
  }
  if (model) out.model = formatModelSpec(model);

  const wantWorktree = values.worktree
    ? true
    : values["no-worktree"]
      ? false
      : Boolean(roleMeta?.worktree);
  if (values.worktree && !environment?.isGitRepo)
    throw new Error("--worktree requires a git repository environment");
  const warnings: string[] = [];
  if (wantWorktree && !values.worktree && !environment?.isGitRepo)
    warnings.push("worktree skipped: environment is not a git repository");
  const useWorktree = wantWorktree && Boolean(environment?.isGitRepo);
  out.worktree = useWorktree;
  if (warnings.length) out.warnings = warnings;
  if (quoted.labels.length) out.quoted = quoted.labels;

  const canDelegate = Boolean(roleMeta?.canDelegate || values.big);
  const notifications = values.topic ? "stuck" : "auto";
  const title = values.title ?? `${role ? `${role}: ` : ""}${taskTitle(task)}`;
  const who = card ? `○ ${card.title} (${card.key})` : `тред ${callerId}`;
  const place = (mode: "fork" | "brief") =>
    useWorktree
      ? ["--new-environment", "worktree"]
      : mode === "fork"
        ? []
        : ["--environment", thread.environmentId];

  const head = `[исполнитель · ${role ?? "без роли"} · ${who}]`;
  const tell = `\`bb thread tell ${callerId} --mode queue --message-file -\``;
  const report = values.fork
    ? `Копия не будит родителя. ${values.topic ? "Только при блокере" : "По завершении или при блокере"} отправь итог через ${tell} (stdin) один раз за ход и заверши ход.`
    : values.topic
      ? "Это обсуждение. BB будит родителя только при блокере. Не дублируй итог через tell."
      : "Заверши ход. BB передаст родителю последний ответ. Не дублируй его через tell.";
  const tail = [
    `# Задача\n\n${task}\n\n# Итог родителю\n`,
    ...(card
      ? [`Родитель — ${owner!.depth === 0 ? "тред узла" : "исполнитель"} ${callerId}.`]
      : []),
    "Ответь соразмерно задаче: коротко для простого шага, структурированно для исследования, плана или разбора. Начни с сути: результат и чем подтверждён (команда, тест, PR, скриншот), либо блокер и чего не хватает. Дай точные пути, ссылки или коммиты с деталями.",
    report,
    ...(values.routine
      ? ["Фоновая задача. Перед вопросом выполни bb thread update --self --visibility visible."]
      : []),
    `Если решает ${OWNER_NAME}, спроси здесь один раз через форму BB или провайдера (AskUserQuestion). Без формы — в видимом чате с номерами и вариантом по умолчанию для каждого вопроса. Затем заверши ход.`,
    canDelegate
      ? `Делегируй только независимую часть через \`${MGR} dispatch\` и прими её через \`${MGR} close THREAD\`.${values.big ? " Задача большая: можно запускать Claude Workflow." : ""}`
      : "Ты исполнитель, задачу делаешь сам в этом треде без запуска подтредов.",
  ].join("\n");

  const found = card && !values.fork ? sections(card.body) : null;
  const cardBudgets: [string, number][] = [
    ["Что это", 500],
    ["Зачем", 400],
    ["Можно без вопроса", 600],
    ["Только с тобой", 600],
  ];
  const cardParts = found
    ? cardBudgets
        .filter(([heading]) => found[heading])
        .map(([heading, max]) => `## ${heading}\n${clip(found[heading]!, max)}`)
    : [];
  const nodeBlock =
    card && !values.fork
      ? [
          `# Узел ${who}`,
          `Уровень: ${levelOf(card)} · карточка: ${join(VAULT, card.note)} · места: \`${MGR} places\`.`,
          ...(card.level === "советуется"
            ? [
                "Уровень узла «советуется»: готовь и проверяй, а внешние или необратимые действия выполняй только при явном подтверждении в задаче.",
              ]
            : []),
          ...cardParts,
        ].join("\n\n")
      : "";

  const prompt = [
    head,
    values.fork &&
      "Ты отдельный исполнитель с копией контекста родителя. Выполни одну задачу ниже.",
    roleMeta?.text,
    nodeBlock,
    quoted.quotes.length && `# Цитата\n\n${quoted.quotes.join("\n\n")}`,
    tail,
  ]
    .filter(Boolean)
    .join("\n\n");

  const life = {
    by: callerId,
    key: card?.key ?? null,
    ...(role ? { role } : {}),
    ...(values.topic ? { topic: true as const } : {}),
    ...(canDelegate ? { canDelegate: true as const } : {}),
    at: new Date().toISOString(),
  };
  if (values["dry-run"]) {
    Object.assign(out, { status: "dry-run", prompt });
    return;
  }

  const recordSuccess = (threadId: string) => {
    recordDispatched(threadId, life);
    appendDispatchLog({
      at: life.at,
      threadId,
      by: callerId,
      key: card?.key ?? null,
      role: role ?? null,
      model: out.model ?? null,
      modelOverride: Boolean(values.model),
      worktree: useWorktree,
      mode: out.mode!,
      title,
    });
    out.threadId = threadId;
    out.status = "spawned";
  };

  if (out.mode === "fork") {
    const fork = await bb(
      [
        "thread",
        "fork",
        callerId,
        "--title",
        title,
        "--visibility",
        "visible",
        "--permission-mode",
        "full",
        ...place("fork"),
      ],
      { timeout: 60_000 },
    ).catch((error: Error) => {
      throw new Error(
        `BB could not fork ${callerId}: ${error.message}. Nothing started; without --fork the executor gets a brief`,
      );
    });
    recordSuccess(fork.id);
    await bb([
      "thread",
      "update",
      fork.id,
      "--parent-thread",
      callerId,
      "--parent-notifications",
      notifications,
    ]);
    await bb(["thread", "wait", fork.id, "--status", "idle", "--timeout", "120s"], {
      timeout: 130_000,
    });
    await bb(
      [
        "thread",
        "tell",
        fork.id,
        "--mode",
        "queue",
        ...modelFlags(model, ""),
        "--message-file",
        "-",
      ],
      { stdin: prompt },
    );
    return;
  }
  const spawned = await bb(
    [
      "thread",
      "spawn",
      "--project",
      thread.projectId,
      ...place("brief"),
      "--parent-thread",
      callerId,
      "--parent-notifications",
      notifications,
      ...modelFlags(model, "--provider"),
      "--permission-mode",
      "full",
      "--visibility",
      values.routine ? "hidden" : "visible",
      "--title",
      title,
      "--prompt-file",
      "-",
    ],
    { stdin: prompt, timeout: 60_000 },
  );
  recordSuccess(spawned.id);
}

export async function run(argv: string[]) {
  const out: Out = { status: "error" };
  try {
    await dispatch(argv, out);
  } catch (error) {
    const reason = (error as Error).message;
    Object.assign(out, {
      status: "error",
      reason: reason.includes("Parent thread is invalid")
        ? `${reason}: BB will not make ${process.env.BB_THREAD_ID} a parent. Do the task in this thread; never start it without a parent`
        : reason,
    });
    process.exitCode = 1;
  }
  console.log(JSON.stringify(out));
}
