# Signals runtime

The signals runtime collects new items from sources, matches them to the interests that BB threads
registered, and delivers matches through the plugin. Threads use it as `bb signals …`. The plugin
runs it with Python 3.9 or later; it needs no packages beyond the standard library.

## Processes and environment

| Command                                                                                                           | Who runs it                     | What it does                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `python3 -B signals/watch.py tick`                                                                                | the plugin, once a minute       | Polls due sources, classifies new jobs with Jev, delivers due matches. Exits at once when another tick holds `runner.lock`. Finishes within 220 seconds. |
| `python3 -B signals/watch.py add\|update\|history\|remove\|list\|read\|ack\|redeem\|status\|source\|files-remove` | the plugin and `mgr watch`      | Subscription and operator verbs, below.                                                                                                                  |
| `python3 -B signals/files/files.py watch`                                                                         | the plugin, one process         | Records file changes for every enabled Files folder. See [Files sources](files/README.md).                                                               |
| `python3 -B signals/files/build.py`                                                                               | the plugin, before the recorder | Compiles the FSEvents module with `/usr/bin/clang` once per source revision.                                                                             |

Environment:

- `MGR_HOME` (required): the data folder. State lives in `MGR_HOME/state/signals/`, the Jev call log
  in `MGR_HOME/logs/jev.jsonl`.
- `BB_CLI`: absolute path of the `bb` command. Default `bb` from `PATH`.
- `JEV_CLI`: the command that matches items to interests, described in [Jev command](#jev-command).
  Unset: only items of non-file sources that an interest names with `--exact` match; file changes and
  all other jobs wait without model calls, and `status` reports `jev: "jev-not-set"`.
- `BB_THREAD_ID`: the subscriber for thread verbs; `--thread` overrides it for operators.

## Jev command

The tick runs `$JEV_CLI --compact raw` in `MGR_HOME/logs` with `JEV_TIMEOUT=5` in its environment and
stops it after 7 seconds. One call carries up to 12 questions; file questions come from one folder
and never share a call with other sources. The request is one JSON object on stdin:

```json
{
  "state": { "events": { "41.7": { "source": "files:reports", "text": "Папка: …" } } },
  "questions": {
    "q0": {
      "type": "choice",
      "instructions": {
        "question": "Does event 41.7 concern this listener's interest? …",
        "interest": "…"
      },
      "criteria": { "relevant": "…", "unrelated": "…", "uncertain": "…" }
    }
  }
}
```

The command prints one JSON object on stdout with an answer for every question:
`{"answers": {"q0": {"choice": "relevant", "confidence": 0.91}}}`. `relevant` makes the job a match,
`uncertain` (or any choice below confidence 0.65) a match to review, `unrelated` drops it. No
answers, an `error` field, invalid JSON or a timeout leave the jobs waiting for a later tick. Each
call adds one line to `MGR_HOME/logs/jev.jsonl` with the time, question keys, duration and answers or
error; event text is not logged.

## Interests

`add NAME --scope TEXT [--tier immediate|digest|pull] [--source ID …|--all-sources] [--exact]`
registers an interest of the calling thread. The same call with the same values keeps the revision.
`update NAME --if-revision N` edits it; omitted fields stay. `history NAME` lists earlier revisions.
`list`, `read [ID …]`, `ack ID …` and `remove NAME` act on the calling thread only.

- Immediate wakes the thread with the current matches. Digest waits 30 minutes. Pull never wakes;
  the thread reads matches when it returns to the task.
- A subscription without `--source` gets every general source. A source registered with
  `--explicit-only` reaches only subscriptions that name it.
- File sources (`vault`, `files:NAME`) are always explicit and always pull, whatever the tier and
  `--exact` say. `--source files:*` names every added folder; the notes folder needs `--source vault`. A line `Paths: [[folder/file.md]] …` in the
  scope limits a file interest to those paths before any model call.
- `--exact` marks every item of the named non-file sources as a match without Jev.

`read` returns pending matches with `id`, `source`, `ref`, `brief`, `state`, `name`, `tier` and
`revision`. For a batch of file changes, `brief` holds the batch summary and the paths chosen for this
subscription's interest, never another interest's evidence.

## Delivery

For each due thread the tick claims up to 10 events in SQLite (`sending`), stores a one-use ticket
(SHA-256, 60 seconds) and runs `bb signals dispatch TICKET`. The plugin redeems the ticket through
`watch.py redeem`, which returns `{thread, signals: [{id, source, ref, quote, interests}]}` from the
claimed rows only, and sends one message from its hidden «Сигналы» sender thread with
`queue-if-active`. The reply must carry the plugin and sender IDs plus the BB message sequence (`sent`)
or queued message ID (`queued`); the tick stores it in `bb_wake_receipts`.

- One receipt per thread and event: several matching subscriptions never send an event twice.
- An unknown outcome stays `sending` and is never retried automatically. A retry happens only after
  an explicit refusal before the SDK call: the tick revokes a live ticket or the plugin confirms that
  this very call redeemed it and stopped.
- Archived or deleted subscriber threads lose their subscriptions only on positive evidence from BB.
- A thread with a pending question, or the thread of a node marked `спит` in
  `MGR_HOME/registry.json`, is skipped until a later tick.

## Sources

Register a command with arguments, without a shell:
`watch.py source --interval 120 [--explicit-only] [--owner KEY] NAME COMMAND arg …` (from a thread,
`mgr watch source …`). `COMMAND` is either the name of a built-in adapter below, which runs from the
installed runtime with the runtime's Python, or the absolute path of your own executable, which runs as
given. A source keeps the command as registered, so a built-in adapter's name keeps working after a
plugin update moves the runtime; the path of a file inside the installed plugin does not.
The command reads one JSON object from stdin (`cursor`, initially `null`; `now` in Unix seconds;
`limit`) and prints `{cursor, events, more?, remoteRead?}`. Each event has a stable string `id`,
`time` in seconds, `text` and an optional `ref`. With `cursor: null` it records a starting position
and returns no events. Re-registering the same command keeps the cursor; a different command needs a
new name. Names of removed sources stay retired. File sources come from the Files settings only.

Built-in adapters:

- `adapter.py tg ACCOUNT` (the `tg` CLI), `adapter.py wa STORE` (`wacli`), `adapter.py gmail ACCOUNT [CASES]`
  (`gog`; `CASES` is an optional JSON file of case rules by account, see `gmail_context.py`).
- `web.py URL`: visible text of one page with conditional requests.
- `project_sources/github_account.py LOGIN [REPOSITORY_LIST]`: the notifications of the `gh` account
  `LOGIN`, plus a weekly search of open work in the listed repositories (`owner/name`, whitespace
  separated).
- `project_sources/linear.py TEAM_KEY VIEWER_EMAIL`: issue changes and new comments of one team, read
  with `LINEAR_API_KEY`.

An adapter may exit non-zero with the single stderr line `bb-signal-error REASON`. `auth`, `config`,
`schema` and `executable` show as errors at once; other reasons retry from 30 seconds, doubling up to
15 minutes. Three failures with evidence of a source-specific problem turn the source into an error.
Without a route on macOS, transport failures count as `offline`. Adapter output never enters
diagnostics.

## Status

`watch.py status` prints JSON:

- `sources[]`: `status` (`pending`, `ok`, `retrying`, `error`), `reason`, `error`, `failures`,
  `healthy`, `lastAttempt`, `nextDue`, `nextRetry`, `lastTick`, `explicitOnly`, `pullOnly`.
- `jobs` by state and `metrics` (`jev_calls`, `wakes`, `events`, deferral counters).
- `tick`: `started`, `finished`, `result` (`ok`, `lifecycle-deferred`, `classification-deferred`,
  `delivery-deferred`, `failed`) and `inFlight`.
- `jev`: `set` or `jev-not-set`.
- `files`: the watcher build state and each folder's `state` (`off`, `folder-not-found`,
  `contains-data-folder`, `stopped`, `watching`, `waiting`) with its `reason`.
- `retired`: folder source names that cannot be used again.

## Storage

`MGR_HOME/state/signals/events.sqlite` (WAL) holds subscriptions and their revisions, sources and
cursors, events, jobs, tickets, receipts and metrics. Schema version 5 adds file batch items, the tick
record and pull-only status for every folder source; earlier versions migrate in place on first use
without touching cursors, due times or receipts. `archive_registry.py` retires named sources and
subscriptions under `runner.lock` and keeps their configuration, routes and receipts.

## Tests

From the repository root, offline:

```sh
python3 -B -m unittest discover -s signals
python3 -B -m unittest discover -s signals/project_sources -t signals/project_sources
```

Each test uses its own temporary data folder. On macOS the Files tests also start the real recorder
on temporary folders; elsewhere they are skipped.
