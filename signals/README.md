# Signals runtime

The signals runtime collects new items from sources, matches them to the interests that BB threads
registered, and delivers matches through the plugin. Threads use it as `bb signals …`. The plugin
runs it with Python 3.9 or later; it needs no packages beyond the standard library.

To put a question or result into **«Нужен ты»**, use [`bb signals card`](../README.md#post-from-a-thread)
in the thread that owns it. The plugin handles cards directly when Nodes is on, even with the
collector off. They do not create a subscription or acknowledge a signal.
Use known author names and handles in source labels. For a decision backed by existing reports,
`bb signals card help` includes a question with attributed quotes and conditions and a follow-up
result linked to the delivered selection. Verify execution before posting that result.

## Processes and environment

| Command                                                                                                                          | Who runs it                     | What it does                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `python3 -B signals/watch.py tick`                                                                                               | the plugin, once a minute       | Polls due sources, classifies new jobs with Jev, delivers due matches. Exits at once when another tick holds `runner.lock`. Finishes within 220 seconds. |
| `python3 -B signals/watch.py add\|update\|history\|remove\|list\|read\|ack\|noise\|report\|redeem\|status\|source\|files-remove` | the plugin and `mgr watch`      | Subscription and operator verbs, below.                                                                                                                  |
| `python3 -B signals/files/files.py watch`                                                                                        | the plugin, one process         | Records file changes for every enabled Files folder. See [Files sources](files/README.md).                                                               |
| `python3 -B signals/files/build.py`                                                                                              | the plugin, before the recorder | Compiles the FSEvents module with `/usr/bin/clang` once per source revision.                                                                             |

If the tick command fails, **Status** shows the last line of standard error or the first line of
the error message. The local `signals tick` warning records elapsed time (`durationMs`), the command
limit (`limitMs`) and, when available, `code`, `signal` and `killed`. It omits the command and its
output. These fields alone cannot confirm a timeout.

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
stops it after 7 seconds. One call carries up to 24 questions, one per item and interest; file
questions come from one folder and never share a call with other sources. Items of one object (a
chat, an issue, a page) are judged together: the request shows them side by side with up to six
earlier items from that source and object within six hours of the first candidate. The collector
keeps up to 1,800 characters of each message and uses up to 300 characters per earlier item.
It labels the owner's messages in both `earlier` and
`messages`. The request is one JSON object on stdin:

```json
{
  "state": {
    "conversations": {
      "c0": {
        "source": "tg:1",
        "earlier": ["Чат дома\nКто дома завтра утром?"],
        "messages": { "41": "Чат дома\nВ 10 отключат воду", "42": "Чат дома\n[photo]" }
      }
    }
  },
  "questions": {
    "q0": {
      "type": "noul",
      "instructions": {
        "question": "Does message 41 in `conversations.c0.messages` belong to this listener's interest? …",
        "interest": "…"
      },
      "criteria": { "true": { "what": "…" }, "false": { "what": "…" } }
    }
  }
}
```

The command prints one JSON object on stdout with an answer for every question:
`{"answers": {"q0": {"noul": 0.91}}}`. At the interest's bar (0.6 unless its thread's verdicts raised
it) or above the item is a match; below it is dropped.
There is no third state. No
answers, an `error` field, invalid JSON or a timeout leave the jobs waiting for a later tick. Each
call adds one line to `MGR_HOME/logs/jev.jsonl` with the time, question keys, duration and answers or
error; event text is not logged.

## Interests

`add NAME --scope TEXT [--tier immediate|digest|pull] [--source ID …|--all-sources] [--object ID …|--all-objects] [--exact | --include-outgoing]`
registers an interest of the calling thread. The same call with the same values keeps the revision.
`update NAME --if-revision N` edits it; omitted fields stay. `history NAME` lists earlier revisions.
`list`, `read [ID …]`, `ack ID …`, `noise ID …`, `report` and `remove NAME` act on the calling thread only.

- Immediate can wake a thread 90 seconds after its last wake. Digest waits 30 minutes after both
  the match became ready and the thread's last wake. Delivery runs on the next eligible tick.
  Pull never wakes the thread. The thread reads matches when it returns to the task.
- A subscription without `--source` gets every general source. A source registered with
  `--explicit-only` reaches only subscriptions that name it.
- File sources (`vault`, `files:NAME`) are always explicit and always pull, whatever the tier and
  `--exact` say. `--source 'files:*'` names every added folder. The notes folder needs `--source vault`.
  To limit files before any model call, put `Paths: [[folder/file.md]]` on a separate line in
  `--scope`. List exact paths relative to the watched folder on that line, as in `[[a.md]] [[b.md]]`.
- `--object` filters non-file sources before any model call. Give an exact ID for a chat or issue,
  or a prefix ending in `*` for a repository (`--object 'acme/tool/*'`). With mixed sources,
  `--object` applies only to non-file items and `Paths:` only to files. Each built-in adapter
  defines its objects. `read` and `report` show them.
- `--exact` marks every item of the named non-file sources as a match without Jev.
- `ack` says a signal was used; `noise` says it was not what the interest is for (it also corrects an
  earlier `ack`). Both close the signal for this thread, and both are kept for 30 days as the thread's
  verdicts together with the judge's answer for that item.
- Verdicts tune the interest. `noise` answers with the command to rewrite the interest at once, while
  the thread remembers why the item was wrong. And the bar of the interest moves by itself: once the
  thread has called five items noise and acked ten, the bar rises from 0.6 to the lowest of 0.65–0.9
  that would have dropped four of five of the noise and kept nine of ten acked ones. The judge's
  answers for wanted items vary, so fewer verdicts do not move it. When noise was judged as high as the
  wanted items no bar helps, the bar stays, and the weekly review says to rewrite the interest.
- A match waiting to be read (pull tier and file sources) is closed after 14 days unread.

`read` returns pending matches with `id`, `source`, `ref`, `object`, `brief`, `state`, `name`, `tier` and
`revision`. For a batch of file changes, `brief` holds the batch summary and the paths chosen for this
subscription's interest, never another interest's evidence.

`add` and `update` reject object filters when all named sources are files. An update keeps omitted
fields, including saved object filters. To clear them and select a file in one update, use the
current revision from `bb signals list` and include the full scope.

```sh
bb signals update invoices --if-revision 1 --all-objects --scope "Invoices from our suppliers
Paths: [[accounts/invoices.md]]"
```

### Outgoing Telegram messages

By default sent messages only help the judge interpret later items. To also judge what you send
without waiting for a reply, run the command in the subscribing thread. Use one registered
`adapter.py tg ACCOUNT` source and one exact positive chat ID. For example, with a fictional chat:

```sh
bb signals add plans --source direct --object 42 --tier digest --include-outgoing \
  --scope "Meeting plans and changes from either person. Skip automatic replies."
```

For an existing interest, check `bb signals list` and use its revision. If the scope only asks for
incoming messages, update the wording in the same command. Keep the same topics and exclusions
within the 1,200-character limit. This example enables outgoing messages on a different interest
at revision 1. The second command turns them back off.

```sh
bb signals update meetings --if-revision 1 --include-outgoing \
  --scope "Meeting plans and changes from either person. Skip automatic replies."
bb signals update meetings --if-revision 2 --no-include-outgoing
```

- Only this interest gains candidates. The chat must have type `private` in the cache. Wildcards,
  multiple chats, source wrappers, chat-list adapters and `--exact` are unsupported. Changing the
  source or chat requires choosing the option again or disabling it.
- `list` and `history` show `outgoing_since` in Unix seconds, or `null` when off. Only messages sent
  after that second qualify. Turning it on leaves the cursor and earlier events alone. Turning it
  off retires pending outgoing jobs. Messages remain available as context.
- The usual interest, Jev threshold and tier apply. `read` marks these items with `outgoing: true`.
  The wake names the outgoing IDs and tells the thread to avoid automatic replies and resends.
  Keep this option off for threads that automatically send into the same chat. Some clients,
  including `tg send` when Telegram returns a full message, leave no distinct automation marker.

### Reports

`bb signals report` shows each interest of the calling thread.

- `judged`, `matched`, `acked`, `noise`, object counts and the top three objects describe retained jobs
  from the last seven days. Acknowledgements and noise refer to the current answers on those jobs.
- `waiting` counts the entire unread queue now, including matches older than seven days and those
  beyond the first page of `read`.
- `expired` counts automatic closures in the last seven days, by closure time. An unread pull or file
  match leaves the queue after 14 days. Closing it adds no new judgment, match or object to the week.
  Closures before the upgrade have no recorded time and cannot be reconstructed.

The thread also sees the current `bar`, object titles and the latest noise examples with the judge's
answer. The operator's `mgr watch report --all` gives the same counts across threads without titles
or examples. In its `jobs` summary, `ready`, `sending` and `delivered` break down the current unread
queue, `expired` counts weekly closures and other states cover retained jobs from the week. Source
status is current and metric counters are cumulative.

### SideQuestions

For repeated, costly mistakes, check the input and the decision rule first. In Signals, check the
interest revision, source, object and file filters, and whether `--exact` bypassed Jev. Use the
existing bar adjustment above as the baseline. Raising the bar cannot fix a noisy item scoring
higher than a useful one. `ack` and `noise` cover only matches, so include independently labelled
cases that the current rule misses.

1. Use only made-up cases with live actions disabled. Decide up front what each error costs and what
   improvement would justify extra calls. Keep related events, revisions and retellings of the
   same task together. Reserve whole groups for a final test before tuning anything.
2. Compare three variants on the same model version, starting state and information available at
   decision time. Ask the direct question alone, retune it without new questions, then try adding
   questions about independent features (e.g. “Did the deadline change?” and “Is the task closed?”).
   Choose questions, weights and thresholds on the tuning groups only.
3. Freeze the variants. On the held-out groups, compare which errors each variant fixes or adds.
   Count misses and false alarms separately. Score other outputs against their own goals. Measure
   cost per decision and latency (median and p95). Account for tuning costs separately. Keep the
   simpler approach unless the gain over the best simple variant justifies the cost and delay.

## Delivery

For each due thread the tick claims up to 30 matched items (about 12,000 characters) in SQLite
(`sending`), stores a one-use ticket (SHA-256, 60 seconds) and runs `bb signals dispatch TICKET`.
The plugin redeems the ticket through `watch.py redeem`, which returns
`{thread, signals: [{ids, source, ref, quote, time, interests, outgoing?}]}` from the claimed rows only.
`outgoing` lists the signal IDs for the owner's messages when present. Delivery groups the rows into one
signal per object, with the matched items of that chat, issue or page in order and their shared
title said once. The indented block holds untrusted data, including the quote, source, time, interests and
references. No second read is needed. When the recipient is a node whose planned look is due and no other look is running (README,
«Rhythm and looks»), the look's text goes first and takes the same receipt. The plugin sends one message from its hidden «Сигналы» sender thread, ending with
the ready `bb signals ack …` command for every ID in it and the `bb signals noise` form, with
`queue-if-active`. The reply must carry the plugin and sender IDs plus the BB message sequence (`sent`)
or queued message ID (`queued`); the tick stores it in `bb_wake_receipts`.

- One receipt per thread and event: several matching subscriptions never send an event twice.
- If preparing a look fails, the ready signal still goes out. If saving the look's receipt fails after
  sending, the collector still receives the original BB receipt.
- An unknown outcome stays `sending` and is never retried automatically. A retry happens only after
  an explicit refusal before the SDK call: the tick revokes a live ticket or the plugin confirms that
  this very call redeemed it and stopped.
- Delivery and weekly reviews look up due threads by ID (`bb thread list --include-hidden`, up to 200
  `--thread` arguments per call), so a subscriber can be anywhere in the thread list.
- Archived or deleted subscriber threads lose their subscriptions only on positive evidence from BB.
- A thread with a pending question, or the thread of a node marked `спит` in
  `MGR_HOME/registry.json`, is skipped until a later tick. Sleeping threads are skipped before the
  thread list is read, so their waiting matches cost no BB call.

### Weekly review

After Monday 10:00 local time every thread with interests gets one message a week from the same
sender, at most one thread a tick: for each interest the counts of `report`, and when all matches came from one or two objects out of ten or more judged, those
objects as what was seen (for an item such as `owner/repo/12` also its container, `'owner/repo/*'`,
as the limit that takes the next items too; a seen item or link is never offered as the limit); a hint
when much of what the thread answered was noise, or when pull matches wait unread. The message holds
numbers, names and IDs only, never source text; the thread reads examples with `bb signals report`
and tunes, limits or removes its interests. A thread whose interests judged nothing that week gets no
message, even if older matches are waiting or expired this week. A thread first seen this week gets
its first review at the next Monday.

## Sources

Register a command with arguments, without a shell:
`watch.py source --interval 120 [--explicit-only] [--owner KEY] NAME COMMAND arg …` (from a thread,
`mgr watch source …`). `COMMAND` is either the name of a built-in adapter below, which runs from the
installed runtime with the runtime's Python, or the absolute path of your own executable, which runs as
given. A source keeps the command as registered, so a built-in adapter's name keeps working after a
plugin update moves the runtime; the path of a file inside the installed plugin does not. A command of
your own that supplies an environment, such as `/bin/zsh -c 'exec "$@"' NAME python3 -B
project_sources/linear.py …` or `op run -- …`, may name a built-in adapter the same way: the name is
replaced by its path in the current install.
The command reads one JSON object from stdin (`cursor`, initially `null`; `now` in Unix seconds;
`limit`) and prints `{cursor, events, more?, remoteRead?}`. Each event has a stable string `id`,
`time` in seconds, `text`, an optional `ref` and an optional `object`: what the item belongs to, such
as a chat or an issue (`ref` when absent). An event with `"context": true` is the owner's own
message. The collector keeps it for judging what the same object brings next. Only the
[private Telegram opt-in](#outgoing-telegram-messages) can also create a job for it.
An event with `"replace": true` may come again under the same `id` with
more text, such as an album that got its caption: the stored text is replaced and the item is asked
again only for interests that had not matched it, in threads that were never woken about it. Nobody
is woken twice, and an event without the mark stays as it first came. Custom adapters must omit the
agent's own actions and mark the owner's messages as context to prevent feedback loops.
With `cursor: null` a source records a starting position
and returns no events. Re-registering the same command keeps the cursor; a different command needs a
new name. Names of removed sources stay retired. File sources come from the Files settings only.

Built-in adapters:

- `adapter.py tg ACCOUNT [CHAT_ID …]` (the `tg` CLI): new Telegram messages. Object: the chat ID.
  - Without chat IDs it returns private chats, groups and channels that are not muted, messages that
    mention the owner, and muted groups where the owner wrote in the last 14 days. The other messages
    of muted groups and channels are skipped before any model call.
  - With chat IDs it returns exactly those skipped messages of the listed chats, so the two kinds of
    source never return the same message, unless the chat's mute state or the owner's activity changes
    between their reads of it. Register it under its own name with `--explicit-only` and name it in
    the subscription. A different list of chats needs a new source name.
  - The owner's own messages pass the same filter with `"context": true`. The adapter also sets
    `"privateOutgoing": true` for an ordinary outgoing `message` in a private chat. Bot, business
    bot, scheduled, offline and short local send responses stay context only. Every live part
    of an album must qualify. An ordinary edit in place does not move the cache row or create
    another event. The album revision rules below still apply.
  - An album is one item: the chat title, the captions of its messages and a marker such as
    `[album: 3 photos, 1 video]`. Its `ref` leads to the message with the caption. An album is finished
    when the `tg` cache has received no message of it for 30 seconds; until then the source waits
    before the album's newest message, and the messages cached after it wait with it. When a message
    of the album is cached later, or one of its messages is edited (an edit keeps its cache row, so
    albums edited since the last read are looked up behind the cursor by their update time), the album
    comes again with `"replace": true`. The lookup covers the last 20,000 cache rows and albums of the
    last six days. An edit the `tg` cache has not fetched cannot be seen.
- `adapter.py wa STORE` (`wacli`): new WhatsApp messages; the owner's own carry `"context": true`.
  Object: the chat JID.
- `adapter.py gmail ACCOUNT [CASES]` (`gog`): new mail. `CASES` is an optional JSON file of case rules
  by account, see `gmail_context.py`. Object: the thread ID.
- `web.py URL`: visible text of one page with conditional requests. Object: the URL.
- `project_sources/github_account.py LOGIN [REPOSITORY_LIST]`: the notifications of the `gh` account
  `LOGIN`, plus a weekly search of open work in the listed repositories (`owner/name`, whitespace
  separated). Object: `owner/name/NUMBER` for an issue or a pull request, `owner/name/KIND` for
  another notification, where `KIND` is GitHub's subject type such as `Release` or `CheckSuite`. All
  items of one issue or pull request start with the same line.
- `project_sources/linear.py TEAM_KEY VIEWER_EMAIL`: issue changes and new comments of one team, read
  with `LINEAR_API_KEY`. Object: the issue identifier such as `ENG-12`. The first line of every item
  is the issue: identifier, title, state and assignee.

An adapter may exit non-zero with the single stderr line `bb-signal-error REASON`. `auth`, `config`,
`schema` and `executable` show as errors at once; other reasons retry from 30 seconds, doubling up to
15 minutes. Three failures with evidence of a source-specific problem turn the source into an error.
Without a route on macOS, transport failures count as `offline`. Adapter output never enters
diagnostics.

## Status

`watch.py status` prints JSON:

- `sources[]`: `status` (`pending`, `ok`, `retrying`, `error`), `reason`, `error`, `failures`,
  `healthy`, `lastAttempt`, `nextDue`, `nextRetry`, `lastTick`, `explicitOnly`, `pullOnly`.
- `jobs` by current state of the retained rows and cumulative `metrics` (`jev_calls`, `wakes`, `events`,
  deferral counters). Use [reports](#reports) for closure counts after cleanup.
- `tick`: `started`, `finished`, `result` (`ok`, `lifecycle-deferred`, `classification-deferred`,
  `delivery-deferred`, `failed`) and `inFlight`.
- `jev`: `set` or `jev-not-set`.
- `files`: the watcher build state and each folder's `state` (`off`, `folder-not-found`,
  `contains-data-folder`, `stopped`, `watching`, `waiting`) with its `reason` and, after
  [lost history](files/README.md#incomplete-history), `historyGap` (`from`, `to`).
- `retired`: folder source names that cannot be used again.

## Storage

`MGR_HOME/state/signals/events.sqlite` (WAL) holds subscriptions and their revisions, sources and
cursors, events, jobs, tickets, receipts and metrics. Schema version 5 adds file batch items, the tick
record and pull-only status for every folder source; earlier versions migrate in place on first use
without touching cursors, due times or receipts. Version 6 records the object of every event and ends
the uncertain state: such matches of the last day are judged again, older ones are closed. Version 7
adds the objects of an interest, the owner's own messages and the weekly review times. Version 8 keeps
the judge's answer with each match and the threads' verdicts. Version 9 keeps only the interest ID
and time of each automatic closure for seven days. Removing the interest deletes its closure records.
Version 10 adds the nullable outgoing activation time to interests and their revisions. Existing
interests start with the option off. The migration queues no work.
Event cleanup runs on its original schedule. `archive_registry.py` retires named sources and
subscriptions under `runner.lock` and keeps their configuration, routes and receipts.

## Tests

From the repository root, offline:

```sh
python3 -B -m unittest discover -s signals
python3 -B -m unittest discover -s signals/project_sources -t signals/project_sources
```

Each test uses its own temporary data folder. On macOS the Files tests also start the real recorder
on temporary folders; elsewhere they are skipped.
