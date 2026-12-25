# mgr — the node runtime

`mgr` keeps a tree of responsibilities and values as Markdown notes and connects each node to a BB thread. The
Responsibilities plugin ships it, writes its launchers and reads its export for the «Узлы» screen. It never reads BB's
database: everything about threads goes through the `bb` CLI.

## Running

`bin/mgr` runs `src/mgr.ts` with Bun. The plugin writes launchers `<data folder>/bin/mgr` and
`<data folder>/bin/vault-note` that export the environment and exec the bundled scripts:

| Variable           | Meaning                                                                                         |
| ------------------ | ----------------------------------------------------------------------------------------------- |
| `MGR_HOME`         | Data folder: index, wiring, ledger, journal, overlays. Required.                                |
| `VAULT_DIR`        | Notes folder: the node notes live here, anywhere below it. Required.                            |
| `BB_CLI`           | Absolute path of `bb`; `bb` on `PATH` otherwise.                                                |
| `NODES_OWNER`      | The owner's actor id in assessments and focus lines. Default `owner`; no node key may equal it. |
| `NODES_OWNER_NAME` | The owner's display name in prompts and messages. Default «владелец».                           |

Errors go to stderr as `mgr: …` with exit 1. Long text goes on stdin. Prerequisites: Bun and git; `python3` for
`mgr watch`; git 2.38 or later and macOS `lockf` for `vault-note commit`.

## Data folder

| Path                                                                                                             | Written by                                             | Contents                                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `registry.json`                                                                                                  | every change                                           | `{version, generatedAt, managers, orientirs}`: one entry per node with `key`, `kind`, `title`, `parentKey`, `inside`, `level`, `threadId`, `projectId`, `environmentId`, `provider`, `model`, `reasoningLevel`, `rhythm`, `watch`, `places`, `note`. The plugin's managers file. |
| `state/thread-context.json`                                                                                      | every change, and right after a node thread is spawned | `{version: 1, threads: {<threadId>: "<instruction>"}}`, see below.                                                                                                                                                                                                               |
| `state/wiring.json`                                                                                              | `mgr`                                                  | `{<key>: {thread, project, env}}`.                                                                                                                                                                                                                                               |
| `state/dispatched.json`                                                                                          | `dispatch`, `close`, `ctx`                             | The ledger of open child threads: `{<threadId>: {by, key, topic?, at}}`; automatically pruned of archived or missing threads.                                                                                                                                                    |
| `state/dispatch-log.jsonl`                                                                                       | `dispatch`                                             | 30-day dispatch telemetry per launch: role, model, model-override flag, worktree usage and mode.                                                                                                                                                                                 |
| `state/roles-config.json`, `state/roles-evolution.json`, `state/role-proposals.json`, `state/role-history.jsonl` | `roles`, UI                                            | Disabled role list, evolution cadence/mode (`off \| daily \| weekly`, `propose \| apply`), active/last review run, pending/applied proposals and role revision audit log.                                                                                                        |
| `state/journal.jsonl`                                                                                            | `sprout`, `review`, `journal look`, `journal undo`     | What the system did without the owner, append-only.                                                                                                                                                                                                                              |
| `state/value-events.jsonl`, `state/measures.json`, `state/reviews.json`                                          | values, measures, reviews                              | `reviews.json` holds `since` (written by `init`) and when each review was last taken up.                                                                                                                                                                                         |
| `state/plain-notes.json`                                                                                         | `export`                                               | Notes that are not nodes, with the change time and size they had when read; a scan opens a note again only when either differs. Safe to delete.                                                                                                                                  |
| `state/signals/`                                                                                                 | the signals runtime                                    | Read by `export` (`events.sqlite`).                                                                                                                                                                                                                                              |
| `bin/`                                                                                                           | the plugin                                             | Launchers.                                                                                                                                                                                                                                                                       |

Overlays: a file in the data folder wins over the bundled one. `MANAGERS.md` replaces `rules/MANAGERS.md`,
`roles/<role>.md` replaces or adds a role, `commands/<name>.ts` adds a command (same shape as `src/commands/*.ts`),
`guarded-folders.txt` lists notes folders that `vault-note` edits only with `--zone-ok`. Frontmatter sets models and flags:
`model` and `asleep` (level «спит») in `MANAGERS.md` for responsibility threads, `model` in `roles/value.md` for value
threads, `kind` (`executor` or `system`), `worktree`, `readonly`, `can_delegate`, `model`, `other` (verifier) and
`fallback` (when the role's provider is out of quota) in a role. Two-part models (`provider/model`, without an effort
suffix) omit `--reasoning-level` and unsupported `--service-tier` flags; without a model BB uses the project's
remembered choice. `mgr dispatch --model provider/model[/effort]` replaces the role's model for one task;
`mgr help dispatch` lists active executor roles with their models and omits disabled and `kind: system` roles.

## Notes

A node is a note with `node: <key>` in its frontmatter, then the system block: `## Ответственность` (`## Ценность` for a
value or goal, `## Ограничение` for a limit) with `###` sections, `## Сейчас`, `## Решения`. `mgr` rewrites only its own
lines; the rest of the note stays byte for byte. Relations are wikilinks: `parent`, lines in «Влияет», «Споры» and
«В фокусе». The root of values is the value without a parent; assessments go to `Оценки.csv` beside its note.

`mgr init --project ID` creates the first two nodes of an empty notes folder: the root of responsibilities (key `root`)
and the root of values (key `whole`), each in its own folder. Every later node is created by `mgr`:
`orient add` (values and goals), `sprout` (a responsibility under a responsibility, or a part of values).

## Commands

`mgr help` lists them; `mgr help NAME` shows one.

| Command                                                                                                                                     | Does                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `init`                                                                                                                                      | the two roots of an empty notes folder                                   |
| `list`, `children`, `card [set]`, `home`, `places`, `validate`, `index`, `whoami`                                                           | read and change the tree                                                 |
| `orient add`, `sprout [keep\|rm]`                                                                                                           | new nodes                                                                |
| `value assess\|keep-title`, `influence add\|set\|remove`, `dispute add\|resolve\|reopen`, `principle add\|list\|rm\|set`, `focus add\|drop` | the value side                                                           |
| `review answer\|undo day`, `journal [undo]`, `guide`, `measure`                                                                             | reviews, the journal, a guided session, measures                         |
| `rhythm apply\|automations`, `looks due`, `journal look`                                                                                    | rhythms and planned looks, below                                         |
| `thread`                                                                                                                                    | the node's thread, spawned on first need                                 |
| `ctx`                                                                                                                                       | the node's card, «Сейчас», decisions, open children and rules, read-only |
| `dispatch`, `close`                                                                                                                         | child threads, below                                                     |
| `roles`                                                                                                                                     | role catalog, history, config and controlled evolution proposals         |
| `watch`                                                                                                                                     | `python3 -B ../signals/watch.py` with the same arguments                 |
| `export --json`                                                                                                                             | the board, below                                                         |

## Contracts

### `export --json`

One JSON object: `subscriptions` and `monitors` (from `state/signals/events.sqlite`, empty without it),
`generatedAt`, `roots: {responsibilities, values}` (keys or null: an empty folder is not an error), `arithmetic`
(`states`, `strengths` with factors), `nodes` (`key`, `kind`, `title`, `parentKey`, `inside`, `level`, `horizon`,
`threadId`, `note`, `sections`, `principles`, `now`, `changedAt`, `measure`, `sprout`, `asleep`; responsibilities add
`rhythm`, `rhythmBy` and `rhythmAutomation`; values and goals add `draftTitle`,
`review`, `assessment`, `assessments` (30 days), `stale`, `filled`; goals add `state` and `progress` from their
measure), `influences`, `disputes` (with `applied`), `valueEvents` (14 days), `focus`, `reviews` (`rhythms`, `due`,
`today`: the day card; null without a root of values), `journal` (14 days, with `undoable` and `undone`), `measures`.
`changedAt` is the modification time of the node's note file in epoch milliseconds: when the card was last written
on this machine, whoever wrote it.

### Thread context

`state/thread-context.json` maps each node thread to a short instruction: which node the thread is, its card path,
the start of «Что это», «Зачем», «Можно без вопроса», «Только с тобой» (a value: «Что это», «Голос»), for a
responsibility who does its work, and the rule for
`<data folder>/bin/mgr ctx` (read-only): run it once when the work needs the card, «Сейчас» and the rules, go on with
the next step after a context compaction, and read again only when the facts changed or the work cannot go on
without them. Who does the work is one sentence: the thread keeps an answer that a couple of commands can give, the
task statement, reading the result, the decision and the acceptance; finding causes, research, code, checks and
operations go to an executor in its own child thread, and while that executor works the thread does none of its
task. `mgr ctx` prints the same sentence among its first lines, before the card, so a reader who cuts the output still
gets it. BB cuts a thread's contributed instruction at 4096 characters, and the plugin puts the child rules after the
entry: an entry too long for both loses the end of its card start, never a rule.
Only node threads appear:
executors, guides and other threads get nothing. The plugin returns the entry for the thread being started from
`bb.agents.contributeInstructions`. `mgr thread` writes the entry right after the spawn and starts the first turn
10 seconds later, so the first provider session is built with it. After a plugin update `mgr index` rewrites the
entries in the new version's wording. A provider session that already runs keeps the instruction it was built with
until BB builds it again: after BB's idle timeout for provider sessions or a restart.

### Child threads

`mgr dispatch` works from any BB thread. It spawns the child with `--parent-thread <caller>` and
`--parent-notifications auto` (`stuck` for `--topic`), and records `{by: caller, key: node or null}` in the ledger
right after the spawn (and appends to `state/dispatch-log.jsonl`). Both node and plain threads may omit `--as` to
dispatch cleanly without a role template; role metadata or `--worktree` / `--no-worktree` controls isolated Git
worktree creation independently of role name.

Dispatch reads the caller, only the explicitly requested `--quote-msg MSG` messages (never implicit parent tail
history), and the account pool for a quota fallback in parallel.
It reuses the caller's `thread show` for the parent chain, child limit and environment within that invocation.

`--model provider/model[/effort]` (the format of a role file) replaces the role's model for this task. With it the
quota `fallback` is not applied, `--of` still refuses a model on the author's provider, `--big` is refused, and a
`--fork` refuses a model of another provider.

The brief asks for a proportionate final answer with the result and a check or blocker, plus a path, link or
commit for details. BB delivers it automatically. Only a `--fork` sends it via
`bb thread tell CALLER --mode queue --message-file -`, once per turn, because BB keeps forks silent
(`bb guide threads`). With `--topic` only blockers go to the parent, including for a fork. An executor without
`can_delegate: true` receives no `children.md` delegation instructions and handles the task itself.

A child started with `bb thread spawn` has no ledger entry. `mgr close` refuses it and `mgr ctx` lists it as one the
starter archives with `bb thread archive` after acceptance.

`mgr close THREAD` archives a child only for the thread that dispatched it (or the node it worked for), and only when:
it has a ledger entry, it is not a `--topic`, its status is `idle` with no queued messages, it has no pending
interaction, no person typed in it (`bb thread history` without automation prompts and other `[`-tagged inputs), its last output asks nothing, no thread below it is unfinished
or still open in the ledger, and its own worktree (an environment other than the caller's) has no uncommitted changes and
no commits that exist on no other branch or remote. `mgr ctx` and `mgr dispatch` prune archived or missing entries from
`state/dispatched.json`. Each refusal says why. It never closes a thread by idleness or
title, and it closes one thread per call.

The last-output check skips code, quoted Markdown lines and question marks in link captions, URLs and
quotations embedded in a report. It also checks capitalization and the surrounding words for an
unquoted title, as in **Проверил игру Где маяк? и карту.** A separate question still blocks closure
in **Оставить название «Где маяк?»? Оба названия проверены.** So does **Нужно от тебя**.

BB 0.52.0 exposes a Codex form reply in thread history as text. The manager cannot tell a selected
option from the same words typed by the user, so that entry still blocks closure after the form is answered.

`rules/children.md` is the short rule the plugin adds to agents' instructions when delegation applies (omitted for
dispatched executors whose role lacks `can_delegate`); `{{mgr}}` stands for the launcher path.

`mgr roles` (`list`, `history`, `change`, `save`, `reset`, `disable`, `enable`, `remove`, `config`, `due`, `evolve`,
`propose`, `apply`, `reject`, `reopen`, `rollback`, `finish`) manages local roles and evolution from the CLI and backs
the plugin's «Роли» screen.

### Subscriptions

`mgr watch` passes its arguments to the signals runtime; `bb signals` is the same contract from the plugin, with the
invoking thread as the subscriber. Verbs: `add NAME --scope "…" [--tier immediate|digest|pull] [--source NAME]…
[--exact]`, `update NAME [--if-revision N] …`, `history NAME`, `remove NAME`, `list`, `read [ID…]`, `ack ID…`,
`noise ID…` and `report`. The operator can run `mgr watch report --all` for [weekly activity, automatic closures
and the current unread queue](../signals/README.md#reports) across threads, or `mgr watch status` for live state.
`source` registers a source ([signals/README.md](../signals/README.md#sources)). The runtime uses `tick` and `redeem`.
File sources deliver only to interests that name them (`--source <instance>`, or `--source files:*` for
every added folder; the notes folder only by `--source vault`) and always as pull.
Use `--object` for non-file sources only. To filter files, put `Paths: [[folder/file.md]]` on a
separate line in `--scope`. An [update with `--all-objects`](../signals/README.md#interests) clears saved object filters.

### Rhythm and looks

Frontmatter of a responsibility's card:

```yaml
rhythm: неделя # события | день | неделя | месяц | 1–90 (days); absent: not chosen
rhythm_by: delegated # optional: chosen on the owner's behalf; absent: the owner's choice
rhythm_automation: auto_… # optional: this BB automation carries the rhythm; the plugin sends no looks
```

`день` is 1 day, `неделя` 7, `месяц` 30. With `rhythm_automation` the value may also be a label of what the
automation does, such as `дважды в день`: the plugin keeps no dues for it. `mgr card set KEY rhythm VALUE` is the
owner's choice: it removes both marks, an empty value removes the rhythm, and a node cannot set its own.

`mgr rhythm apply [--dry-run] FILE|-` imports decisions:

```json
{
  "decisions": {
    "site": {
      "rhythm": "раз в неделю",
      "by": "delegated",
      "check": "What changed for the users.",
      "check_replaces": "The exact text «По ритму» has now",
      "check_adds": true,
      "automationId": "auto_…"
    }
  },
  "proposals": { "blog": { "rhythm": "раз в месяц" } }
}
```

- Only `decisions` is applied, by node key; every other field and section of the file is ignored.
- `rhythm`: as on the card, or in words: `по событию`, `раз в день`, `раз в неделю`, `раз в две недели` (14),
  `раз в месяц`, `раз в N дней`, `нет (спит)` (no rhythm). With `automationId` any other text is kept as a label.
  An unknown node or rhythm applies nothing and names the entry.
- `by` is required: `owner` or `delegated`. An entry without it is not applied and is named, whatever else it says.
- `check` goes to the card's «По ритму» when the section is empty. A different text there stays and is named, unless
  `check_replaces` equals it exactly (then `check` replaces it) or `check_adds` is true (then `check` is added after
  it). The look quotes the section word for word.
- `automationId` ties the rhythm to that BB automation. Another automation of the same thread changes nothing. The
  dry run says whether the automation is found and lists the thread's other enabled schedules. BB automations are
  never created, changed or paused.
- `proposals` without a decision are counted as drafts: not applied, not stored, not shown.
- Prints `ритм: N · «По ритму» записано: M · дописано: A · формулировка отличается: K · без by: B · черновиков: D ·
без изменений: Z`. A second run of the same file changes nothing.

The plugin keeps the looks in its own database and is the only one that sends them:

- `mgr looks due [--json]` asks the plugin (`bb signals looks`) and prints its choice: whether looks are on, the
  looks a day the chosen rhythms come to, who gets the next look, who is late by more than half a period, and for
  each responsibility its due or the reason there is none. It sends nothing.
- `mgr rhythm automations` prints `{<automation id>: on | paused | unavailable}` for the cards that name one.
- The plugin uses `mgr journal look KEY [DUE]` with the line on stdin. The due time in epoch milliseconds gives
  the entry a stable ID. A corrected outcome appends to the file and replaces the entry in the journal view.
  Older entries without a due keep their own IDs. A node cannot write or undo its own look.
- The plugin follows the receipt's request ID through BB's accepted input and turn end. It checks recent
  unfinished requests at startup and on activity in those threads. Only a matching `retryOfRequestId` can
  change a failed turn to a completed one. A pending async question without a turn ID counts when it opened
  during the look. Any pending interaction keeps the next planned look waiting.

## Tests

`bun test mgr` builds a temp data folder, a temp notes folder and a fake `bb` per test; nothing reaches BB or real
notes.
