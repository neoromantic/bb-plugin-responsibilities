# Responsibilities

Find the BB threads that need your attention, including subthreads. Responsibilities marks failures, questions and unread results, and filters the sidebar so you can work through them. It also adds **New child thread** and optional highlighting for threads you list as managers.

When **Nodes** is on, **«Узлы»** opens on **«Нужен ты»**. Review one question, decision or result at a time, across threads. Nodes also keeps a tree of responsibilities and values as Markdown notes, each node with its own BB thread, and lets agent threads subscribe to signals from sources and watched folders. Nodes is optional and off by default.

![Responsibilities in BB with synthetic example threads](assets/responsibilities.png)

_Synthetic example data in BB 0.47.1 with Responsibilities and an optional manager configured. The working spinner is BB’s own._

## Install

Requires BB 0.50.1 / SDK 0.6.157 or later with its standard sidebar. The plugin uses experimental BB APIs and internal sidebar attributes; a future BB update or a replacement sidebar may affect it.

Nodes also needs, on the machine that runs the BB server: [Bun](https://bun.sh) and git; Python 3.9 or later for the signals collector; macOS with the Xcode Command Line Tools (`clang`) for Files. The plugin finds them through your login shell's `PATH` and shows what is missing under **Status** in its settings.

Open BB’s **Community Plugins → Responsibilities → Install**, or run `bb plugin install responsibilities`.

For the published 0.17.5 release:

```sh
bb plugin install git:https://github.com/neoromantic/bb-plugin-responsibilities.git@v0.17.5 --yes
```

For a tracking source, use `bb plugin update responsibilities --yes`. On BB versions that support `--range`, use `bb plugin update responsibilities --range 0.17.5 --yes` to pin a version on a semver source and keep your settings. Save your settings before changing sources. Removing a plugin resets its settings.

To disable or uninstall, use `bb plugin disable responsibilities` or `bb plugin remove responsibilities`.

The plugin's stable ID is `responsibilities`. No external account or service is needed.

Updates preserve your Nodes, collector, Files, Recent, theme and managers settings, hidden-from-Recent marks and seen records. If you already use Nodes, the new queue is its starting screen. Model processing is a separate opt-in.

Existing users: [migration reference](https://github.com/neoromantic/bb-plugin-subthread-columns/blob/main/MIGRATION.md).

## Try it

1. Choose **Filter threads → Needs you** in the sidebar footer. Open marked threads to read results or answer questions; their parents stay visible so you keep the context. Choose **All** to restore the full list.
2. Open a thread’s actions and choose **New child thread** to start a related task under it. Check the composer’s permission mode before sending: it starts with **Full Access** and keeps any choice you make.

## Marks

On the right of each thread row:

- a red ✕ — the thread failed;
- an amber ? — it waits for your answer or approval;
- a dot — it holds a result you have not seen yet, alone or in the corner of BB's own glyph.

A collapsed parent shows the failure and the dot of its hidden descendants. It also shows counts of descendants **↻ working**, **? waiting for your answer or approval**, and **× failed**, including failed queued messages. Zero counts stay hidden. Counts cover every nested descendant, even when its row is not mounted, and exclude the parent and internal hidden threads. Each thread counts once: waiting takes precedence over failure, then working. Live background jobs keep an otherwise idle thread working. Hover a count for its label; counts fade when the row actions appear.

Marks follow the thread data, not the rows on screen: a thread keeps its mark while its row is scrolled out of view, and a collapsed section shows the mark of a failed or unread thread inside it.

BB itself marks only top-level threads unread. The plugin also tracks subthreads. A result is the last non-empty assistant message of a finished run. It counts as seen once the thread is open in a visible, focused window. BB's own read state is not changed.

## Filter

The filter button in the sidebar footer narrows the whole list to one kind of thread:

- **All** — no filter;
- **Recent** — threads active in the last 48 hours, topped up to at least 14 with the most recently active older ones, or every thread if there are fewer. Activity is the time BB's list sorts by when ordered by update, or the thread's latest result if newer, so subthreads count too. A running thread counts as active now. Set both numbers with **Recent window (hours)** and **Recent minimum threads** in the plugin settings; the menu shows the current window;
- **Working** — a turn is running, or a workflow, background agent or background command it started is still alive. A thread waiting for you is not working;
- **Needs you** — the threads with a mark: failed, waiting for your answer, a failed queued message, or an unread result;
- **Quiet** — neither working nor needing you;
- **Managers** — the threads listed in the managers file.

![The filter menu with Recent and its 48-hour window](assets/filter-menu.png)

While the Recent filter is on, **Hide from Recent** removes the selected thread and its existing descendants from Recent, leaving pinned branches visible. Each thread returns on its next run, together with the ancestors needed to show it in the tree. Other hidden threads stay hidden, and new children can appear. Recent fills the freed slots with the next most recent threads. If **Archive** is among a row's quick actions, choosing Recent puts Hide from Recent in its place, and leaving Recent puts Archive back. Quick actions are shared by your devices, while the filter is chosen per device.

![Hide from Recent in a thread's actions](assets/hide-from-recent.png)

Pinned threads and everything under them ignore filters: they stay in BB's Pinned section and never take a place in Recent. A match keeps its parents, so it stays in its place in the tree; the list keeps its own order and grouping. The open thread always stays visible. Your sections and projects without a match hide while the filter is on, collapsed or not. BB's own Pinned and Threads headers stay, and so does a collapsed environment group with the list item around it: BB neither mounts its rows nor names them on screen, so expand it to filter inside. The filter changes no saved order, section or collapse state, and the button turns the accent color while a filter is on. The choice is kept per device. If the button is in **More footer actions**, use **Customize footer** to move it into view.

## Compact warm theme

Turn on **Compact warm theme** in the Responsibilities plugin settings. It is off by default and applies immediately. Turn it off to restore your selected BB theme; filters, attention marks and collapsed counts keep working.

The optional theme adds warm light and dark palettes, 26 px rows with a mouse, and tighter nesting: 10 px per level, then 8 px deeper in the tree. Touch screens keep BB's larger row targets. The selected path gets a subtle background and branch guides; hovering a row also reveals its path. Titles use the available width, with row actions overlaying and fading the text on hover. Manager titles stay semibold with a softer color.

![Compact warm theme in dark mode, with a nested thread selected](assets/compact-theme-dark.png)

![The same compact tree in light mode](assets/compact-theme-light.png)

_Synthetic example threads in BB 0.47.1 with Responsibilities 0.2.0. The selected path connects Release planning → Review the navigation → Check keyboard focus. Provider icons are BB's own; Model & Effort Badges is disabled._

The CSS ships with the plugin, so no BB installation files or separate user stylesheet need editing. It overrides the selected theme while enabled. Model and effort badges remain the responsibility of the separate [Model & Effort Badges](https://github.com/neoromantic/bb-plugin-model-effort-badges) plugin.

## Managers

Set **Managers file** in the plugin settings to an absolute path of a JSON file:

```json
{ "managers": [{ "threadId": "thr_demo_lead" }] }
```

Replace the example ID with your own thread ID. This file is optional; leave the setting empty to turn manager highlighting off. No management service or registry is required. Other fields are ignored. Listed threads get a bold, brighter title and appear under the Managers filter. Their other descendants get a slightly dimmer title. If such a title starts with `○ `, the row hides that marker; the stored title, tooltip and accessible name keep it. The plugin reloads the list when the file changes.

## New child thread

The thread actions get **New child thread**. It opens BB's own composer and files the new thread under the row's thread, in the same environment, section and pin state. The composer starts with Full Access; pick another permission mode before sending if you want one. This is an initial composer value: the selected mode is passed through when you send, without changing existing threads or project defaults.

![New child thread composer with Full Access initially selected](assets/new-child.png)

_Synthetic example in BB 0.47.1: the composer opened by **New child thread**, before sending. Check the permission mode before submitting._

## Nodes

Nodes is a tree of responsibilities and values kept as Markdown notes in a folder you choose. Each node can have its own BB thread that looks after it; the screen **«Узлы»** in BB's navigation shows the tree, a journal of what was decided without you, and what needs you now. The screen is in Russian.

![The «Узлы» screen with synthetic values and the influences between them](assets/nodes-values.png)

To start:

1. In the plugin settings, set **Nodes data folder** (state, the journal and your own rule overrides; created if missing) and **Nodes notes folder** (an existing folder of Markdown notes, outside the data folder), then turn on **Nodes («Узлы»)**.
2. Open **«Узлы»** and name your first responsibility. If a card is already open, tap the queue counter to find the setup form. The plugin creates it and the root of values in the notes folder, filed under BB's personal project.
3. Grow the tree from the screen or from an agent thread with the `mgr` command.

### Needs you

**«Узлы» → Нужен ты** shows one card. The **Needs you** sidebar filter still filters the thread list independently. Open the counter to jump to another item, return to a snoozed one or check **Разобрано**. The badge counts items waiting on you and the open daily review. Other cards have a separate muted count.

Use **Поиск** in the header, even when the queue is empty. Type the start of a name, handle or title, or paste a source link. Search uses card titles and facts, thread titles, link captions and URLs already on your device across **Очередь**, **Отложено** and **Разобрано**. Links to an X post match by post ID, including Twitter links. Other URLs keep their query and fragment. One match opens directly. For several, choose a source. Open **Подробности** for the current report, files and other links. Search does not send the query anywhere, open the source, mark a card read or change an unsent choice or instruction.

On a question, tap a reply to select it. Tap another to change it, or tap the same one to clear it. Nothing starts selected. For example, **Открыть вечернюю смену?** may come with the condition **Только если найдётся второй оператор**. Tap **Да**, then **Отправить «Да»** to answer without typing. The original thread gets the question, the selected answer and its conditions together. To send your own wording instead, choose **Свой ответ…**. For an open question, use **Написать ответ**.

![Monday selected for question 2, with the review condition visible before sending](assets/needs-you-choices.png)

On a question with supporting reports, tap a source below an option to read the exact quotes in a separate sheet. Opening it leaves your choice alone. Select an option to see its effect before sending. For example, a release today may require someone on call. Selecting today does not assign that person. After sending, the card shows whether the answer is queued or delivered. Choose **Дальше** to continue. A separate result from the author can confirm execution and show its evidence.

![The release team received a separate instruction. The conditional choice is still unsent.](assets/needs-you.png)

Use **Напиши поручение…** to send your own message without making a choice. For example, ask the editor to check a time zone while the date and delivery channel stay undecided. Check **Кому** and press **Отправить** or ⌘/Ctrl+Enter. The receipt shows whether BB delivered the message or queued it. The card keeps its read state, any snooze and any open form. A receipt says nothing about whether the work is complete.

This also works on bookmarks, results without buttons, notices and cards in **Отложено** or **Разобрано**. A review goes to the root of values. If the original thread is unavailable, choose a live node owner. Only your instruction goes to that owner. With no available recipient you can still edit or copy the text. Drafts stay in memory while you move between cards. Copy anything you want to keep before reloading BB. If the version or recipient changes, check the new card and recipient before sending. Check the thread first if delivery is uncertain.

- Pending BB forms, decisions and stalled work come first. A failed turn, failed queued message or disconnected host appears after 30 minutes and drops out after a week. Scheduled reviews follow, then optional proposals, results and bookmarks. Older batches come last.
- Within a group, equal scores put available choices first, followed by applied changes, other results and notices. Personal bookmarks come last in their group. More recent cards break remaining ties. This order also works locally for private cards. An unfinished check alone never counts as a request for input.
- On an ordinary BB question, choose an option, several when allowed or write your own. The send button submits the whole form together. Approvals, secrets and unsupported prompts stay in their original BB forms. There is no automatic answer or retry.
- On a thread's proposal, accept compatible steps, decline or send a correction. The owner gets a BB message with the decision. A request to undo an applied change requires confirmation, including its safety condition. The owner must verify the condition, perform the change and report back. Delivery alone never confirms an undo.
- **Прочитано** sends nothing. **Пропустить** leaves the card open. **Отложить** sets a return time without extending a deadline. These controls leave the thread's read state alone. A new version replaces the old choices and requires a fresh decision.
- A submitted answer is stored against its card and version. If delivery is uncertain, check the original thread before acting. The plugin keeps the receipt and will not resend the same decision. A correction is a new message.

#### Optional Russian voice mode

On the Mac running BB, make `whisper-cli` available on the host path, enable the Russian **Milena** voice for `say` and set **Needs you · Local voice** to the absolute path of a multilingual whisper.cpp GGML model. The plugin downloads nothing. The field is empty by default. The client needs microphone access and Web Audio with AudioWorklet. Use HTTPS for remote BB.

1. Open a card, tap the microphone, choose **Включить** and grant microphone access. BB reads cards aloud, including private notes. Use headphones or a private space. Keep the page visible.
2. When **Прочитано** is available, say **прочитано** on its own after the tone. BB moves just this card to **Разобрано**, reads the next one and listens again. The author gets no message and the thread's read state stays the same. To undo, stop voice mode, open the card in **Разобрано** and tap **Вернуть в очередь**. The command is inactive while you edit or confirm a draft.
3. To give an instruction, dictate it after the tone. BB reads the recipient, draft and a number. Say **исправить** to replace the text, **добавить** to continue or **отмена** to discard it. Each new readback has a fresh number.
4. Say **отправить** and the current number together. BB announces the receipt and moves to the next card in the section. **Пропустить** skips a card, **назад** goes back, **повтори** repeats and **отложить** snoozes an open item for an hour if its deadline allows it. Say **стоп** when listening or tap **Стоп** at any time.

[See two cards marked read by voice](assets/needs-you-read.png).

![A second instruction on a read result and a voice draft before correction, after correction and after delivery](assets/needs-you-phone.png)

Each session starts with the microphone off. Capture pauses during playback and recognition and stops when you leave the page or go silent. Short speech clips travel over BB’s connection to the Mac for transcription. The plugin pipes input to whisper.cpp in memory and removes temporary speech playback files. It uses no external speech service. A sent instruction is a normal BB message to the selected thread and its configured provider. The plugin saves the instruction and receipt locally. Keep secrets in BB’s protected forms. Selecting another owner, answering forms, approving actions, declining and undoing still require the screen.

#### Post from a thread

With Nodes enabled, run these commands in the thread that owns the result. The signals collector may be off.

```sh
bb signals card help
bb signals card put cover 1 '{"kind":"result","title":"Cover on a phone","summary":"The new headline fits on two lines.","tried":"Checked narrow and wide screens.","choices":{"mode":"many","options":[{"id":"print","label":"Prepare a print version"},{"id":"tablet","label":"Check a tablet"}]}}'
bb signals card show cover
bb signals card put cover 2 '{"kind":"result","title":"Cover on a phone","summary":"The headline fits on a phone and a tablet.","changed":"Added tablet verification."}'
bb signals card list
bb signals card withdraw cover 2
```

Keep the same lowercase key within a thread. Repeating a version with the same fields returns the existing state. To update, send the full card at the next version with `changed`. Withdraw a resolved request or set `expiresAt` in epoch milliseconds. Use `backlog: true` for historical work.

A card requires `kind` (question, initiative, result, notice or bookmark), `title` and `summary`. Add concise facts in `context`, `tried`, `applied` and `remaining`. Use `details` for a longer account. Include up to five `links` with a label and HTTP(S) or Telegram message URL, and up to three `files` with a label and relative path in the owner's BB thread storage. Text, PNG, JPEG or WebP files up to 1 MiB each are copied into the card. A personal bookmark has a title, summary and links, with no suggested actions.

Use `choices.mode` of `one` for alternatives or `many` for compatible steps only, with up to six options. Offer `undo` only for a verified reversible result with `applied`. Include its `action`, `condition` and `proof`. Keep credentials, system confirmations and raw logs out of cards. The [submission schema](needs.ts) lists field limits.

Include the source author's known name and handle in the link label. A search can find them even when the card title omits the author. Missing names are never inferred.

For a single-choice question with existing reports, start with the `decision` example in `bb signals card help`.

- Give each option an `effect`. Put shared facts in the summary, a common requirement in `choices.condition` and an option-specific requirement in that option's `condition`. Give a reason for a split in `choices.split` only when sources actually disagree.
- Attach a `basis` entry to the supported option. Supply the role in `by`, a brief `reason` and the exact `quote`. Include the line `by: quote` in this version’s `details`. The plugin checks the attribution against that report. The author is responsible for the accuracy of the report. Omit unsupported positions. Simple questions need none of these fields.
- Check `bb signals card show KEY` for `lastAnswer`. Verify the conditions before acting. After checking execution, use the `followUp` example to post a result on the same key. Its `outcome` must name the previous version, the delivered option ID and a unique file or link label in `proof`. A queued answer or correction cannot serve as a delivered selection.

#### Optional model processing

Leave **Needs you · Gemini Decision 1** blank for local operation. To enable it, set the field to `env` for the BB server’s `GEMINI_API_KEY` or the absolute path of a dotenv file containing it. Never paste a key in plugin settings. The plugin calls the [Google Decisions API](https://aistudio.google.com/docs/decisions-api) directly. Your provider’s [rates](https://aistudio.google.com/docs/pricing) and data terms apply.

The model ranks cards within their group, chooses a lead from the author's facts and checks whether a recent reply really asks for your input. It receives a title and short facts, or a possible request and adjacent sentences from an idle thread's latest reply. A numbered question with an explicit default stays together with its recommendation even if the model is unsure.

The plugin finds replies locally in the exact passage that supplied the question. An explicit list such as **А / Б** or **сегодня / в понедельник** gives you those answers. A yes-or-no question with **Предлагаю да** or **Предлагаю нет** offers both **Да** and **Нет**. The recommendation, reasons and conditions stay visible. Ambiguous wording leaves a text reply. This needs no extra model call. Reading a saved card checks the original question and version without rescoring it, resetting read state or reviving a dismissed question.

On startup the plugin checks unread results from the last 72 hours. Inferred questions expire after 72 hours or when work resumes. **Уже решено** dismisses one without replying. After delivery, you can find the receipt in **Разобрано** once the thread is idle. The receipt is read-only after work resumes and remains until the card expires or a new question replaces it.

Use `private: true` to exclude a submitted card from model processing. Bookmarks, form contents, actions, details, links and attachments are excluded. Text is filtered for credentials, URLs and paths before transmission. This cannot guarantee that a passage contains no personal information. Keep the setting empty if replies must stay local. The model cannot create an action, grant permissions or send a message. When a model error is shown, forms and posted cards remain available.

### Responsibilities

**«Узлы» → Ответственности** lists the responsibilities in one of three orders:

- **Дерево** — the tree with branch guides. The chevron after a title opens and closes its branch.
- **Активность** — every node once, the most recently active thread first.
- **Изменения** — every node once, the most recently changed card first.

![The tree of responsibilities with the moment of each thread's last activity](assets/nodes-duties.png)

Every row ends with a moment: the time for today, then `вчера 21:15`, `3 дек 16:20`, and `19.12.25 17:45` for another year. When a title needs the room, the time of day gives way and the date stays. The node's card shows both moments in full under **Активность**.

**Активность** and **Изменения** group the nodes by your local calendar: **Сегодня**, **Вчера**, **На этой неделе** (from Monday), **Раньше** and **Без даты**. Each row names its branch from the nearest parent up. Open a node there and switch back to **Дерево**: the tree opens the branch of that node and keeps every other branch and its scroll position as you left them. Search works in all three orders. In a sidebar narrower than about 290 px the three orders become one menu that names the chosen order, the indent tightens, the branch moves to a second line and an earlier day shows its date only.

![Every responsibility once, grouped by the day of its thread's last activity](assets/nodes-duties-activity.png)

What the moments mean:

- **A thread's activity** is the newer of two records. The plugin keeps the time of the last answer of a finished turn for every thread. BB keeps its own mark, which it sets when a top-level thread finishes a turn, when any thread fails and when the thread is created. A thread that was only created says so on the card. BB does not mark a subthread's turn that ends without an answer, so when a subthread's mark is newer than its last answer the card calls it **последняя активность**: it is the moment of an earlier failure, and what the thread did after it is not recorded. Opening or reading a thread, the collector's ticks and refreshing the screen do not move it.
- **A card's change** is when the node's note file was last written on the BB server's machine, by you, by an agent or by `mgr`. A change that arrives through file sync or Git counts when it lands there. Rewriting the index of nodes does not touch the notes.

Before the moment a row carries the marks of the thread list: an amber `?` for a thread that waits for your answer, a red `✕` for a failure, a dot for an unread result and `↻` for a running turn. The `✕` stays when the last turn failed and background work it started is still alive; an idle thread with live background work shows `↻`. A waiting or running thread reads **сейчас** and leads **Сегодня**. A node without a thread reads **нет треда**, and a node whose thread BB's list does not carry (hidden, archived or deleted) reads **нет данных**; both go to **Без даты** in **Активность**. A sleeping node is dimmed and carries a moon; a sprout is green.

**Nodes owner name** is how agents address you; **Nodes owner ID** is recorded as the author of your own assessments. Keep the ID once you have data.

While Nodes is on, the plugin writes two launchers into the data folder, `bin/mgr` and `bin/vault-note`, and tells every agent thread where `mgr` is and how to start and close the child threads it owns. A responsibility's thread is also told that it manages and executors do its work: it states the task, gives it to an executor in its own child thread, ends its turn and accepts the result when BB wakes it. `mgr help` lists the commands; [mgr/README.md](mgr/README.md) documents the data folder, the notes format and the export the screen reads. A file in the data folder overrides a bundled rule of the same name: `MANAGERS.md` for node threads and `roles/<role>.md` for roles.

`mgr close THREAD --dry-run` checks whether a child can be archived and leaves it open. If the checks pass, it prints the exact command to run after accepting all the work. That command checks again before archiving.

A report can mention a title such as **«Где маяк?»** or include a question mark in a link caption or URL. A question from the child still keeps the thread open, even if an explanation follows it. See the [child thread checks](mgr/README.md#child-threads).

A role file in the data folder overrides or adds to a bundled role: see [mgr/README.md](mgr/README.md) for frontmatter flags and `mgr dispatch` options.

### Roles

**«Узлы» → Роли** manages the executor roles that managers and other threads pass to `mgr dispatch --as ROLE` (as well as internal system roles). It has three tabs:

![The «Роли» screen with synthetic roles, usage counts and pending evolution review](assets/nodes-roles.png)

- **Каталог** — groups roles into **Исполнители**, **Системные** and **Отключённые**, marks whether each role is **Стартовая**, **Изменена**, **Своя** or **Отключена**, displays its model (`provider/model[/effort]`), fallback/verifier models, capability flags (`worktree`, `readonly`, `can_delegate`) and 30-day dispatch/override counts alongside unrouted **Без роли** launches. From here you can create roles, edit models/flags/instructions, disable or re-enable a role, compare a modified starter role against its bundled baseline, or reset or delete it.
- **Пересмотр** — runs controlled role evolution on a chosen cadence (**Выкл**, **Раз в день**, **Раз в неделю**) or manually via **Пересмотреть сейчас** (with an optional focus note). Reviews inspect recent `dispatch-log.jsonl` telemetry and role definitions in an isolated BB thread and produce concrete proposals to review and apply or reject (or apply with one-click version-checked rollback under **Применять с откатом**).
- **История** — paginated audit log of manual and evolution changes across roles, with expandable diffs and optimistic concurrency protection (`base` revision check) before rolling back or restoring an older snapshot.

When the managers file is empty and Nodes is on, the node threads are your managers.

Turning Nodes off stops the board, the collector, looks and Files, and withdraws the agent rules. The launchers and all data stay.

## Rhythm and looks

Each responsibility can have a rhythm on its card: **события** (only events and you wake it), **день**, **неделя**, **месяц** or a number of days from 1 to 90. Choose it with the buttons in the card's «Ритм» section or with `mgr card set KEY rhythm неделя`. A rhythm chosen there is yours. `mgr rhythm apply FILE` imports decisions made elsewhere, including ones made on your behalf, which the screen marks «по поручению», and can name the BB automation that already carries a node's rhythm: the plugin does not wake such a node.

Turn on **Looks** to let the plugin wake each responsibility by its rhythm. It needs Nodes and works with the collector off. Once a minute the existing timer picks the oldest due with a free thread. The hidden «Сигналы» thread sends a planned look.

The manager uses «По ритму» and «Сейчас» to choose one useful step toward «Зачем». With «советуется» it prepares the step and asks one question in its own thread if it needs your decision. With «сам» it can start reversible work within «Можно без вопроса». It gives substantive work, including any research needed to choose a step, to its own child thread. It ends its turn and reviews the result when BB delivers it. If nothing needs doing, it can finish quietly.

- Looks start at least a minute apart. An open turn holds the next look for up to 30 minutes.
- A free thread is idle with an empty queue, no pending question or approval and no output in the last 30 minutes. A thread left in `error` can take a due look after 30 quiet minutes. A busy node keeps its place.
- A node that is asleep, an unkept sprout, without a thread, without a rhythm or with «события» gets no looks. A node waiting for your answer gets none until you answer.
- Each node has its own dues, one period apart, at an offset its key gives, so nodes with the same rhythm do not come due together. A node's first look comes at its next due. However many dues were missed, one look answers them, and a due less than half a period after a late look is skipped.
- When the collector sends a signal to a thread whose look is due and no other look is running, the look goes first in the same message, so the thread starts one turn for both.
- A look is sent only by cards read at that moment: a node put to sleep a second ago gets none, and when the cards cannot be read nothing is sent.
- The plugin records each due before sending. It allows one more attempt after 30 minutes if sending failed before reaching BB or BB rejected a timed-out `thread/resume` before accepting input and no later request followed. An uncertain delivery or accepted turn is never resent by the plugin.
- The journal reports what happened during the manager's turn. A change to «Сейчас» after a child reports back belongs to a later turn. A BB retry can correct an unfinished result only when BB links it to the original request.

The page **«Ритмы»** shows the whole tree: each rhythm, the looks and other turns of the last six weeks, the dues behind and ahead, the next due or the one reason there is none, and the time the plugin was not running. `mgr looks due` prints the same choice the plugin makes: who gets the next look and what keeps the others. It sends nothing.

![The «Ритмы» page of an isolated BB with two synthetic responsibilities](assets/nodes-rhythms.png)

## Signals

With Nodes on, an agent thread can subscribe to new items from sources:

```sh
bb signals add invoices --scope "Invoices from our suppliers" --source files:reports --tier pull
bb signals read
bb signals ack 12
```

The subscriber is always the thread that runs the command. **Immediate** wakes the thread with the matches. **Digest** waits 30 minutes. Both include the quotes, sources, times, references, interests and IDs in one message. Use `bb signals ack ID…` for handled items or `bb signals noise ID…` for irrelevant ones. **Pull** never wakes the thread. Use `bb signals read` when resuming the task. `bb signals list`, `update`, `history` and `remove` act on the calling thread's interests. `bb signals sources` lists the sources. See [signals/README.md](signals/README.md).

Your sent messages normally provide context for judging replies. For one private Telegram chat, a thread can [opt in to outgoing messages](signals/README.md#outgoing-telegram-messages) with `--include-outgoing`. A new message you send can then match the same interest before anyone replies. The usual threshold and delivery schedule apply.

`bb signals report` shows the last seven days of activity for this thread. `waiting` counts all unread matches now, including older ones. `expired` counts matches the collector closed unread in those seven days. For example, an eight-day-old pull match still appears in `waiting` without adding a match to this week.

A source is a command that `mgr watch source` registers, such as `mgr watch source --interval 600 news web.py https://example.org/news`. The built-in adapters for Telegram, WhatsApp, Gmail, a web page, GitHub and Linear are named by file and keep their sources across plugin updates; your own adapter is an absolute path. Sources are described in [signals/README.md](signals/README.md#sources).

Turn on **Signals collector** to check the subscribed sources once a minute. One run happens at a time; turning the collector off lets a run in progress finish and starts no new one. **Signals Jev CLI** is the absolute path of a command that matches new items to interests; its input and output are described in [signals/README.md](signals/README.md#jev-command). Without it only items of sources an interest names with `--exact` match; file changes and all other items wait. Matches reach a thread as one message from a hidden «Сигналы» thread that the plugin creates on the first delivery, in **Signals sender project** or your personal project.

## Files

Files watches folders you choose, with their subfolders, on macOS. The notes folder is the built-in folder **Notes** (`vault`); add others under **Files** in the plugin settings. Each folder has its own switch, file types, kinds of change (created, modified, deleted, moved) and what may be sent to Jev: only the folder and kinds of change, file paths, or paths with the changed text of Markdown files.

![Plugin settings with the Status section and three watched folders](assets/nodes-settings.png)

A folder reaches only the interests that name it, `--source files:NAME` (or `--source vault` for Notes), or every added folder with `--source files:*`; Notes is never included in `files:*`. File changes are always pull: they never wake a thread. A folder's changes are published after 90 quiet seconds. Copying, moving or deleting a folder tree is one event for the whole operation, and each interest reads the paths that match its own words. Turning a folder off pauses it; turning it on resumes from where it stopped. A removed folder's name cannot be used again.

To watch specific files, put `Paths: [[folder/file.md]]` on a separate line in `--scope`. The `--object` filter applies only to non-file sources. When switching to files only, [clear saved object filters with `--all-objects`](signals/README.md#interests) in the same update.

If macOS reports incomplete change history, Files [rereads it from its saved position](signals/files/README.md#incomplete-history). If that does not work, the folder goes on from the current position, and every interest in it gets one event with the period whose changes may be missing. The status shows the same period.

## Use with Subthread Columns

Install [Subthread Columns](https://github.com/neoromantic/bb-plugin-subthread-columns) to answer waiting subthreads or inspect failed descendants in one page. Responsibilities also supplies its unread-result columns and shared seen records. Either plugin can be used on its own.

## For other plugins

Other plugins can read the same records through BB's cross-plugin RPC with `pluginId: "responsibilities"`:

- `list({})` returns `[{ threadId, resultAt, quietAttentionAt, seenAt }]`, with epoch milliseconds or null. The read is tagged `attention` and refreshes after every write;
- `seen({ threadId, resultAt })` records that a result was seen. The value only ever grows.

## Data and access

This is a full-trust BB plugin. It reads thread metadata and thread events. It stores result and seen timestamps, hidden-from-Recent marks, the layout of the values scheme, the sender thread the Files folders, posted cards, attachment snapshots, review state and delivery receipts in its own local SQLite database. It reads the managers file you configure. If an older attention database exists, it imports records from a temporary copy and scans thread history for missed completed results; see the migration reference above. It adds no telemetry.

With Nodes on, the plugin runs the bundled `mgr` (Bun) and the signals runtime (Python) on the BB server's machine. They read and write only the data folder and the notes folder you set, and talk to BB through the `bb` CLI. If the notes folder is a Git repository, `vault-note commit`, which node threads run after editing a note and `mgr sprout rm` runs for the note of the sprout it removes, commits that note and, when the repository has an `origin` remote, pushes that one commit there merged with origin's copy of the current branch (`--no-push` keeps the commit local, and no later run pushes it). It merges outside the notes folder and changes no file in it, so a file sync can carry the same folder; a commit that origin does not take is taken back, the note stays changed for the next try, and what you had staged stays staged. If the local branch cannot be moved back either, the commit stays there, the error names its SHA and no later run pushes it. While the branch holds a commit that was never pushed, made by hand or with `--no-push`, origin gets a copy of each new commit and the local branch stays apart from origin; from the second such run a warning names that commit, its subject, author and time, and counts the commits origin lacks. Whether such a commit is pushed is for whoever made it to decide: `vault-note commit --help` shows how to push that one commit merged with origin outside the folder, without `git pull` or a plain `git push` there. Once origin has it, the next commit joins the branch with origin again. `mgr sprout rm` finishes the removal on this machine even without a network; when origin does not take the note's commit, it shows the error and the command that pushes the removal later. Where no file sync carries the folder and Git alone brings the files, run `git pull` yourself to receive what others pushed; where a file sync carries it, do not, because `git pull` rewrites the files under the sync. The collector runs the source adapters you register, which reach their services with your local credentials, and the Jev command you set, which receives the items' text and, for folders, the folder, kinds of change and what each folder allows to send (paths, or paths with excerpts), up to 1,800 characters per question. If enabled, [model processing](#optional-model-processing) sends short excerpts to Google. Threads that `mgr` starts for nodes, the guide and executors use BB's **Full Access** permission mode, so their provider can run commands and edit files without asking. Delivering signals sends messages in BB from the hidden «Сигналы» thread, and starting a node's thread runs its provider like any BB thread. BB and your configured providers have their own data handling and telemetry settings. It uses BB’s SDK and SQLite driver plus Zod; React and the composer come from BB. Sending a child thread uses the provider and account you select in BB, with that provider’s normal access requirements and costs.

## Develop

Use Bun 1.5, Node 24 for the `bb` CLI, and Python 3.11 or later for the signals tests (the runtime itself runs on 3.9). The lockfile pins BB 0.50.1, SDK 0.6.157 and the build tools. BB must be available for `bb plugin build`; `bun run build` uses the pinned local CLI.

```sh
bun install --frozen-lockfile
bun run check
bun test
bun run test:e2e
bun run build
```

`bun test` covers the plugin and `mgr`; `bun run test:e2e` runs the signals runtime's `unittest` suites, including real FSEvents recordings on macOS.

`bun run check` runs the format check (`bun fmt`), the linter (`bun lint` with the [landmines](https://github.com/interfere-inc/landmines) rules), the type checks of the plugin and `mgr`, and [Knip](https://knip.dev) for unused files and dependencies. `bun fmt` formats the repo. The lint settings are in `bunfig.toml`: the block between the `devkit:lint` marks is the shared [devkit](https://github.com/neoromantic/devkit) config, so don't edit it here; this repo's exceptions go in `[[lint.overrides]]` below it. CI runs the same check, build and tests on every pull request. See [AGENTS.md](AGENTS.md) for project notes and the release steps, and [CONTRIBUTING.md](CONTRIBUTING.md) for pull requests.

Build output is generated in `dist/`; the npm allowlist includes runtime sources, the bundled `mgr/` and `signals/` runtimes and prebuilt bundles, without source maps. A Git install ships the whole repository tree. The same build on a clean frozen-lock install must produce identical bundle bytes.

See [demo provenance](assets/README.md). MIT licensed; see THIRD_PARTY_NOTICES for Zod attribution.

### Optional Coherence review

[PostHog Coherence](https://github.com/PostHog/coherence) spots new copies of lists and rules across files. For example, two views can list the same thread states but disagree on which state wins when a failed thread still has background work. Use the reported locations to compare the decisions for the same input.

On macOS (Apple silicon) or Linux with Node 24 and `jq`, opt in once per clone from the root of a trusted checkout. The main checkout and all its linked worktrees share the pinned CLI, even after you remove the worktree used for setup. A separate clone needs its own installation.

```sh
common=$(git rev-parse --path-format=absolute --git-common-dir) &&
  tool="$common/coherence/1.18.0" &&
  mkdir -p "$common/coherence" &&
  mkdir "$tool" &&
  cp tools/coherence/package.json tools/coherence/bun.lock "$tool/" &&
  bun install --cwd "$tool" --frozen-lockfile --omit=optional --ignore-scripts
```

After committing and before pushing, run the review from the root of the worktree you are reviewing. Replace `origin/main` with the target branch if needed.

```sh
set -o pipefail
base=$(git merge-base origin/main HEAD) &&
  bun run --cwd tools/coherence review "$base" | jq -e '.base.born'
```

The review compares committed snapshots. It skips staged and unstaged edits. A successful `[]` means no new matches. An unavailable CLI fails without installing anything. To replay two changes to the same view, run these commands with the repository history available.

```sh
bun run --cwd tools/coherence review '5b3e42f^' --rev 5b3e42f | jq -e '.base.born'
bun run --cwd tools/coherence review 'dc73ee4^' --rev dc73ee4 | jq -e '.base.born'
```

The first report pairs `working, waiting, failed` in `app.tsx` and `duty-list.tsx`. The second returns `[]` because the menu change added no new matches.

The local review sets `DO_NOT_TRACK=1` to disable telemetry and `COHERENCE_NO_UPDATE_CHECK=1` to disable automatic version checks. These settings apply only to this command. Each worktree keeps its own ignored `.coherence/` cache. No hooks, CI jobs or plugin settings use it. To opt out for the whole clone, remove only the `coherence/1.18.0` directory under `git rev-parse --path-format=absolute --git-common-dir`.
