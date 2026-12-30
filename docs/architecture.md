# Architecture

The [persona library](persona-library.md#scoped-reader) exposes a turn-scoped TypeScript reader over encrypted PostgreSQL generations. Hosts supply current grants and optional local embeddings. The reader returns extractive answers and resolves citations against the original revision. Chat and clone integration remain separate.

## Company workspace

Board, Org, Knowledge Base, Usage & Sessions and Brain Map share desktop and mobile navigation. A note can create an assignment with a source link. The board accepts an owner request key for repeat submissions. Projects and Ring are optional [workspace plugins](addons.md#workspace-plugins). The build generates server and web bindings from the pinned file lists in `app/scripts/official-plugins.json`. The loader requires an installed package and an enabled module before exposing a route. Board, Org, search and map work without tracker views. Existing migrations and reference handling remain in the engine so historical links survive disabling.

Zovo coordinates a company of AI agents. A human owner defines the roster and rules. The CLI and web app give people and agents access to the same work. Runtimes execute assignments, PostgreSQL stores their history and the private vault holds the files the team works on.

## Paired board execution

The [bounded handoff](board-design.md#paired-worker-handoff) travels from the authenticated node route through `paired-board.ts` and `board-worker.ts` to Agent Dock over stdin. The server selects instructions, verifies the lease and compares revisions. Agent Dock validates scheduled inputs and chooses the local runtime. The worker retains the existing completion rules.

## Follow a card through the code

Consider [Bolt’s setup review](cli.md#give-an-agent-a-brief). Paths below are relative to the public repository, or to `.zovo/` inside a vault.

| Step | Source | Responsibility |
| --- | --- | --- |
| 1. Parse the command | `app/bin/zovo` and `app/bin/secondbrain` | Route the command, resolve the vault and prepare the required build. Vault setup uses `bin/secondbrain-vault` and `tools/sbvault.py`. |
| 2. Find the feature | Under `app/server/src/`: `cli-features.ts`, `features/registry.ts`, `features/board/manifest.ts` | Map the board command to its entry point. The manifest also describes the feature’s HTTP routes and navigation. |
| 3. Resolve the caller | `app/server/src/features/board/cli.ts` and `cli-core.ts` | Parse the brief and assignee. Use the database connection or send a request through the HTTPS board client, depending on configuration. |
| 4. Create the assignment | `app/server/src/features/board/routes.ts`, `mutations.ts` and `app/server/src/org.ts` | HTTP and local callers share the create and assign operations. Check permissions, resolve project references and save the card. |
| 5. Run the task | `app/server/src/hosts/board-worker.ts`, `addons/agent-dock/` | For a paired card, the selected machine claims the task and starts the assignee’s runtime. Untargeted work follows the configured dispatcher or claim process. |
| 6. Inspect evidence | `app/web/src/`, `app/shared/`, `app/db/migrations/` | The workspace and CLI display the recorded task, including comments, runs and events. Shared contracts describe the data and migrations define its storage. |

A message has a separate path. `zovo msg` routes to the organization CLI. A message can wake an agent under the [company rules](agent-company.md), while a paired assignment requires a worker on the named host.

The [feature catalog](addons.md) distinguishes core features from optional app extensions in `app/server/src/addons/`. The top-level `addons/` directory holds separate applications and integrations. The [standalone runtime](zen-agent.md) has its own package in `zen-agent/`.

## 1. Two repos: the engine and your vault

| | Engine (this repo) | Your vault |
|---|---|---|
| Holds | The app, the vault template, the agent hooks, shared skills, the vault CLI, add-ons | Your notes, your settings and keys, your agent rules, your own skills |
| Visibility | Public, MIT | Private, always |
| Where | Inside the vault as a git submodule at `.zovo/`, pinned to one commit | Wherever you keep it: your laptop, a server checkout, a private remote |
| Knows about the other? | No. It reads its settings from the vault at run time | Yes: it pins an engine version |

```
my-vault/                         private git repo
├── .zovo/                       the engine, a submodule pinned to one commit
│   ├── app/bin/zovo              public CLI
│   ├── app/server/               API, feature commands and workers
│   ├── app/web/                  React workspace
│   ├── app/shared/               shared contracts
│   ├── app/db/migrations/        schema history
│   ├── harness/hooks/            guard.py, devlog_gate.py
│   ├── skills/                   shared skills
│   ├── vault-template/           what `init` copied
│   └── bin/secondbrain-vault     init, rules, link-skills
├── .env                          keys and per-machine settings (gitignored)
├── secondbrain.json              structured settings, no secrets (committed)
├── AGENTS.local.md               your agent rules
├── AGENTS.md                     generated: engine base rules + yours
├── CLAUDE.md                     @AGENTS.md
├── .claude/                      Claude Code settings (hooks), agents, skills link
├── .agents/org.json              starter roster and team relationships
├── .agents/skills/               your skills + links to the shared ones
├── .agents/guard.local.json      your extra guard rules
└── Projects/ Areas/ Research/ Archives/
```

The rule that keeps this clean: **every value that differs between two users is read from the vault at run time**, with a default that works for a stranger, or the feature is off. Nothing about you is compiled into the engine. See [privacy.md](privacy.md).

## 2. The app

```
                 ┌──────────────── your vault (markdown on disk) ────────────────┐
                 │                                                                │
  scan ──────────┤ walk → parse → upsert vault_files, vault_links, vault_tags     │
  embed ─────────┤ chunk → (context) → embed → vault_chunks (pgvector + tsvector)   │
                 └────────────────────────────────────────────────────────────────┘
                                         │
                               Postgres (the index)
                                         │
                    Express API (/api/*) ── React web UI (Vite build)
                                         │
                       modules: extra tables, routes, pages, CLIs, timers
```

| Layer | What | Where |
|---|---|---|
| Source of truth | Markdown files in the vault | Your disk and your git remote |
| Index | Postgres: `vault_files` (full text, weighted title + body), `vault_links`, `vault_tags`, `vault_chunks` (pgvector, HNSW, cosine) | `app/db/migrations/` |
| Connectors | `{ id, configSchema, run(ctx) }`. `vault` (scan) and `embeddings` (embed) ship today; runs go through an in-process serial queue and are logged in `ingest_runs` | `app/server/src/connectors/` |
| Search | `keyword` (Postgres full text), `semantic` (vector KNN), `hybrid` (reciprocal rank fusion, k=60) | `app/server/src/search.ts`, `semantic.ts` |
| Retrieval for questions | Chunk-level hybrid search fused in SQL, optional condensing, reranking and neighbour expansion; the `chat` module answers from it. See [rag.md](rag.md) | `app/server/src/rag/`, `llm/` |
| API | Express 5, JSON, loopback only in `local` mode | `app/server/src/routes/` |
| Web | React 19, TanStack Query, React Router, Tailwind; wikilinks become in-app links | `app/web/src/` |
| Launcher | `zovo` routes vault and app commands to the existing launchers | `app/bin/zovo` |

**Back up the vault and PostgreSQL.** A scan can rebuild the note index from Markdown. It cannot recover task history, messages, tracker records, usage or shared memory facts. Preserve the database alongside the files when moving a company.

**The index is also the allowlist.** `/api/file` and `/api/raw` serve a path only if it resolves inside the vault, has no `..`, absolute or null-byte tricks, *and* is in `vault_files`. Credential files (`.env*`, `*.pem`, `*.key` and similar) are dropped during the walk, so they are never indexed and never served.

**Editing.** The editor saves through `PUT /api/file/source` with an optimistic lock: the file's sha256 when you opened it. If an agent, Obsidian or a git sync changed the file meanwhile, the save comes back as a 409 and nothing is overwritten. Writes go to a temp file and are renamed into place.

### Web appearance

Settings offers spacing, font size, font, palette and theme as independent controls. Spacing uses an 8, 12 or 16 px scale. Text sizes use rem units and respect the browser's base font setting. Theme follows the system until changed explicitly. Both themes use the same paper, sunken paper, rule and ink tokens in `app/web/src/index.css` and retain the chart palettes.

Use the palette focus indicator, 9 px control corners and thin dividers for new app controls. Keep phone targets at least 44 px tall and phone inputs at least 16 px. Components use native buttons and form controls. Shared select styles use CSS base-select where available. Other browsers use the platform picker. The root data attributes select the font and palette. CSS light-dark() follows the existing color scheme. Data tables, charts and Markdown retain their own layout rules.

The browser stores appearance preferences under `zovo.appearance.v1`. Each unset or invalid value uses its default. If storage is unavailable, changes apply to the current session. Appearance does not require a server setting or vault change.

## 3. Deployment modes

| | `DEPLOYMENT=local` (default) | `DEPLOYMENT=server` |
|---|---|---|
| Binds | `127.0.0.1` | `127.0.0.1`, behind Caddy on 443 |
| Login | None: loopback is the boundary | Password (scrypt) + TOTP, `__Host-` session cookie, origin check on writes |
| Rescans | When you ask | Every `SCAN_INTERVAL_MINUTES` |
| Local-only routes (voice, robot launcher, HTTP shutdown) | Mounted if configured | Never mounted |
| Refuses to start | | Without `AUTH_PASSWORD_HASH`, `AUTH_TOTP_SECRET` and `PUBLIC_ORIGIN` |

One machine can also be a **client** of another's database: set `SECONDBRAIN_DB_URL` and the launcher starts the app with `INDEXER=off`, so it never scans or embeds. Only one machine (the one whose vault checkout is authoritative) should write the index. Details in [deployment.md](deployment.md).

## 4. Modules

A fresh vault includes browsing, search, database access and editing, plus the core features. Brain Map is served by a core manifest with a lazy router and hourly layout. It can build from indexed files and wikilinks without project tables. Social and finance collectors are scheduled by the optional `map-metrics` manifest. An explicit legacy `map` selection keeps these schedules on upgrade. See the generated core and add-on lists in [Add-ons](addons.md). Enable a first-party add-on through `MODULES` or the vault’s `addons` settings list. A disabled first-party add-on has these properties in the running server.

- loads no route implementation and mounts no API routes (`app/server/src/addons/runtime.ts` and `app/server/src/app-factory.ts`),
- shows no nav link,
- gets no systemd timers from `deploy.sh`.

Module tables are created by migrations whether or not the module is on, so turning one on later needs no migration step. Per-module detail: [modules.md](modules.md). The core features are each described by one manifest (`app/server/src/features/<name>/manifest.ts`: nav, commands, timers, wrappers, env, docs) that the app factory, `/api/meta`, the launcher and `deploy.sh` read, so a feature is wired in one place. A wrapper the manifest lists in `remoteWrappers` also runs on a client machine: `zovo vault clis install` reads the generated `app/bin/agent-clis.json` and installs it there as a bundled HTTPS client (today `cli-board`, door 2 of the [board](kanban-board.md#2-the-three-doors)), and every other wrapper as a one-line server-only notice.

## 5. The agent harness

AI agents (Claude Code, Hermes, others) work *inside the vault*, not inside the app. They share:

| Piece | What | Where |
|---|---|---|
| Rules | `AGENTS.md` = the engine's `AGENTS.base.md` + the vault's `AGENTS.local.md`, compiled by `zovo vault rules`. `CLAUDE.md` imports it | `vault-template/AGENTS.base.md` |
| Guard hook | Runs before every tool call; blocks reading secrets, keys written into command lines or sent over ssh, force pushes, unsafe `rsync --delete`, and whatever the vault's `guard.local.json` adds | `harness/hooks/guard.py` |
| Dev-log gate | Runs when an agent tries to finish; sends it back once if it changed skills, scripts, hooks or config without writing a dev log today | `harness/hooks/devlog_gate.py` |
| Skills | `SKILL.md` folders; the engine's shared ones are symlinked into `.agents/skills/` | `skills/` |
| zen-agent | A headless runtime of our own for bot wakes: the same rules, skills, guard rules and hook scripts, run by a minimal loop (pi agent core) with the context assembled as code, a budget per run and a JSONL trace per run. Any provider; the board and the retrieval API are tools, and `zen-agent lane` claims cards from the board. The plan for moving the bots onto it is [zen-agent.md](zen-agent.md) | `zen-agent/` |
| The board | The kanban record in Postgres (`cards`, comments, events, dependencies, runs), written only through `board_*` SQL functions that check the caller; Hermes, a Claude Code dispatcher, zen-agent and the subscription-only Codex adapter are lanes that claim cards. The Codex adapter hands successful work to `review` for a person to finish. Any machine reaches the board over HTTPS with a per-device token ([board-design.md](board-design.md)) | `app/server/src/board.ts`, `app/server/src/addons/dispatch/`, `app/db/migrations/*_board.sql` |

Both hooks fail open: a payload they can't parse is allowed, so a bug in a hook never stops an agent. They are guardrails, not a sandbox. Details: [agent-harness.md](agent-harness.md).

## 6. Where each kind of data lives

| Kind | Lives in | Write path |
|---|---|---|
| Prose: notes, plans, research, dev logs | Markdown in the vault | Edit the file (you, an agent, or the app's editor) |
| The search index | Postgres `vault_*` tables | Only the scanner and embedder. Never by hand |
| Module records | Postgres module tables | The module's CLI or page, never raw SQL |
| Secrets and per-machine settings | Vault `.env` (laptop), `/etc/secondbrain/env` (server) | By hand. Never committed, never printed |
| Structured settings | `secondbrain.json` in the vault | By hand; committed to your private vault |
| Sync state (last run, ahead/behind, conflicts) | `~/.local/state/secondbrain/sync.json` on each machine | Only `zovo vault sync` ([sync.md](sync.md)) |
| Big media | Your vault, or object storage with a stub note | Optional object-storage file server + `B2_SERVE_URL` |

## 7. How a change flows

- **Your notes and settings:** commit to your vault, as usual.
- **The engine:** a branch and a pull request on this repo. CI runs the app suite, the Python suite and the leak checks; `main` is protected. Once merged, each vault moves its pin when it wants the change. See [vault.md](vault.md) and [`CONTRIBUTING.md`](https://github.com/kon-rad/zovo/blob/main/CONTRIBUTING.md).

### Usage quota boundary

`secondbrain.json` selects subscription providers, credit cards and Usage page sections. The server returns only that presentation configuration and sanitized quota data. Codex limits are read through its authenticated CLI app-server with bounded requests and a shared cache, separate from dispatcher model turns. Claude retains its existing snapshot pipeline. UI meters live on `/usage`; header and profile links do not run duplicate collectors. Disabled providers are not queried by the subscription endpoint, and hidden sections do not start their browser polling. See [Usage configuration](configuration.md#usage-page-providers-and-sections).

## Owner-controlled shipping boundary

Builders work on non-default branches and may open pull requests with their test evidence. The board records work state but does not review, merge or deploy code. Repository checks remain evidence for the owner, and only the owner decides whether to merge or deploy.

Native Codex rollouts join the existing usage SSH wire/import transaction path
as `codex` complete-prefix envelopes. The collector hashes complete prefixes,
redacts them locally and advances its cursor only on import acknowledgement.
The parser derives disjoint token deltas from cumulative high-water snapshots,
with stable host/session/counter IDs. The forward migration includes Codex in
`usage_facts`; archives remain the transcript store. No provider pricing is
inferred. Recent Codex sessions are observations with a 20-minute stale window.

Laptop zen-agent traces travel the same wire as `zen` whole-file envelopes. Every
ingest path (usage-sync, usage-import, the ledger's batches, agents-sync, the
archive) ends by calling `archive/bot.ts`, which sets `archive_sessions.bot` (a
foreign key to `org_agents`) from what the harness recorded: Claude Code's
`agent-setting` record, a Codex or Hermes first message that opens with the
compiled persona, a zen-agent persona. `usage_facts` labels a call with the
run's agent when it is in a run (surface `bot`), else with the session's bot
(surface `owner-chat`), so wakes and the daily token cap are unchanged.

### Instagram metrics authorization

The optional social addon mounts an app-owned Unified Login connect page and a callback before SPA routing. A dedicated ten-minute Lax cookie bridges the cross-site return while the main auth cookie stays Strict. Hashed one-time state is tied to an existing auth session, intended account and fixed public callback; one atomic delete validates and consumes it before code exchange. Session revocation cascades to pending states. Typed encrypted metrics credentials separate Facebook USER and business-integration SYSTEM_USER tokens and their asset IDs from legacy Instagram Login tokens and publishing credentials. USER tokens prove the asset through a managed Page; SYSTEM_USER tokens through the asset ID in their granular-scope targets. Facebook collection uses asset-node endpoints and never legacy refresh. Other token types fail closed. See [social metrics](social-metrics.md#unified-login) for limitations and setup.

## Skills management

The optional `skills` addon (`app/server/src/addons/skills/`) is one service behind `/api/skills` and `zovo skills`. Package files and the assignment policy (`.agents/skills-policy.yaml`) are the authority and live in Git; the catalog is read from the configured roots on demand (no index), with a full-package digest, Git revision and dirty state per candidate. Postgres holds operational machine acknowledgements (`skill_view_acks`, `skill_ack_log`) and exact owner policy approval receipts (`skill_policy_approvals`), never a second editable package or assignment policy. Device-token routes report host state and verify canonical plans; only the authenticated owner or a privileged operator can record a policy approval. Pack and sync require online HTTPS authorization against the server's clean committed reviewed policy and exact plan before producing or activating a deployment. Lifecycle writes go only to a drafts folder and a proposed-changes folder; `skills apply` commits a change on a review branch through a temporary worktree. `skills sync` deploys verified packages into a content-addressed store under a machine-local managed root and switches each agent's generated view atomically; zen-agent reads that view and pins a per-run snapshot. Legacy behaviour is the default until the policy enables management. See [Skills](skills.md).

## Observatory evidence and replay

The optional `observatory` addon reads existing source tables through the owner-session boundary and effective database role. Bounded repeatable-read exports feed the pure versioned reducer in `app/shared/observatory.ts`. Archive steps supply tool evidence; usage rows remain usage measurements. Recorded execution intervals govern visibility, while missing lifecycle and sender provenance remain unknown. Five-minute per-session exports pin pagination and revalidate visibility. See [API and replay contract](observatory.md) and [coordinator audit queries](audits/observatory.sql). The `/observatory` route renders Company City: stable Three.js machine, agent, session, current Kanban card and event landmarks, plus folder segments derived from explicit file path attempts. The view has an equivalent HTML activity and asset index. Cursor state controls historical run visibility and past-event display; current board cards remain explicitly current context. Structured path attempts do not establish changed bytes or a complete filesystem view. Range changes abort obsolete requests; scene caps and renderer disposal bound work. Source detail remains lazy and authorization is rechecked. The `observatory` feature key remains for configuration and API compatibility. Visual families and extension rules are in [the Company City visual system](company-city-style-guide.md).

### Launch provenance boundary

`usage_launches` is a durable, versioned producer envelope keyed by host, native
source, runtime and run ID, with a single nullable-to-native session binding.
It exists independently of wake accounting and token identity. `usage_session_tasks`
unites strict existing run evidence, validated launch task snapshots and the additive
`archive_session_tasks` historical associations. Session list/detail and persona
facets use the same attribution functions as `usage_facts`; unknown launch/native
persona evidence is retained without later roster reassignment. The dispatcher writes
before spawning and captures native identity before finalisation. Transport contracts,
replay and rollback are in [Usage provenance](usage-provenance.md).
### Recorded tool result derivation

Codex and Hermes archives use `archive/toolResult.ts` for structured output and nullable success/failure, shared by import and detail expansion. `archive/store.ts` derives persisted fields and records a parser version independent of raw SHA. `archive/replayResults.ts` reuses that derivation for scoped dry-run/replay without rewriting raw, source identity, timestamps or token records. List counts and detail use the same invocation rendering predicate. Explicit run lifecycle failures remain separate from tool failures. See [operator replay](tool-result-replay.md).

Collection health uses additive Postgres `collection_attempts` and
`collection_streams`, keyed independently by host, collector instance, runtime and
path. Device authentication supplies host. Attempt receipt does not update source
activity. SSH v2 acknowledgements distinguish accepted positions from durable
`usage_import_quarantine` entries; failed acknowledgements retain local source
cursors. See [collection health](collection-health.md) for compatibility and bounds.


### Collection supervision and source health

Session collectors run synchronous scanning, Hermes snapshot/parsing and import in
supervised child process groups. A parent deadline covers the whole attempt and
owns temporary snapshot cleanup. Committed per-file cursors survive; in-flight
transactions roll back on termination. A separate bounded child reports timeout
health. Source event timestamps and explicit pending byte/record units travel to
Postgres independently of receipt time. Inactive attempt expiry is globally bounded;
quarantine has explicit supported-importer replay and no automatic deletion.
See [collection health](collection-health.md) for compatibility and operator commands.

### Local model usage addon

The optional `localai` addon imports local gateway export pages transactionally with their cursors. Its manifest registers the protected read-only `/api/local-ai` API, five-minute pull timer and `zovo local-ai-pull` command. The Usage ledger renders its separate local-call summary only when enabled; cloud usage facts stay independent.

Brain Map replay at `/map?activity=1` shares Observatory's replay component and URL state. A separate read/write overlay uses exact scoped note references on one pinned stored layout. Optional version selection on `/api/map/graph` never substitutes the newest layout for an unavailable pin. The original graph retains its coordinates and zero simulation ticks while the overlay changes. Current topology and historical activity remain explicitly distinct; unresolved paths retain source evidence and repository targets stay separate. Raw absolute tool paths are scoped only beneath the configured vault root, without guessing relative working directories or historical moves. Both map and Observatory modules must be enabled; ordinary map and kiosk behavior remain available without Observatory. See [Brain Map activity](observatory.md#brain-map-activity-observatory-3).

The org runtime profile service (`app/server/src/org-runtime/`) is shared by
owner HTTP routes and `zovo org runtime`. Append-only profile revisions feed
expiring previews bound to a roster/override/registry snapshot. Apply serializes
with roster imports and commits desired versions, org overrides and receipts in
one Postgres transaction. The effective org view continues to drive future
claims, leaving active runs unchanged. Unsupported launcher inventory is visible
and blocks fleet scope. A separately installed controller publishes expiring
adapter preflight results and reconciles versioned intent for external launchers.
A Postgres advisory lock serializes host operations with new desired versions.
Each verified or failed receipt commits with the corresponding version status. See `docs/agent-company.md` for status semantics.
### Agent Dock voice

The optional macOS companion captures echo-processed microphone audio and owns playback and the menu-bar controls. A bundled local worker receives PCM over stdio, decodes with an offline adapter, and sends final utterances to one Codex app-server thread in a selected linked worktree. Ghostty attaches to the worker over a private Unix socket for public text, tool progress, approvals and interruption. Audio interruption and task interruption have separate commands. The compiled vault roster supplies persona, model and tool scope. See the [Agent Dock voice guide](https://github.com/kon-rad/zovo/blob/main/addons/agent-dock/README.md#local-codex-voice-macos-14-apple-silicon).

## Host command pilot

An optional worker polls the application for a registered text command. The application validates private machine and command YAML on owner preview and apply, serializes changes to the active registry revision with worker actions, and persists requests, reservations, launch receipts and results in PostgreSQL. The worker runs separately with its own revocable credential. See [Host command pilot](host-command-pilot.md) for enrollment and the HTTP contract. Ready tickets run the same way under a versioned task contract: a card with a contract is owned by the host worker alone (`board_card_claim` refuses it to every other lane), each claim writes an immutable attempt in `hc_ticket_attempts`, and receipts are fenced by attempt and generation. Vault access for a task goes through `hosts/vault-scope.ts`. See [Host task contracts](host-task-contracts.md). Coding runtimes run under the OS sandbox (`hosts/os-sandbox.ts`) with no network; a profile may opt a macOS Claude Code run into `sandboxed-inference`, where the coordinator's per-launch broker (`hosts/inference-broker.ts`) is the only reachable endpoint and tunnels only to the model provider. See [Native coding with provider-only inference](native-coding-inference.md).

### Paired ticket comment context

The authenticated paired-board claim returns the claimed card and its comments in posting order from the same database transaction. Only comments belonging to that claimed card are selected. The host forwards the snapshot to Agent Dock, which preserves comment authors and timestamps in the runtime prompt and asks the worker to refresh the ticket before reporting a blocker or finishing. Later owner corrections are therefore available through the ordinary board read. An older payload without comments still starts successfully.

### Local render queue

The optional Agent Dock render worker (see Renders in `addons/agent-dock/README.md`)
stores machine-local jobs in SQLite under the user's Application Support.
The CLI commits batches atomically. A per-user LaunchAgent takes a file lock,
claims one eligible row and supervises the foreground process group. A stale
running row becomes interrupted on recovery. The Renders pane reads the same
CLI as agents. No web endpoint, server database or cloud scheduler is involved.

### Bounded board plans

The [plan API](kanban-board.md#plan-a-bounded-objective-over-http) locks the source card for grant rotation and submission. The server-only board_plans row binds one parent to a plan key, an owner grant, a capability digest and the first committed proposal. The proposal preserves request order for replay comparison. The board module topologically sorts local keys, derives fixed card IDs and calls board_card_create on the same transaction client for every child. A preview rolls back to a savepoint. Any failed insertion aborts the transaction. Progress reads live cards by derived ID. No additional dispatcher or tracker is required.

### Paired board evidence

The [board contract](kanban-board.md#verified-paired-delivery-and-later-measurements) is part of the instruction revision. The authenticated machine supplies a candidate SHA alongside the card, run and revision. Under the existing card and lease locks the server verifies the reviewed draft digest or reads only fixed GitHub REST paths for the pinned pull and merge checks, with redirects disabled and an eight-second total deadline. It stores the checked receipt on the run, emits a board event and forwards verification to the existing project ledger. A database trigger guards transitions that would release dependants. Cards without evidence keep their original behavior.

Observations serialize on the card row and reference the latest verified run. Card events carry the measurement, original objective and proposal. The board detail view selects only the current run. A proposal has no dispatcher, command or grant.

### Book ingestion

The [book storage worker](persona-library.md#storage-worker-fixture) is an unmounted TypeScript package. It uses a scoped PostgreSQL transaction, an isolated Python extractor and an encrypted revision with atomic index activation. Hosts retain session, key and rights management. No vault scan, network publication or chat turn invokes it.
