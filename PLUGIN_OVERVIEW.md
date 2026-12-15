# Responsibilities

Turn on **Nodes** and open **«Узлы»**. It starts on **«Нужен ты»**, one card at a time on a phone or desktop. A pending question comes before a daily review, a result or an older batch of work. Answer ordinary BB forms in place, open the source, choose compatible next steps, decline an idea or set it aside. Reading a result sends nothing. Permissions and secrets stay in BB’s original prompt.

Use **Поиск** to find the current result by title, author, handle or source link across the queue, snoozed cards and read results. Search stays on your device and works with an empty queue. Compare quoted reasons beside the options, see conditions and preview the effect of a choice. The receipt distinguishes a queued answer from delivery. The author can confirm execution with a separate result and evidence.

Send an instruction from any card, including a bookmark or a read result. Check the recipient before sending. The card keeps its read state and any open form. Optional Russian voice mode reads cards and drafts aloud. Where the **Прочитано** button is available, say **прочитано** to file the card and hear the next one without sending a message. To send a draft, say **отправить** and its one-time number. Voice is off by default. It needs a Mac running BB with whisper.cpp, a local multilingual model and the Milena voice. Remote clients send speech to that Mac over BB’s secure connection.

Any thread can post a result with `bb signals card` and update it under the same key. Open supporting files without leaving the card. Optional **Gemini Decision 1** can identify requests in recent unread replies, rank work and choose which fact to show first. It cannot add actions or approve them.

The sidebar’s **Filter threads → Needs you** works even with Nodes off. It narrows the thread list to failures, questions and unread results, including subthreads. Matching threads keep their parents, and the open thread and pinned threads stay visible. Choose **All** to restore the full list.

Other filters include **Recent**, **Working**, **Quiet** and **Managers**. Highlight managers from a JSON file, see counts on collapsed parents or use **New child thread** to open BB’s composer with **Full Access** selected initially. Check the permission mode before sending. The optional **Compact warm theme** makes mouse rows smaller and keeps larger touch targets.

Nodes keeps a tree of responsibilities and values as Markdown notes, with a journal, signals and optional scheduled looks. Nodes needs Bun and git. The collector needs Python 3 and Files needs the Xcode Command Line Tools on macOS.

Requires BB 0.50.1 / SDK 0.6.157 or later, the standard sidebar and full plugin trust. Experimental APIs and sidebar integration may change. Install `git:https://github.com/neoromantic/bb-plugin-responsibilities.git@v0.13.3` in BB. No external service is required. Model processing is off by default. Enabling it sends short excerpts to Google and may incur charges. The plugin adds no telemetry and keeps its own read state in local SQLite. [README](https://github.com/neoromantic/bb-plugin-responsibilities#readme) · [Migration reference](https://github.com/neoromantic/bb-plugin-subthread-columns/blob/main/MIGRATION.md).
