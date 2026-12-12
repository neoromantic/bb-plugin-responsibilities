import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { bb } from "../lib/bb";
import { loadCards, sections } from "../lib/cards";
import { recordDispatched, typedBy } from "../lib/executors";
import { clip, MGR, OWNER_NAME, readFront, roleFile, roleNames, stamp } from "../lib/home";
import { ownerOf } from "../lib/node";

export const name = "dispatch";
const PROVIDERS = ["codex", "claude-code"];
const executorRoles = () => roleNames().filter((role) => role !== "guide" && role !== "value");
const roleModels = (role: string) => {
  const { front } = readFront(roleFile(role)!);
  const models: string[] = [front.model, front.other].filter(Boolean);
  return models;
};

export const summary = `[--as ROLE] (--prompt "task" | --prompt-file PATH|-) [--model provider/model/effort] [--of codex|claude-code] [--big] [--topic | --routine] [--fork] [--title "…"] [--dry-run] — one task in a new child thread you own, from any BB thread (a node's thread needs --as; verifier needs --of); --model replaces the role's model for this task; BB wakes you when it ends a turn, you accept the result and close it with mgr close (--routine: hidden worker; --topic: a conversation with the owner, wakes you only when stuck; --fork: a copy of your thread, it sends you its verdict with bb thread tell); one JSON line · roles and their models: ${executorRoles()
  .map((role) => [role, roleModels(role).join(" | ")].filter(Boolean).join(" "))
  .join(", ")}`;

const POOLED: Record<string, string> = { codex: "codex", "claude-code": "claude" };
const WORDS = { messages: 5, chars: 4000 };

type Out = {
  status: "spawned" | "dry-run" | "error";
  threadId?: string;
  role?: string;
  mode?: "fork" | "brief";
  model?: string;
  reason?: string;
  prompt?: string;
};

async function ownerWords(threadId: string) {
  const words: string[] = [];
  let left = WORDS.chars;
  for (const { at, text } of (await typedBy(threadId, 20)).slice(0, WORDS.messages)) {
    if (!text) continue;
    if (words.length && text.length > left) break;
    const piece = clip(text, left);
    left -= piece.length;
    words.unshift(`${stamp(new Date(at))}\n${piece}`);
  }
  return words;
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
  const callerId = process.env.BB_THREAD_ID;
  if (!callerId) throw new Error("dispatch runs inside a BB thread: BB_THREAD_ID is not set");
  const cards = loadCards();
  const owner = await ownerOf(callerId, cards);
  const card = owner?.card;
  if (card && card.kind !== "responsibility")
    throw new Error(
      `${card.key} is a ${card.kind}: it does no work itself. Give the task to a node that affects it: bb thread tell $(mgr thread KEY)`,
    );
  const roles = executorRoles();
  const role = values.as;
  if ((card || role) && (!role || !roles.includes(role)))
    throw new Error(`--as is one of: ${roles.join(", ")}`);
  out.role = role;
  if ((values.prompt === undefined) === (values["prompt-file"] === undefined))
    throw new Error('give the task once: --prompt "…" or --prompt-file PATH (- reads stdin)');
  const task = (
    values.prompt ??
    (values["prompt-file"] === "-"
      ? await Bun.stdin.text()
      : readFileSync(values["prompt-file"]!, "utf8"))
  ).trim();
  if (!task) throw new Error("the task is empty");
  if (values.of && !PROVIDERS.includes(values.of))
    throw new Error(`--of is ${PROVIDERS.join(" or ")}: the provider that did the work`);
  const developer = role === "developer";
  if (values.big && !developer) throw new Error("--big is only for developer");
  if (values.model && !/^[^/\s]+\/[^/\s]+\/[^/\s]+$/.test(values.model))
    throw new Error(
      "--model is provider/model/effort, as in a role file: claude-code/claude-fable-5-2/xhigh",
    );
  if (values.model && values.big)
    throw new Error("--big sets the effort itself: give --big or --model, not both");
  if (values.fork && role === "verifier")
    throw new Error("a verifier is an independent check: it starts from a brief, never --fork");

  const { front, body } = role ? readFront(roleFile(role)!) : { front: {}, body: "" };
  const models = values.model ? [values.model] : role ? roleModels(role) : [];
  if (models.length > 1 && !values.of)
    throw new Error(
      `${role} needs --of ${PROVIDERS.join("|")}: the provider that did the work; it runs on the other one`,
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
  let model = chosen?.split("/");

  if (model && front.fallback && !values.fork && !values.model) {
    const pool: {
      accounts: { provider: string; status: string }[];
      routing: Record<string, boolean>;
    } = await bb(["pool", "status"]).catch(() => ({ accounts: [], routing: {} }));
    const hasQuota = (provider: string) => {
      const own = pool.accounts.filter(
        (account) =>
          pool.routing[POOLED[provider]] &&
          account.provider === POOLED[provider] &&
          account.status !== "disabled",
      );
      return !own.length || own.some((account) => account.status !== "exhausted");
    };
    const spare = String(front.fallback).split("/");
    if (!hasQuota(model[0]) && hasQuota(spare[0]) && spare[0] !== values.of) {
      out.reason = `every ${model[0]} account is out of quota: ${role} runs on ${front.fallback} instead of ${chosen}`;
      model = spare;
    }
  }

  const { thread, environment } = await bb(["thread", "show", callerId]);
  if (thread.canSpawnChild === false)
    throw new Error(
      `BB will not give ${callerId} a child thread (its hierarchy limit): do the task in this thread; never start it without a parent`,
    );
  out.mode = values.fork ? "fork" : "brief";
  if (values.fork && values.model && model![0] !== thread.providerId)
    throw new Error(
      `a fork stays on the caller's provider ${thread.providerId}: give a ${thread.providerId} model or drop --fork`,
    );
  if (values.fork && model && model[0] !== thread.providerId) {
    out.reason = [
      out.reason,
      `a fork stays on the caller's provider ${thread.providerId}: it keeps its own model instead of ${model.join("/")}`,
    ]
      .filter(Boolean)
      .join("; ");
    model = undefined;
  }
  const big = values.big && model?.[0] === "claude-code";
  if (big) model![2] = "ultracode";
  out.model = model?.join("/");
  const notifications = values.topic ? "stuck" : "auto";
  const title = values.title ?? `${role ?? "задача"}: ${clip(task.split("\n")[0], 60)}`;
  const who = card ? `○ ${card.title} (${card.key})` : `тред ${callerId}`;
  const modelFlags = (flag: string) =>
    model
      ? [
          ...(flag ? [flag, model[0]] : []),
          "--model",
          model[1],
          "--reasoning-level",
          model[2],
          "--service-tier",
          "default",
        ]
      : [];
  const place = (mode: "fork" | "brief") =>
    developer && environment?.isGitRepo
      ? ["--new-environment", "worktree"]
      : mode === "fork"
        ? []
        : ["--environment", thread.environmentId];

  const head = `[исполнитель · ${role ?? "без роли"} · ${who}]`;
  const tell = `\`bb thread tell ${callerId} --mode queue --message-file -\``;
  const report = !values.fork
    ? "Закончил или упёрся — просто заверши ход: твоё последнее сообщение (вердикт в 2–4 строки и путь к результату) он получит сам."
    : values.topic
      ? `BB не будит запустившего, когда ход заканчивает копия треда. Упёрся — напиши ему сам: ${tell} (текст на stdin), один раз, затем заверши ход.`
      : `BB не будит запустившего, когда ход заканчивает копия треда. Закончил или упёрся — отправь ему вердикт (2–4 строки и путь к результату) сам: ${tell} (текст на stdin), один раз за ход, затем заверши ход.`;
  const tail = [
    `# Задача\n\n${task}\n\n# Кому и как отчитаться\n`,
    card
      ? `Ты работаешь на узел ${who}; тебя запустил ${owner!.depth === 0 ? "его тред" : "другой исполнитель,"} ${callerId}.`
      : `Тебя запустил тред ${callerId}: он принимает твой результат и закрывает тебя.`,
    report,
    ...(values.routine
      ? [
          `Это фоновая задача с заданным результатом. Если нужно решение, которое принимает ${OWNER_NAME}, выполни bb thread update --self --visibility visible перед вопросом.`,
        ]
      : []),
    `Вопрос, который решает ${OWNER_NAME}, — только там, где нужен этот выбор, и в своём треде. Есть нативная форма вопроса BB или провайдера (AskUserQuestion и т. п.) — задай им. Есть только чат — нумерованный список, у каждого вопроса вариант по умолчанию, в видимом треде. Один вопрос — одним способом; затем заверши ход.`,
    `Ты исполнитель, а не менеджер: задачу делаешь сам в этом треде и никому её не передаёшь. Дочерний тред — только для отдельной части, которую называет твоя роль или сама задача: запускай его через \`${MGR} dispatch\`, тогда ты его владелец и закрываешь его сам после приёмки (\`${MGR} close THREAD\`).`,
    ...(big ? ["Задача большая: можно запускать Claude Workflow."] : []),
  ].join("\n");
  const forkText = [
    head,
    "Ты — копия треда, который тебя запустил, со всем его контекстом. Теперь ты отдельный исполнитель, а не он: делаешь одну задачу и отчитываешься так, как сказано в конце.",
    body.trim(),
    tail,
  ]
    .filter(Boolean)
    .join("\n\n");
  const pack = async () => {
    const found = card ? sections(card.body) : {};
    const words = await ownerWords(callerId);
    return [
      head,
      body.trim(),
      card
        ? `# Узел ${who}\n\n${["Что это", "Зачем", "Только с тобой"]
            .filter((heading) => found[heading])
            .map((heading) => `## ${heading}\n${found[heading]}`)
            .join("\n\n")}\n\nГде у узла знания и код: \`${MGR} places\`.`
        : "",
      words.length
        ? `# Последние сообщения, которые написал ${OWNER_NAME} в треде, из которого тебя запустили (дословно; это контекст, задача ниже)\n\n${words.join("\n\n")}`
        : "",
      tail,
    ]
      .filter(Boolean)
      .join("\n\n");
  };

  const life = {
    by: callerId,
    key: card?.key ?? null,
    ...(values.topic ? { topic: true as const } : {}),
    at: new Date().toISOString(),
  };
  if (values["dry-run"]) {
    Object.assign(out, {
      status: "dry-run",
      prompt: out.mode === "fork" ? forkText : await pack(),
    });
    return;
  }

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
    out.threadId = fork.id;
    recordDispatched(fork.id, life);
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
      ["thread", "tell", fork.id, "--mode", "queue", ...modelFlags(""), "--message-file", "-"],
      { stdin: forkText },
    );
    out.status = "spawned";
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
      ...modelFlags("--provider"),
      "--permission-mode",
      "full",
      "--visibility",
      values.routine ? "hidden" : "visible",
      "--title",
      title,
      "--prompt-file",
      "-",
    ],
    { stdin: await pack(), timeout: 60_000 },
  );
  out.threadId = spawned.id;
  recordDispatched(spawned.id, life);
  out.status = "spawned";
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
