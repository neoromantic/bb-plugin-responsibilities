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
stopped. A changed `root` starts that folder from now unless it has an unresolved gap.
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

On startup the recorder can retry `FSEvents reported incomplete history` once, including a gap
saved by 0.16.3. That version did not record which flag caused the loss. The path, directory inode
and journal UUID must still match, and the saved native ID must be positive and no later than the
current ID. Neither a collector tick nor a restart grants another attempt.

The recorder saves the starting ID in `checkpoint.replay_from` before opening the stream. It commits
all replay batches together, including the last callback, only after `HistoryDone` without a new
loss. Until then the old checkpoint and queues stay visible and the page stays closed. A repeated
loss, a failed commit, an interruption or a five-minute timeout stops recovery. A changed root,
wrapped IDs, an invalid position or a different gap also keep the page closed.

Check `watch.py status` under `files.folders[]`. A replay in progress is `waiting`. A stopped folder
has a specific `reason`. The collector reports `upstream` while the recorder is unavailable.
After a successful commit the folder can be `watching` with `historyGap.verified` still false.
`historyGap.native` preserves the starting ID. Even an empty replay can finish, and macOS can
coalesce changes. [FSEvents history is advisory](https://developer.apple.com/library/archive/documentation/Darwin/Conceptual/FSEvents_ProgGuide/UsingtheFSEventsFramework/UsingtheFSEventsFramework.html).
Keep the spool and check the affected files against independent, authorized records before
deciding how to handle the gap. The recorder never scans the folder to fill it.
