# Files sources

A Files source watches one folder the user chose, with its subfolders, on macOS. Every folder is a
named source: the notes folder is `vault`, any other folder is `files:NAME`. One recorder process
serves all folders, with one FSEvents stream per folder. There is no initial scan and no periodic
walk of a folder.

## Configuration

The plugin is the only writer of `MGR_HOME/state/signals/files.json`:

```json
{
  "instances": [
    {
      "source": "vault",
      "name": "Notes",
      "root": "/absolute/notes",
      "enabled": true,
      "types": ["md"],
      "changes": ["created", "modified", "deleted", "moved"],
      "jevContext": "excerpt"
    }
  ]
}
```

- `source`: `vault` or `files:` plus a lowercase name (`files:vault` is not allowed).
- `root`: absolute path or `~/…`.
- `types`: file extensions without the dot; empty watches every file type.
- `changes`: the change types reported, at least one.
- `jevContext`: what Jev may see. `none`: the folder and the change counts. `path`: plus the file
  paths chosen for the interest. `excerpt`: plus the changed text of Markdown files.

On every tick the collector registers each configured folder as an explicit-only source with the
built-in adapter and keeps an existing row's cursor, due time and history. A disabled folder is not
polled and not watched; its checkpoint and spool stay, so turning it on resumes from where it
stopped. A changed `root` starts that folder from now unless it has an unresolved gap. A
[lost period](#incomplete-history) not yet reported is published first.
`watch.py files-remove files:NAME` archives the source and retires its name permanently.

Optional local filters live in `MGR_HOME/rules/files/<name>.json` (`vault.json` for the notes
folder): `skipNames` (any path part), `skipFiles` (file names) and `skipPrefixes` (paths from the
folder root), compared case-insensitively. Hidden files and folders and editor temporary files are
always skipped. For `vault`, the note files of node cards listed in `MGR_HOME/registry.json` are
skipped too.

## What a subscriber gets

Only subscriptions that name the folder (`--source files:NAME`, `--source vault`) or all added folders
(`--source files:*`, which leaves out the notes folder) receive its changes, always as pull: file
changes never wake a thread.

To select individual files, put `Paths: [[folder/file.md]]` on a separate line in `--scope`.
Only listed paths from a batch reach classification for that interest. The `--object` filter
applies only to non-file sources. See [how to update an interest](../README.md#interests).

The page waits until the folder has been quiet for 90 seconds and then publishes the settled burst:

- A copy, delete or move of a folder is one event for the top folder of the operation. Many changes
  in one folder outside such an operation (five or more) are one event for that folder. Other
  changes are one event per file.
- A batch summary names the folder, the change types with counts, the file types, and states what
  is unknown. A folder moved within or out of the watched folder, or moved in from outside, is one
  folder-level event: macOS does not report the files inside it, so the count is unknown.
- Each subscription reads its own part of a batch. The collector ranks the batch's files against the
  interest's own words (paths, and excerpts when `jevContext` is `excerpt`) before any size cap, so a
  rare matching file is found wherever it sits in the list. It keeps up to 8 files: the matching
  ones, closest first, then others spread over the batch. Jev gets the same files, limited by
  `jevContext`, in at most 1,800 characters per question: every chosen path, then excerpts in the
  same order until the limit. One model call covers up to 24 questions of one folder.
- A folder busy for more than 10 minutes settles path by path, each after its own 90 quiet seconds.

Change types come from the macOS flags and the stored revision of each file. A file seen before and
changed is `modified`; a file renamed within the folder is `moved` with its previous path; a new
file, or one moved in from outside, is `created`. The first atomic save of a file the recorder has
not read before therefore counts as `created`.

## Reading files safely

The reader opens every path component relative to the folder without following symbolic links, so a
link never leads outside the folder. Files up to 256 KiB are compared by the SHA-256 of all bytes:
saving identical bytes, atomically or not, produces no event, no model call and no wake. Larger files
are compared by size and three 1 KiB windows at the start, middle and end; a same-size edit between
the windows goes unnoticed. A file or subfolder the recorder's user may not read is skipped until
its next change; the rest of the folder goes on. For a known Markdown note Jev gets up to three
changed passages, 400 characters in total; for a new note, an excerpt from its start, middle and end.

## State and recovery

Each folder keeps its checkpoint, change queue, file revisions and outbox in `spool.sqlite`, under
`MGR_HOME/state/signals/vault/` for the notes folder and `MGR_HOME/state/signals/files/NAME/` for
others. During normal recording each callback stores its paths and the FSEvents position in one
transaction. After a restart the recorder replays the history since that position and opens the
folder for reading only after the replay (`ready.lock`). A page that the collector did not commit
is repeated with the same event IDs, so nothing is delivered twice.

Locks keep one recorder: `files/owner.lock` for the process and `owner.lock` in each folder's state.
The recorder refuses to start while another process holds either. It skips a folder whose root
contains the data folder. It runs until its standard input closes: the plugin keeps that pipe open,
so the recorder exits with the BB server, even when the server is killed.

### Incomplete history

macOS can report that it dropped events (`FSEvents reported incomplete history`). The recorder then
exits, the plugin starts it again, and the folder rereads history from its saved position. Every
loss gets this replay. The path, directory inode and journal UUID must still match, and the saved
native ID must be positive and no later than the current ID. A folder that 0.17.5 stopped because
history was lost again or its single replay was spent replays the same way. A folder whose replay
0.17.5 refused for an unusable position, journal or root stays stopped.

The replay commits all its batches together, including the last callback, only after `HistoryDone`.
Until then the old checkpoint and queues stay visible and the page stays closed. A replay that
finishes without another loss leaves nothing to report.

A replay that does not finish (a five-minute timeout, an interruption or a failed commit) is not
repeated: the next start goes on from the current position. A loss during a replay, however long
it runs, or within an hour after one ended, is accepted in place, without another restart: the
saved position moves to the current one, so a later start does not read the same loss again. In
both cases the queue, the stored versions and the unread events stay, and event IDs continue.

The folder then publishes one event, `История изменений папки неполна`, with the period whose
changes may be missing: from the last moment the record was known to be complete to the moment
recording went on. The start comes from system-wide event IDs, not from callback times, because a
recorder that fell behind handles old changes late. A folder that has not recorded since the update
to this version does not know the start, and the event says so.
Every interest in the folder reads the event as is: `Paths:` and Jev do not filter it. A folder
publishes at most one such event an hour, except when its `root` changes: an event still waiting
then goes out at once. The checkpoint marks a loss as unreported in the transaction that records it
and clears the mark in the transaction that queues the event, so a loss waits until an event
carries its period. Losses not yet reported share one period, and it only grows. After the clock is
set back the start of the period is unknown, and its end, which is also the time of the event, is
no earlier than the latest time the folder has recorded.

Check `watch.py status` under `files.folders[]`. A folder waiting for its replay is `waiting` with
its `reason`. `historyGap` holds the latest period as `from` and `to` in Unix time; `from` is null
when unknown. A changed root or journal, wrapped IDs and an invalid position still stop the folder:
it is `stopped` with a specific `reason`. The collector reports `upstream` while the recorder is
unavailable. Even an empty replay can finish, and macOS can coalesce changes.
[FSEvents history is advisory](https://developer.apple.com/library/archive/documentation/Darwin/Conceptual/FSEvents_ProgGuide/UsingtheFSEventsFramework/UsingtheFSEventsFramework.html).
The recorder never scans the folder to fill a gap. Check the affected files against independent,
authorized records before deciding how to handle one.
