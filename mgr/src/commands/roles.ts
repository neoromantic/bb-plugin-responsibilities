import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { bb } from "../lib/bb";
import { loadCards, responsibilityRoot } from "../lib/cards";
import { id, MGR, readFront, RULES, today } from "../lib/home";
import {
  applyProposal,
  deleteLocalRole,
  dismissProposal,
  evolutionDue,
  listRolesView,
  modelFlags,
  parseModelSpec,
  proposeRoleChange,
  readDispatchLog,
  readEvolutionState,
  resetLocalRole,
  revertHistory,
  saveLocalRole,
  setEvolutionConfig,
  writeEvolutionState,
  type EvolutionCadence,
  type EvolutionMode,
  type RoleProposal,
  type RoleSaveInput,
} from "../lib/roles";

export const name = "roles";
export const summary =
  "list | save SLUG | reset SLUG | delete SLUG | config [--cadence off|daily|weekly] [--mode propose|apply] | due | evolve [--trigger manual|scheduled] [--note …] | propose … | apply ID | dismiss ID | revert ID | finish --run ID [--json] — manage executor roles and controlled role evolution";

const CADENCES = new Set<EvolutionCadence>(["off", "daily", "weekly"]);
const MODES = new Set<EvolutionMode>(["propose", "apply"]);
const ACTIONS = new Set<RoleProposal["action"]>(["create", "update", "delete", "disable"]);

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

function evolutionPrompt(runId: string, trigger: "manual" | "scheduled", note: string) {
  const view = listRolesView();
  const recent = readDispatchLog().slice(-50);
  const pending = view.proposals.filter((item) => item.status === "pending");
  const modeLine =
    view.evolution.mode === "apply"
      ? "Режим эволюции: «Применять с откатом» — `mgr roles propose` сразу применяет правку в локальные роли с записью в обратимую историю."
      : "Режим эволюции: «Предлагать правки» — `mgr roles propose` создаёт черновик предложения на подтверждение пользователем.";

  const roleBlocks = view.roles
    .map((role) =>
      [
        `### ${role.slug} (${role.kind}, ${role.origin})`,
        `model: ${role.model ?? "—"} · fallback: ${role.fallback ?? "—"} · other: ${role.other ?? "—"} · worktree: ${role.worktree} · readonly: ${role.readonly} · canDelegate: ${role.canDelegate}`,
        `30d runs: ${role.runs30d} · 30d model overrides: ${role.modelOverrides30d} · total: ${role.runsTotal}`,
        role.description ? `description: ${role.description}` : "",
        "```markdown",
        role.body,
        "```",
      ]
        .filter(Boolean)
        .join("\n"),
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

  const pendingLines = pending.length
    ? pending.map((item) => `- ${item.id}: ${item.action} ${item.role} — ${item.reason}`).join("\n")
    : "(нет)";

  return [
    `Ты проводишь контролируемый пересмотр ролей исполнителей (runId: ${runId}, trigger: ${trigger}).`,
    modeLine,
    note ? `Пожелание пользователя: ${note}` : "",
    "Изучи роли ниже, последние 50 запусков `mgr dispatch` и открытые предложения. При необходимости посмотри примеры тредов через `bb thread show <id>` и `bb thread log <id> --limit 10`.",
    "Предлагай только подтверждённые практикой улучшения: роль не подходит под частые задачи без роли, модель постоянно перебивают через `--model`, флаги `worktree`/`readonly` заданы неверно, инструкция раздута или дублирует общие правила. Если всё работает ровно — ничего не меняй и не придумывай правки ради отчёта.",
    "Не трогай системные роли (`kind: system`). Для каждого предложения выполни:",
    `\`\`\`sh\n${MGR} roles propose --action create|update|disable|delete --role SLUG --reason "Короткая причина" --evidence "thr_a,thr_b" --run ${runId} --file - <<'EOF'\n---\ndescription: Короткое назначение\nmodel: provider/model/effort\nworktree: false\n---\n# Название\n\nКороткая инструкция роли...\nEOF\n\`\`\`\n(Для \`disable\` и \`delete\` флаг \`--file\` не нужен.)`,
    ...(trigger === "scheduled" && view.evolution.mode === "propose"
      ? [
          `Если внесено хотя бы одно предложение, опубликуй одну карточку в «Нужен ты» командой:\n\`\`\`sh\nbb signals card put roles-evolution "$(date +%s)" '{"kind":"notice","title":"Пересмотр ролей: есть предложения","summary":"Откройте «Узлы» → «Роли», чтобы применить или отклонить предложения пересмотра."}'\n\`\`\``,
        ]
      : []),
    `В конце (даже если предложений 0) обязательно заверши пересмотр командой:\n\`\`\`sh\n${MGR} roles finish --run ${runId} --summary "Что проверено и сколько предложений внесено"\n\`\`\``,
    `## Сводка запусков за 30 дней\n\nЗапусков без роли (--as не указан): ${view.unassigned30d}`,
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

function printHumanList() {
  const view = listRolesView();
  for (const role of view.roles) {
    console.log(
      `${role.slug} [${role.kind} · ${role.origin}] ${role.model ?? "default"} · 30d=${role.runs30d}`,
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
      mode: { type: "string" },
      trigger: { type: "string" },
      note: { type: "string" },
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
  if (sub === "save") {
    if (!arg) throw new Error("usage: mgr roles save SLUG [--json] < role.json");
    const payload = JSON.parse(await Bun.stdin.text()) as RoleSaveInput;
    return print(saveLocalRole(arg, payload, "manual"));
  }
  if (sub === "reset") {
    if (!arg) throw new Error("usage: mgr roles reset SLUG [--json]");
    return print(resetLocalRole(arg, "manual"));
  }
  if (sub === "delete") {
    if (!arg) throw new Error("usage: mgr roles delete SLUG [--json]");
    return print(deleteLocalRole(arg, "manual"));
  }
  if (sub === "config") {
    const cadence = values.cadence as EvolutionCadence | undefined;
    const mode = values.mode as EvolutionMode | undefined;
    if (cadence && !CADENCES.has(cadence))
      throw new Error("--cadence must be off, daily or weekly");
    if (mode && !MODES.has(mode)) throw new Error("--mode must be propose or apply");
    return print(setEvolutionConfig({ cadence, mode }));
  }
  if (sub === "due") {
    const due = evolutionDue(Date.now());
    if (values.json) return print(due);
    return console.log(`${due.due ? "due" : "skip"}: ${due.reason}`);
  }
  if (sub === "apply") {
    if (!arg) throw new Error("usage: mgr roles apply PROPOSAL_ID [--json]");
    return print(applyProposal(arg));
  }
  if (sub === "dismiss") {
    if (!arg) throw new Error("usage: mgr roles dismiss PROPOSAL_ID [--json]");
    return print(dismissProposal(arg));
  }
  if (sub === "revert") {
    if (!arg) throw new Error("usage: mgr roles revert HISTORY_ID [--json]");
    return print(revertHistory(arg));
  }
  if (sub === "propose") {
    const action = values.action as RoleProposal["action"] | undefined;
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
    const state = readEvolutionState();
    if (state.active?.runId !== runId) return print({ ok: false, view: listRolesView() });
    const status = values.status === "failed" ? "failed" : "done";
    writeEvolutionState({
      active: null,
      lastRun: {
        ...state.active,
        endedAt: new Date().toISOString(),
        status,
        summary: values.summary?.trim() || "Пересмотр завершён",
      },
    });
    return print({ ok: true, view: listRolesView() });
  }
  if (sub === "evolve") {
    const trigger = values.trigger === "scheduled" ? ("scheduled" as const) : ("manual" as const);
    const note = values.note?.trim() ?? "";
    const state = readEvolutionState();
    if (state.active) {
      const live = await bb(["thread", "show", state.active.threadId]).catch(() => null);
      const status = live?.thread?.status;
      if (status === "active" || status === "starting") {
        return print({
          alreadyRunning: true,
          runId: state.active.runId,
          threadId: state.active.threadId,
          view: listRolesView(),
        });
      }
      state.lastRun = {
        ...state.active,
        endedAt: new Date().toISOString(),
        status: status === "error" ? "failed" : "done",
        summary: state.active.summary ?? "Предыдущий пересмотр завершён",
      };
      state.active = null;
      writeEvolutionState(state);
    }

    const runId = id("evo");
    const target = await resolveProject();
    const prompt = evolutionPrompt(runId, trigger, note);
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
    const active = {
      runId,
      threadId: spawned.id as string,
      startedAt: new Date().toISOString(),
      endedAt: null,
      trigger,
      status: "running" as const,
      summary: null,
      note: note || null,
    };
    writeEvolutionState({ active, lastRun: state.lastRun });
    return print({ alreadyRunning: false, runId, threadId: spawned.id, view: listRolesView() });
  }
  throw new Error(`unknown roles subcommand: ${sub}`);
}
