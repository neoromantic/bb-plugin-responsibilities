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
`mgr watch`; macOS `lockf` for `vault-note commit`.

## Data folder

| Path                                                                    | Written by                                             | Contents                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `registry.json`                                                         | every change                                           | `{version, generatedAt, managers, orientirs}`: one entry per node with `key`, `kind`, `title`, `parentKey`, `inside`, `level`, `threadId`, `projectId`, `environmentId`, `provider`, `model`, `reasoningLevel`, `rhythm`, `watch`, `places`, `note`. The plugin's managers file. |
| `state/thread-context.json`                                             | every change, and right after a node thread is spawned | `{version: 1, threads: {<threadId>: "<instruction>"}}`, see below.                                                                                                                                                                                                               |
| `state/wiring.json`                                                     | `mgr`                                                  | `{<key>: {thread, project, env}}`.                                                                                                                                                                                                                                               |
| `state/dispatched.json`                                                 | `dispatch`, `close`                                    | The ledger of open child threads: `{<threadId>: {by, key, topic?, at}}`.                                                                                                                                                                                                         |
| `state/journal.jsonl`                                                   | `sprout`, `review`, `journal undo`                     | What the system did without the owner, append-only.                                                                                                                                                                                                                              |
| `state/value-events.jsonl`, `state/measures.json`, `state/reviews.json` | values, measures, reviews                              | `reviews.json` holds `since` (written by `init`) and when each review was last taken up.                                                                                                                                                                                         |
| `state/signals/`                                                        | the signals runtime                                    | Read by `export` (`events.sqlite`).                                                                                                                                                                                                                                              |
| `bin/`                                                                  | the plugin                                             | Launchers.                                                                                                                                                                                                                                                                       |

Overlays: a file in the data folder wins over the bundled one. `MANAGERS.md` replaces `rules/MANAGERS.md`,
`roles/<role>.md` replaces or adds a role, `commands/<name>.ts` adds a command (same shape as `src/commands/*.ts`),
`guarded-folders.txt` lists notes folders that `vault-note` edits only with `--zone-ok`. Frontmatter sets models:
`model` and `asleep` (level «спит») in `MANAGERS.md` for responsibility threads, `model` in `roles/value.md` for value
threads, `model`, `other` (verifier) and `fallback` (when the role's provider is out of quota) in a role. Without a
model BB uses the project's remembered choice. `mgr dispatch --model provider/model/effort` replaces the role's model
for one task; `mgr help dispatch` lists the roles with their models.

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
| `thread`                                                                                                                                    | the node's thread, spawned on first need                                 |
| `ctx`                                                                                                                                       | the node's card, «Сейчас», decisions, open children and rules, read-only |
| `dispatch`, `close`                                                                                                                         | child threads, below                                                     |
| `watch`                                                                                                                                     | `python3 -B ../signals/watch.py` with the same arguments                 |
| `export --json`                                                                                                                             | the board, below                                                         |

## Contracts

### `export --json`

One JSON object: `subscriptions` and `monitors` (from `state/signals/events.sqlite`, empty without it),
`generatedAt`, `roots: {responsibilities, values}` (keys or null: an empty folder is not an error), `arithmetic`
(`states`, `strengths` with factors), `nodes` (`key`, `kind`, `title`, `parentKey`, `inside`, `level`, `horizon`,
`threadId`, `note`, `sections`, `principles`, `now`, `changedAt`, `measure`, `sprout`, `asleep`; values and goals add `draftTitle`,
`review`, `assessment`, `assessments` (30 days), `stale`, `filled`; goals add `state` and `progress` from their
measure), `influences`, `disputes` (with `applied`), `valueEvents` (14 days), `focus`, `reviews` (`rhythms`, `due`,
`today`: the day card; null without a root of values), `journal` (14 days, with `undoable` and `undone`), `measures`.
`changedAt` is the modification time of the node's note file in epoch milliseconds: when the card was last written
on this machine, whoever wrote it.

### Thread context

`state/thread-context.json` maps each node thread to a short instruction: which node the thread is, its card path,
the start of «Что это», «Зачем», «Можно без вопроса», «Только с тобой» (a value: «Что это», «Голос»), and the order to
run `<data folder>/bin/mgr ctx` (read-only) at the start and after a context compaction. Only node threads appear:
executors, guides and other threads get nothing. The plugin returns the entry for the thread being started from
`bb.agents.contributeInstructions`. `mgr thread` writes the entry right after the spawn and starts the first turn
10 seconds later, so the first provider session is built with it.

### Child threads

`mgr dispatch` works from any BB thread. It spawns the child with `--parent-thread <caller>` and
`--parent-notifications auto` (`stuck` for `--topic`), and records `{by: caller, key: node or null}` in the ledger
right after the spawn. A node's thread names a role with `--as`; a plain thread may omit it.

`--model provider/model/effort` (the format of a role file) replaces the role's model for this task. With it the
quota `fallback` is not applied, `--of` still refuses a model on the author's provider, `--big` is refused, and a
`--fork` refuses a model of another provider.

BB wakes the parent for every child except a fork (`originKind` set: `bb guide threads`, "only source-derived forks
stay silent"). So the brief of a `--fork` tells it to send its verdict with `bb thread tell <caller> --mode queue`,
and the brief of every other child tells it to end its turn. Check this against BB when it changes: if BB starts
waking the parent for forks, that line makes two wakes.

A child started with `bb thread spawn` has no ledger entry. `mgr close` refuses it and `mgr ctx` lists it as one the
starter archives with `bb thread archive` after acceptance.

`mgr close THREAD` archives a child only for the thread that dispatched it (or the node it worked for), and only when:
it has a ledger entry, it is not a `--topic`, its status is `idle` with no queued messages, it has no pending
interaction, no person typed in it (`bb thread history` without automation prompts and other `[`-tagged inputs), its last output asks nothing, no thread below it is unfinished
or still open in the ledger, and its own worktree (an environment other than the caller's) has no uncommitted changes and
no commits that exist on no other branch or remote. Each refusal says why. It never closes a thread by idleness or
title, and it closes one thread per call.

`rules/children.md` is the short rule the plugin adds to agents' instructions; `{{mgr}}` stands for the launcher path.

### Subscriptions

`mgr watch` passes its arguments to the signals runtime; `bb signals` is the same contract from the plugin, with the
invoking thread as the subscriber. Verbs: `add NAME --scope "…" [--tier immediate|digest|pull] [--source NAME]…
[--exact]`, `update NAME [--if-revision N] …`, `history NAME`, `remove NAME`, `list`, `read [ID…]`, `ack ID…`,
`status`; `source` registers a source ([signals/README.md](../signals/README.md#sources)); `tick` and `redeem` are for
the runtime. File sources deliver only to interests that name them (`--source <instance>`, or `--source files:*` for
every added folder; the notes folder only by `--source vault`) and always as pull.

## Tests

`bun test mgr` builds a temp data folder, a temp notes folder and a fake `bb` per test; nothing reaches BB or real
notes.
