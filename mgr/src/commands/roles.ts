import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { bb } from "../lib/bb";
import { loadCards, responsibilityRoot } from "../lib/cards";
import { id, MGR, readFront, RULES, today } from "../lib/home";
import {
  applyProposal,
  disableLocalRole,
  enableLocalRole,
  evolutionDue,
  finishEvolutionRun,
  listRoleHistory,
  listRolesView,
  modelFlags,
  parseModelSpec,
  proposeRoleChange,
  readDispatchLog,
  readEvolutionState,
  readRoleChange,
  rejectProposal,
  removeLocalRole,
  reopenProposal,
  resetLocalRole,
  rollbackRoleChange,
  saveLocalRole,
  setEvolutionConfig,
  writeEvolutionState,
  type EvolutionCadence,
  type EvolutionMode,
  type RoleFieldsInput,
  type StoredProposal,
} from "../lib/roles";

export const name = "roles";
export const summary =
  "list | history | change ID | save | reset SLUG | disable SLUG | enable SLUG | remove SLUG | config | due | evolve | propose | apply ID | reject ID | reopen ID | rollback ID | finish — manage executor roles and controlled role evolution";

const CADENCES = new Set<EvolutionCadence>(["off", "daily", "weekly"]);
const MODES = new Set<EvolutionMode>(["propose", "apply"]);
const ACTIONS = new Set<StoredProposal["action"]>(["create", "update", "delete", "disable"]);

async function resolveProject() {
  const cards = loadCards();
  const root = responsibilityRoot(cards) ?? cards.find((card) => card.project);
  if (root?.project) return { projectId: root.project, env: root.env ?? null };
  const projects = (await bb(["project", "list", "--include-personal"])) as {
    id: string;
    kind?: string;
  }[];
  const personal = projects.find((project) => project.kind === "personal") ?? projects[0];
  if (!personal) throw new Error("Не найден проект BB для запуска треда пересмотра ролей");
  return { projectId: personal.id, env: null };
}

function evolutionPrompt(runId: string, trigger: "manual" | "scheduled", focus: string) {
  const view = listRolesView();
  const recent = readDispatchLog().slice(-50);
  const modeLine =
    view.review.mode === "apply"
      ? "Режим эволюции: «Применять с откатом» — `mgr roles propose` сразу применяет правку в локальные роли с записью в обратимую историю."
      : "Режим эволюции: «Предлагать правки» — `mgr roles propose` создаёт предложение на подтверждение пользователем.";

  const roleBlocks = view.roles
    .map((role) =>
      [
        `### ${role.slug} (${role.kind}, ${role.origin}, rev=${role.revision})`,
        `description: ${role.description}`,
        `model: ${role.model ?? "—"} · fallback: ${role.fallback ?? "—"} · other: ${role.other ?? "—"} · worktree: ${role.worktree} · readonly: ${role.readonly} · canDelegate: ${role.canDelegate}`,
        `30d runs: ${role.runs30} · 30d model overrides: ${role.overrides30}`,
        "```markdown",
        role.text,
        "```",
      ].join("\n"),
    )
    .join("\n\n");

  const dispatchLines = recent.length
    ? recent
        .map(
          (entry) =>
            `- ${entry.at} · ${entry.threadId} · role=${entry.role ?? "none"} · model=${entry.model ?? "default"}${entry.modelOverride ? " (override)" : ""} · worktree=${entry.worktree} · ${entry.mode} · ${entry.title}`,
        )
        .join("\n")
    : "(запусков ещё нет)";

  const pendingLines = view.proposals.length
    ? view.proposals
        .map((item) => `- ${item.id}: ${item.action} ${item.slug} — ${item.reason}`)
        .join("\n")
    : "(нет)";

  return [
    `Ты проводишь контролируемый пересмотр ролей исполнителей (runId: ${runId}, trigger: ${trigger}).`,
    modeLine,
    focus ? `Пожелание пользователя (фокус): ${focus}` : "",
    "Изучи роли ниже, последние 50 запусков `mgr dispatch` и уже ожидающие предложения. Для выборки завершённых тредов проверь `bb thread show <id>` и `bb thread log <id> --limit 10` и оцени их выполнение по чек-листу роли: какие пункты объективно проваливались, где не хватило критерия, где модель постоянно перебивают через `--model`, неверны флаги `worktree`/`readonly`/`can_delegate` или повторяется кластер задач без роли.",
    "Стандарт текста роли — `Цель` (1–2 фразы: результат и граница роли) + `Критерии оценки треда` (4–6 пунктов `- [ ] **Принцип:** объективно проверяемый по логу, диффу или ответу признак`). Каждый критерий должен быть измерим после завершения любого треда этой роли. Запрещено переобучать роль на частные кейсы (конкретные экраны, репозитории, CLI-команды или разовые задачи дня), писать расплывчатые пожелания без проверяемого признака и дублировать общие правила рабочего пространства. Поле `description` обязательно (1–160 знаков). Если текущие роли работают ровно — ничего не меняй и не придумывай правки ради отчёта.",
    "Не трогай системные роли (`kind: system`). Для каждого предложения выполни:",
    `\`\`\`sh\n${MGR} roles propose --action create|update|disable|delete --role SLUG --reason "Короткая причина" --evidence "thr_a,thr_b" --run ${runId} --file - <<'EOF'\n---\ndescription: Короткое назначение до 160 знаков\nmodel: provider/model/effort\nworktree: false\n---\n**Цель:** ...\n\n**Критерии оценки треда:**\n- [ ] **Принцип:** объективно проверяемый признак.\nEOF\n\`\`\`\n(Для \`disable\` и \`delete\` флаг \`--file\` не нужен.)`,
    ...(trigger === "scheduled" && view.review.mode === "propose"
      ? [
          'Если внесено хотя бы одно предложение, проверь `bb signals card show roles-evolution` (если карточки нет, используй версию `1`, иначе следующую версию и добавь поле `changed`) и опубликуй уведомление в «Нужен ты» командой:\n```sh\nbb signals card put roles-evolution 1 \'{"kind":"notice","title":"Пересмотр ролей: есть предложения","summary":"Открой «Узлы» → «Роли» → «Пересмотр», чтобы применить или отклонить предложения."}\'\n```',
        ]
      : []),
    `В конце (даже если предложений 0) обязательно заверши пересмотр командой:\n\`\`\`sh\n${MGR} roles finish --run ${runId} --summary "Что проверено и сколько предложений внесено"\n\`\`\``,
    `## Сводка запусков за 30 дней\n\nЗапусков без роли (--as не указан): ${view.unassigned30}`,
    `## Текущие роли\n\n${roleBlocks}`,
    `## Последние запуски (до 50)\n\n${dispatchLines}`,
    `## Уже ожидающие предложения\n\n${pendingLines}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function readInputText(fileArg: string | undefined, stdinText: string) {
  if (!fileArg) return undefined;
  return fileArg === "-" ? stdinText : readFileSync(fileArg, "utf8");
}

function parseOptionalBase(raw: string | undefined) {
  if (raw === undefined) return undefined;
  if (raw === "null") return null;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0)
    throw new Error("--base must be a non-negative integer or null");
  return parsed;
}

function parseOptionalNumber(raw: string | undefined) {
  if (raw === undefined) return undefined;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) throw new Error("Expected numeric timestamp");
  return parsed;
}

function printHumanList() {
  const view = listRolesView();
  for (const role of view.roles) {
    console.log(
      `${role.slug} [${role.kind} · ${role.origin} · rev=${role.revision}] ${role.model ?? "default"} · 30d=${role.runs30}`,
    );
  }
}

export async function run(argv: string[]) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      json: { type: "boolean" },
      cadence: { type: "string" },
      schedule: { type: "string" },
      mode: { type: "string" },
      trigger: { type: "string" },
      note: { type: "string" },
      focus: { type: "string" },
      base: { type: "string" },
      slug: { type: "string" },
      before: { type: "string" },
      limit: { type: "string" },
      action: { type: "string" },
      role: { type: "string" },
      reason: { type: "string" },
      evidence: { type: "string" },
      run: { type: "string" },
      file: { type: "string" },
      summary: { type: "string" },
      status: { type: "string" },
    },
  });
  const [sub = "list", arg] = positionals;
  const print = (value: unknown) => console.log(JSON.stringify(value));

  if (sub === "list") {
    if (values.json) return print(listRolesView());
    return printHumanList();
  }
  if (sub === "history") {
    return print(
      listRoleHistory({
        slug: values.slug,
        before: parseOptionalNumber(values.before),
        limit: parseOptionalNumber(values.limit),
      }),
    );
  }
  if (sub === "change") {
    if (!arg) throw new Error("usage: mgr roles change HISTORY_ID [--json]");
    return print(readRoleChange(arg));
  }
  if (sub === "save") {
    const payload = JSON.parse(await Bun.stdin.text()) as RoleFieldsInput & {
      slug?: string;
      base?: number | null;
    };
    const slug = arg ?? payload.slug;
    if (slug === undefined)
      throw new Error("usage: mgr roles save [SLUG] [--base N|null] [--json] < role.json");
    const base = values.base !== undefined ? parseOptionalBase(values.base) : payload.base;
    return print(saveLocalRole(slug, payload, { base, source: "manual" }));
  }
  if (sub === "reset") {
    if (!arg) throw new Error("usage: mgr roles reset SLUG [--base N] [--json]");
    return print(resetLocalRole(arg, { base: parseOptionalBase(values.base), source: "manual" }));
  }
  if (sub === "disable") {
    if (!arg) throw new Error("usage: mgr roles disable SLUG [--json]");
    return print(disableLocalRole(arg, { source: "manual" }));
  }
  if (sub === "enable") {
    if (!arg) throw new Error("usage: mgr roles enable SLUG [--json]");
    return print(enableLocalRole(arg));
  }
  if (sub === "remove" || sub === "delete") {
    if (!arg) throw new Error("usage: mgr roles remove SLUG [--base N] [--json]");
    return print(removeLocalRole(arg, { base: parseOptionalBase(values.base), source: "manual" }));
  }
  if (sub === "config") {
    const schedule = (values.schedule ?? values.cadence) as EvolutionCadence | undefined;
    const mode = values.mode as EvolutionMode | undefined;
    if (schedule && !CADENCES.has(schedule))
      throw new Error("--schedule must be off, daily or weekly");
    if (mode && !MODES.has(mode)) throw new Error("--mode must be propose or apply");
    return print(setEvolutionConfig({ schedule, mode }));
  }
  if (sub === "due") {
    const due = evolutionDue(Date.now());
    if (values.json) return print(due);
    return console.log(`${due.due ? "due" : "skip"}: ${due.reason}`);
  }
  if (sub === "apply") {
    if (!arg) throw new Error("usage: mgr roles apply PROPOSAL_ID [--base N] [--json]");
    return print(applyProposal(arg, parseOptionalBase(values.base)));
  }
  if (sub === "reject" || sub === "dismiss") {
    if (!arg) throw new Error("usage: mgr roles reject PROPOSAL_ID [--json]");
    return print(rejectProposal(arg));
  }
  if (sub === "reopen") {
    if (!arg) throw new Error("usage: mgr roles reopen PROPOSAL_ID [--json]");
    return print(reopenProposal(arg));
  }
  if (sub === "rollback" || sub === "revert") {
    if (!arg) throw new Error("usage: mgr roles rollback HISTORY_ID [--base N] [--json]");
    return print(rollbackRoleChange(arg, parseOptionalBase(values.base)));
  }
  if (sub === "propose") {
    const action = values.action as StoredProposal["action"] | undefined;
    if (!action || !ACTIONS.has(action))
      throw new Error("--action must be create, update, delete or disable");
    if (!values.role) throw new Error("--role SLUG is required");
    if (!values.reason) throw new Error("--reason TEXT is required");
    const raw = readInputText(values.file, values.file === "-" ? await Bun.stdin.text() : "");
    const evidence = (values.evidence ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    return print(
      proposeRoleChange({
        action,
        role: values.role,
        reason: values.reason,
        evidence,
        runId: values.run ?? null,
        raw,
      }),
    );
  }
  if (sub === "finish") {
    const runId = values.run;
    if (!runId)
      throw new Error("usage: mgr roles finish --run RUN_ID [--summary …] [--status done|failed]");
    const status = values.status === "failed" ? ("failed" as const) : ("done" as const);
    return print(finishEvolutionRun(runId, status, values.summary));
  }
  if (sub === "evolve") {
    const trigger = values.trigger === "scheduled" ? ("scheduled" as const) : ("manual" as const);
    const focus = (values.focus ?? values.note ?? "").trim();
    const state = readEvolutionState();
    if (state.active) {
      const live = await bb(["thread", "show", state.active.threadId]).catch(() => null);
      const status = live?.thread?.status;
      if (status === "active" || status === "starting") {
        return print({ threadId: state.active.threadId, already: true });
      }
      finishEvolutionRun(state.active.runId, status === "error" ? "failed" : "done");
    }

    const latestState = readEvolutionState();
    const runId = id("evo");
    const target = await resolveProject();
    const prompt = evolutionPrompt(runId, trigger, focus);
    const model = parseModelSpec(readFront(RULES).front.model);
    const spawned = await bb(
      [
        "thread",
        "spawn",
        "--project",
        target.projectId,
        ...(target.env ? ["--environment", target.env] : []),
        ...modelFlags(model),
        "--permission-mode",
        "full",
        "--visibility",
        "visible",
        "--title",
        `Пересмотр ролей — ${today()}`,
        "--prompt-file",
        "-",
      ],
      { stdin: prompt, timeout: 60_000 },
    );
    writeEvolutionState({
      active: {
        runId,
        threadId: spawned.id as string,
        startedAt: Date.now(),
        trigger,
        status: "running",
        focus: focus || null,
      },
      lastRun: latestState.lastRun,
    });
    return print({ threadId: spawned.id, already: false });
  }
  throw new Error(`unknown roles subcommand: ${sub}`);
}
