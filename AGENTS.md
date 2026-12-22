# bb-plugin-responsibilities

<!-- devkit:agents v1 -->
<!-- managed by devkit v1: edit in https://github.com/neoromantic/devkit/blob/main/agents/AGENTS.shared.md -->

## Shared rules (devkit)

These rules apply to people and coding agents in every repo that uses
[devkit](https://github.com/neoromantic/devkit). Project rules follow in `## Project` below.
Where they conflict, the project section wins.

### Data

- Use only made-up data in tests, fixtures, examples, docs and screenshots. No real people, chats,
  phone numbers, tokens, session files or local paths such as home directories.
- Never commit `.env` files with values, or credentials; `.env.example` and password-manager
  reference files are fine. Tests run offline by default; live API tests are opt-in and read
  their credentials from the environment.

### Commands

Use the project section's native commands for checks, offline tests and builds:

- Bun: `bun run <script>` (`check`, or `lint` and `typecheck`; `test`, `test:e2e`, `build`).
  `bun fmt` formats; `check` fails on unformatted code and on lint errors.
- Python: the documented `uv run` / `uvx` commands, such as pytest, unittest and ruff.
- Go: the documented `go` commands from `go.mod`. Do not add Bun wrappers for Python or Go.
- Use Bun, uv or Go modules for installs. Use npm only for `npm publish` and `npm view`.

### Code

- Make the smallest change that works, then make it smaller. No drive-by refactors.
- Validate input at the boundaries (CLI arguments, HTTP, files, environment) and trust it
  inside: no fallbacks or checks for states that can't happen, no compatibility code for
  callers that don't exist. Published interfaces change only as the release procedure allows.
- No helpers or abstractions for logic with a single caller. More in the
  [code patterns standard](https://github.com/neoromantic/devkit/blob/main/docs/standards/code-patterns.md).
- Where a `package.json` has a `mirrors` script, run `bun run mirrors` after committing a
  TypeScript change: import each repeat it prints from its `source`, or keep the copy and say why
  in the pull request ([Coherence](https://github.com/neoromantic/devkit/blob/main/docs/standards/coherence.md)).

### Definition of done

- The change works end to end and the project's applicable checks and tests pass locally.
  Verify with targeted checks and builds for what changed; wait for a full CI run only when the
  task needs its result. Required checks still gate the merge.
- README, docs and affected demos change with the behaviour they describe; follow the
  [product content standard](https://github.com/neoromantic/devkit/blob/main/docs/standards/product-content.md).
- No new warnings, no commented-out code, no stray debug output.
- JS and TS follow the [lint and format standard](https://github.com/neoromantic/devkit/blob/main/docs/standards/lint-format.md):
  no prose comments (rationale goes in the PR), tests beside their code, no mocks of the code
  under test, no fixed sleeps or retries. Fix the code; exceptions go in `bunfig.toml`.
- A test names the behaviour it protects and fails on a believable bug. Strengthen the test that
  owns a contract instead of adding another; delete tests that repeat one or restate the code.
  Tests run in parallel workers, each with its own temp dir, port, database and environment
  ([testing standard](https://github.com/neoromantic/devkit/blob/main/docs/standards/testing.md)).
- A pull request's CI runs one runtime version and only the jobs its diff can affect; other
  versions and platforms run after merge, on a schedule or on request
  ([CI speed standard](https://github.com/neoromantic/devkit/blob/main/docs/standards/ci-speed.md)).

### Commits and releases

- Conventional Commits: `feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:`, `ci:`.
  A breaking change adds `!` (`feat!:`) and a `BREAKING CHANGE:` footer. In a monorepo the
  scope names the workspace (`feat(web):`). With squash merges the pull request title is the
  commit title and follows the same format.
- One logical change per commit. Never rewrite published history or force-push `main`.
- Follow the project's documented release procedure, including any owner-only steps. It defines
  versioning, tags, changelog and delivery (release, skill revision or production deployment).

### Files

- Don't add planning or progress files (`progress.md`, `docs/plans/`). Plans live in issues.
  `ROADMAP.md`, if present, is a short "Known gaps" list that links issues.
- Don't add agent hooks that rewrite tracked files.
- `AGENTS.md` is the canonical instruction file. `CLAUDE.md` contains only `@AGENTS.md`.
- Files marked "managed by devkit" (this block, `SECURITY.md`, `CONTRIBUTING.md`, the PR
  template, `.gitleaks.toml`, `.github/zizmor.yml`, `renovate.json`, `lefthook.yml`, the
  CI stub, the `devkit:lint` block in `bunfig.toml` and the usage telemetry
  clients) are synced from devkit. Change them there, not here.

<!-- /devkit:agents -->

## Project

Responsibilities is a full-trust BB plugin (stable ID `responsibilities`). It marks the threads
that need the user (failed, waiting for an answer, unread result), filters the sidebar, highlights
manager threads from a JSON file, adds **New child thread** and an optional compact warm theme.
Behind the **Nodes** setting it also ships a node runtime (`mgr/`, Bun), a signals runtime
(`signals/`, Python standard library) and the «Узлы» screen.

### Layout

- `package.json` `"bb"` declares the two entries: `server.ts` (attention and seen records in the
  plugin's SQLite database, the managers file watch, the `list`/`seen` RPC from `contract.ts`,
  the import from older attention data in `migrate.ts`) and `app.tsx` (overlays, the sidebar
  footer filter, the row-status content script, New child thread from `child.tsx`, `theme.ts`).
- Nodes in the plugin: `runtime.ts` (what runs from the settings, launchers, plugin root), `files.ts`
  (Files folders in SQLite and `files.json`), `instructions.ts` (node-thread context for agents),
  `signal-delivery.ts` (`bb signals dispatch` and the plugin's own messages through the hidden
  sender), `looks.ts` (looks by rhythm: the grid of dues, the one-a-minute pass, the receipt of
  each look and its end by BB's event log), `board.ts` (the export schema), `settings.tsx` (the
  Status and Files settings sections) and the «Узлы» screen in `board-app.tsx`, `screen.tsx`,
  `rhythms.tsx`, `values.tsx`, `monitoring.tsx`, `source-directory.tsx`, `roles.tsx`, `roles-review.tsx`, `role-diff.tsx`, `role-labels.ts`, `nodes.ts`.
  The server never imports `mgr/` or `signals/`; it runs them as processes with `MGR_HOME`,
  `VAULT_DIR`, `NODES_OWNER`, `NODES_OWNER_NAME`, `BB_CLI` and `BB_SERVER_URL`.
- `mgr/` documents its data folder, commands and export in `mgr/README.md`; `signals/` documents the
  collector, delivery and Files in `signals/README.md` and `signals/files/README.md`.
- The default Nodes view is «Нужен ты». `needs.ts` defines the card and RPC schemas,
  `need-store.ts` handles submissions and receipts, `need-forms.ts` answers supported BB questions
  and `need-model.ts` runs optional decision scoring. `need-queue.ts` orders the live view and
  matches local queries from `need-search.tsx`. The card UI lives in `need-page.tsx`,
  `need-card.tsx`, `need-controls.tsx` and `need-css.ts`.
- The migration list in `server.ts` is append-only: v0.4.0's three statements, then `layout`,
  `signal_sender`, Files folders, the four tables of looks, `looks.retry_at` and `NEED_TABLES`
  (four tables and the recipient and selected option on answers). Never change or reorder an
  applied statement.
- Tests sit beside the code as `*.test.ts`. React comes from BB at runtime, so only
  `@types/react` is listed; tests load the React that the SDK's dependencies install.
- The plugin relies on experimental BB APIs and internal sidebar attributes; check them against
  the pinned BB when it changes.

### Gemini Decision for «Нужен ты»

For recurring costly mistakes, check candidate extraction and queue rules first. Use the
[SideQuestions comparison](signals/README.md#sidequestions) to evaluate each output separately.

- `waiting` — count missed requests for input and false prompts. Preserve numbered questions with
  explicit defaults even when the score falls below the bar.
- `priority` — compare the order of cards within the same group by the harm of delaying each one.
  Preserve manual priorities and backlog placement.
- `lead` — when several facts are available, check which one adds the most useful context to the title.

Keep local mode and the [input exclusions](README.md#optional-model-processing). Check that the
thread is still eligible for an inferred question. Apply results only to the current version of an
active card. Keep answers, permissions and approvals under the user's control.

### Commands

Bun 1.5 and Node 24, as in the README. Node runs the pinned `bb` CLI.

- `bun install --frozen-lockfile`
- `bun run check`: `bun fmt --no-script --check`, `bun lint` with landmines, `tsc --noEmit`, Knip.
- `bun run test`: `bun test`, offline (plugin and `mgr`; needs Bun and git).
- `bun run test:e2e`: the signals `unittest` suites with `python3 -B`; FSEvents tests run on macOS
  only.
- `bun run build`: `bb plugin build` from the pinned `bb-app`, writes `dist/` (gitignored).
- `bun fmt`: formats the repo.

After committing changes to shared statuses, actions or other TypeScript lists or rules, run
the optional [Coherence review](README.md#optional-coherence-review) once before pushing.
Use the merge base with the target branch. For each `.base.born` match, compare how both
sites handle the same input. If the clone has no installation or the command fails, report
the review as skipped or unavailable. Only a successful `[]` means no new matches.

### Gotchas

- `esbuild`, `tailwindcss`, `@tailwindcss/node` and `@tailwindcss/oxide` are not imported, but
  `bb plugin build` uses them from `node_modules` when their versions match the ones pinned in
  `bb-app`. Otherwise it downloads its own copies and `app.css` changes. When `bb-app` moves,
  set them to the versions the build lists while downloading. Knip's `ignoreDependencies`
  names them for this reason.
- The npm `files` allowlist ships `dist/` bundles; build before `bun pm pack`.
- `@get-bb/plugin-sdk` is a runtime dependency: Git installs omit devDependencies and the server
  imports `@get-bb/plugin-sdk/process`.
- The `bb` CLI does not read `BB_SERVER_PORT`; the plugin passes `BB_SERVER_URL` from
  `bb.server.loopbackBaseUrl` to its own processes so they reach this server.

### Commits and releases

Commit subjects here are short imperative sentences, not Conventional Commits.

1. On a `release/X.Y.Z` branch, commit `Release Responsibilities X.Y.Z`: `version` in
   `package.json` and the pinned `@vX.Y.Z` install refs in `README.md` and `PLUGIN_OVERVIEW.md`.
2. Open a pull request and merge it with a merge commit once `ci` passes.
3. Maintainer only: tag the merge commit `vX.Y.Z` and publish the GitHub release
   `Responsibilities X.Y.Z` with short notes and three assets: `bb-plugin-responsibilities-X.Y.Z.tgz`
   (`bun pm pack` after a frozen-lockfile install and `bun run build`),
   `bb-plugin-responsibilities-X.Y.Z-source.bundle` (`git bundle` of the release commit) and
   `SHA256SUMS`.
