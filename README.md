# AI Knowledge OS — Step 1: the shell and the first screen

A local-first desktop app, built on the **Local-First, Hybrid-AI** architecture
(Electron + React + TypeScript + SQLite), starting from the one screen that has
been designed: the note page in `docs/design/Note.png`.

> **Rule for this repository:** nothing is built that has not been designed.
> Every control in the screenshot is rendered exactly as drawn; behaviour is
> added only where the architecture or the design defines it. Everything else
> waits for the next design (see [What is not built yet](#what-is-not-built-yet)).

## Run it

Requires Node.js ≥ 22 and pnpm.

```bash
pnpm install
pnpm dev            # development (hot reload)
pnpm build && pnpm start   # production build, run locally
pnpm typecheck      # all packages
pnpm test           # unit + contract + architecture-boundary tests
pnpm build && pnpm test:e2e   # the real app end to end (7 checks)
```

The first `pnpm dev` / `pnpm start` downloads the Electron binary (developer tooling only).
The renderer has no network access; when enabled, AI Assist connects only to a local
llama.cpp server on IPv4 loopback.

Automated coverage includes unit, contract, architecture-boundary, and end-to-end checks
for the designed first screen, sandbox, editing, autosave, flush on close, restart
persistence, and the local AI Assist request boundary.

Data lives in the OS user-data folder under `workspace/core.db`
(set `KOS_USER_DATA=<dir>` to use another folder, e.g. a throw-away one).

## AI Assist (local-only)

A note-aware AI Assist dock is available at the bottom of the note. It can answer
questions, summarize the current note, explain its content, and suggest writing
improvements. Selected text is included only after the Electron main process
verifies that it exists in the canonical note. The assistant uses a local
llama.cpp `llama-server` over authenticated IPv4 loopback and does not expose
a cloud provider, arbitrary endpoint, tools, browser, filesystem, or note-write
capability. Prompts and answers are not persisted; the assistant only returns
suggestions and never edits the note.

Configure `KOS_LOCAL_AI_API_KEY` (required), `KOS_LOCAL_AI_PORT` (default
`9931`), and `KOS_LOCAL_AI_MODEL` (default `local-model`) in the environment
used to launch the app. Start llama-server bound to `127.0.0.1` with the same
API key and model alias, then run `pnpm dev`. The assistant limits question,
note, history and response sizes and fails closed when the provider is not
configured or unavailable. See [AI Assist setup](docs/AI-ASSISTANT.md) for the
server command and operating details.

## What works

| Area | What exists |
|---|---|
| **UI** | The screen in `Note.png`: top bar (sidebar toggle, search, three tabs, new-tab, tab list, right-sidebar toggle), left and right rails, breadcrumb, Add Icon / Add Banner, title, property chips, New Property, rich-text body with a horizontal rule. |
| **Editing** | Editable title and body (paragraphs, **bold** with Ctrl/Cmd+B or `**x**`, `---` rule, undo/redo). The tab label and breadcrumb follow the title. |
| **Saving** | Debounced autosave (800 ms), flush on close and when the window is hidden. A save with unchanged content writes nothing. Every real change is a new immutable version. |
| **Persistence** | `core.db` (SQLite, WAL, `synchronous=FULL`): append-only `events`, `items`, `item_versions`, forward-only migrations with a pre-migration snapshot. |
| **AI Assist** | Local note-aware chat dock, selected-text context, bounded conversation, three quick actions, authenticated loopback inference, and safe offline/error handling. |
| **Privacy posture** | Renderer is sandboxed (`contextIsolation`, no Node, typed bridge only), strict CSP (`connect-src 'none'`), egress gateway with a default-deny policy and a local audit log, all permissions refused, downloads and window creation blocked. The app makes no renderer network request; AI inference runs from the main process to the configured IPv4 loopback server only. |

## How it follows the architecture

| Architecture requirement | Where | Proven by |
|---|---|---|
| Ports & adapters; domain imports no I/O, DB, runtime or provider SDK (§3.1, Day-One #7) | `packages/domain`, `packages/ports`, `packages/core` | `core/src/boundaries.test.ts` |
| UUIDv7 ids and `workspace_id` on every record (Day-One #1) | `domain/ids.ts`, schema | `ids.test.ts`, `capture-service.test.ts` |
| Source is append-only; edits are new versions; tombstones, never hard deletes (Day-One #2) | SQL triggers in `migrations.ts` | `sqlite-storage.test.ts` |
| State is a fold of an event log with (device_id, HLC) (Day-One #5) | `domain/state.ts`, `hlc.ts` | contract suite "equals fold(events)", `state.test.ts`, `hlc.test.ts` |
| Versioned payloads + upcasters; forward-only migrations with snapshot (Day-One #6) | `domain/events.ts`, `migrations.ts` | `events.test.ts` |
| Two-device convergence substrate | `core/replication-service.ts` | `two-device.test.ts` |
| Stable block ids in notes; canonical JSON + BLAKE3 content hash | `domain/note.ts` | `note.test.ts` |
| Default-deny egress, audit-logged (Day-One Contract #9) | `PolicyPort`, `AllowlistPolicy`, `egress-gateway.ts`, CSP | `system.test.ts`, `egress-gateway.test.ts`, E2E |
| Contract tests every adapter must pass (§3.1) | `ports/contract/storage.contract.ts` | run by `SqliteStorage` |
| Persian is first-class | blocks use `dir="auto"` | — (UI chrome is LTR until a Persian UI is designed) |

Repository layout:

```
packages/domain            pure TypeScript: ids, HLC, events, note format, fold
packages/ports             interfaces (Storage, Clock, Id, Policy) + storage contract suite
packages/core              application services (CaptureService, ReplicationService)
packages/adapters-desktop  SQLite storage, clock, ids, egress policy
apps/desktop               Electron main/preload (shell + IPC) and the React renderer
docs/design                the reference screenshot
```

## UI fidelity

The screenshot is 2560 × 1600: a 1280 × 800 window at 2×, so **1 CSS px = 2
screenshot px**. All sizes were measured from the image (bounding boxes, colours,
borders) and the result was compared with it pixel by pixel.

* Frame colours, borders, tab backgrounds, chip colours: **exact** (identical RGB).
* Every element position and size is within **±0.5 CSS px** of the screenshot
  (one device pixel); the 10 body lines wrap at exactly the same words.
* Remaining pixel differences are anti-aliasing of text, which differs between
  the design tool and the browser engine.
* Font: Inter (bundled locally, no network). Icons: Lucide, matched one by one.

## What is not built yet

Rendered as designed but **inert** (no behaviour is defined for them yet):
sidebar toggles, search, tab switching / closing / new tab, tab list, back and
forward, Add Icon, Add Banner, the property chips and toggle, New Property, the
more-options and new-note buttons, and the three bottom-left rail buttons.
The Calendar and Canvas tabs have no content designed, so switching to them
is not implemented.

AI Assist requires a separately installed local llama.cpp server and a configured
API key. This increment does not download model files, manage server lifecycle,
provide cloud inference, or edit notes. Encryption at rest and recovery-key
onboarding are also not implemented; do not store sensitive content until that
step is complete.

## Decisions worth knowing

* **First-run content** is the design's note (`electron/main/seed.ts`), so a fresh
  install opens on the designed screen. It is ordinary user data.
* **Editor schema** is only what the design shows (paragraph, bold, rule). Headings,
  lists, links, etc. are added with their designs. Spellcheck is off.
* **Empty title:** the tab and breadcrumb fall back to "Untitled".
* **Window:** native OS frame; the design is the client area (1280 × 800).
* **Core runs in the Electron main process** behind the ports, so it can move to its own
  process later without touching the domain.
