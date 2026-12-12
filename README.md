# AI Knowledge OS — Step 1: the shell and the first screen

A local-first desktop app, built on the **Local-First, Hybrid-AI** architecture
(Electron + React + TypeScript + SQLite), starting from the one screen that has
been designed: the note page in \`docs/design/Note.png\`.

> **Rule for this repository:** nothing is built that has not been designed.
> Every control in the screenshot is rendered exactly as drawn; behaviour is
> added only where the architecture or the design defines it. Everything else
> waits for the next design (see [What is not built yet](#what-is-not-built-yet)).

## Run it

Requires Node.js ≥ 22 and pnpm.

\`\`\`bash
pnpm install
pnpm dev            # development (hot reload)
pnpm build && pnpm start   # production build, run locally
pnpm typecheck      # all packages
pnpm test           # unit + contract + architecture-boundary tests
pnpm build && pnpm test:e2e   # the real app end to end (11 checks)
\`\`\`

The first \`pnpm dev\` / \`pnpm start\` downloads the Electron binary (developer tooling only;
the app itself never uses the network).

Tests: 82 unit/contract/boundary tests (domain 29, adapters 21, core 23, desktop 9)
plus 11 end-to-end checks on the real app: designed first screen, slash command palette,
full-screen search, no native search clear control, local note search, sandbox, no network,
edit, autosave, flush on close, restart persistence.

Data lives in the OS user-data folder under \`workspace/core.db\`
(set \`KOS_USER_DATA=<dir>\` to use another folder, e.g. a throw-away one).
On a fresh install the app opens on the note shown in the design.

## What works

| Area | What exists |
|---|---|
| **UI** | The screen in \`Note.png\`: top bar (sidebar toggle, search, three tabs, new-tab, tab list, right-sidebar toggle), left and right rails, breadcrumb, Add Icon / Add Banner, title, property chips, New Property, rich-text body with a horizontal rule. Search opens a left results pane with All results / Pages / Canvases filters, searches note titles and rich-text bodies locally, highlights matches, and opens the selected note. |
| **Commands** | Type \`/\` in the note body to open a searchable command palette. Available actions: Search notes, Toggle bold, Undo, Redo, and Insert divider. Typing ordinary text in the palette switches its leading Command icon to Scan; clicking Scan (or pressing Enter) opens full-screen search with that query. A leading \`/\` keeps command-filter mode. |
| **Full-screen search** | Search can cover the entire app window, with a large search field, the same result filters, live local results, and a back control to return to the note. |
| **Editing** | Editable title and body (paragraphs, **bold** with Ctrl/Cmd+B or \`**x**\`, \`---\` rule, undo/redo). The tab label and breadcrumb follow the title. |
| **Saving** | Debounced autosave (800 ms), flush on close and when the window is hidden. A save with unchanged content writes nothing. Every real change is a new immutable version. |
| **Persistence** | \`core.db\` (SQLite, WAL, \`synchronous=FULL\`): append-only \`events\`, \`items\`, \`item_versions\`, forward-only migrations with a pre-migration snapshot. |
| **Privacy posture** | Renderer is sandboxed (\`contextIsolation\`, no Node, typed bridge only), strict CSP (\`connect-src 'none'\`), egress gateway with a default-deny policy and a local audit log, all permissions refused, downloads and window creation blocked. The app makes no network request. |

## How it follows the architecture

| Architecture requirement | Where | Proven by |
|---|---|---|
| Ports & adapters; domain imports no I/O, DB, runtime or provider SDK (§3.1, Day-One #7) | \`packages/domain\`, \`packages/ports\`, \`packages/core\` | \`core/src/boundaries.test.ts\` |
| UUIDv7 ids and \`workspace_id\` on every record (Day-One #1) | \`domain/ids.ts\`, schema | \`ids.test.ts\`, \`capture-service.test.ts\` |
| Source is append-only; edits are new versions; tombstones, never hard deletes (Day-One #2) | SQL triggers in \`migrations.ts\` | \`sqlite-storage.test.ts\` |
| State is a fold of an event log with (device_id, HLC) (Day-One #5) | \`domain/state.ts\`, \`hlc.ts\` | contract suite "equals fold(events)", \`state.test.ts\`, \`hlc.test.ts\` |
| Versioned payloads + upcasters; forward-only migrations with snapshot (Day-One #6) | \`domain/events.ts\`, \`migrations.ts\` | \`events.test.ts\`, migration tests |
| Two-device convergence substrate | \`core/replication-service.ts\` | \`two-device.test.ts\` |
| Stable block ids in notes; canonical JSON + BLAKE3 content hash | \`domain/note.ts\` | \`note.test.ts\` |
| Default-deny egress, audit-logged (Day-One Contract #9) | \`PolicyPort\`, \`AllowlistPolicy\`, \`egress-gateway.ts\`, CSP | \`system.test.ts\`, \`egress-gateway.test.ts\`, E2E |
| Contract tests every adapter must pass (§3.1) | \`ports/contract/storage.contract.ts\` | run by \`SqliteStorage\` |
| Persian is first-class | blocks use \`dir="auto"\` | — (UI chrome is LTR until a Persian UI is designed) |

Repository layout:

\`\`\`
packages/domain            pure TypeScript: ids, HLC, events, note format, fold
packages/ports             interfaces (Storage, Clock, Id, Policy) + storage contract suite
packages/core              application services (CaptureService, SearchService, ReplicationService)
packages/adapters-desktop  SQLite storage, clock, ids, egress policy
apps/desktop               Electron main/preload (shell + IPC) and the React renderer
docs/design                the reference screenshot
\`\`\`

## UI fidelity

The screenshot is 2560 × 1600: a 1280 × 800 window at 2×, so **1 CSS px = 2
screenshot px**. All sizes were measured from the image (bounding boxes, colours,
borders) and the result was compared with it pixel by pixel.

* Frame colours, borders, tab backgrounds, chip colours: **exact** (identical RGB).
* Every element position and size is within **±0.5 CSS px** of the screenshot
  (one device pixel); the 10 body lines wrap at exactly the same words.
* Remaining pixel differences are anti-aliasing of text, which differs between
  the design tool and the browser engine.
* Font: Inter (bundled locally, no network). Icons: Lucide, matched one by one
  (the folder icon is the *closed* folder; arrows are 19 px; panel icons 18 px).

Not reproduced on purpose: the thin white bar at the very bottom of the
screenshot is the tablet OS **home indicator**, not part of the app. It is a
one-line addition if you do want it drawn.

## What is not built yet

Rendered as designed but **inert** (no behaviour is defined for them yet):
sidebar toggles, tab switching / closing / new tab, tab list, back and
forward, Add Icon, Add Banner, the property chips and toggle, New Property, the
more-options and new-note buttons, and the three bottom-left rail buttons.
The Calendar and Canvas tabs have no content designed, so switching to them
is not implemented.

Search currently scans the latest locally stored note versions through the core SearchService; it does not send note content over the network. The current domain model stores notes only, so the Pages filter contains notes and the Canvases filter remains empty. A persistent SQLite FTS index, Canvas records, folders, and path metadata are not implemented yet.

Also deliberately absent, because the architecture schedules them with features
that need a design first:

* **Encryption at rest and the recovery key** — needs a first-run screen. \`core.db\` is
  currently **not encrypted** (the SQLite engine that will encrypt it, SQLite3 Multiple
  Ciphers, is already in place). Do not store sensitive content until this step is done.
* Folders, properties, tags (their labels in the design are display-only values in
  \`src/renderer/design.ts\`), a persistent FTS index, Canvas records, derived data,
  local models, import/export, sync, packaging/signing/updates.

## Decisions worth knowing

* **First-run content** is the design's note (\`electron/main/seed.ts\`), so a fresh
  install opens on the designed screen. It is ordinary user data.
* **Editor schema** is only what the design shows (paragraph, bold, rule). Headings,
  lists, links, etc. are added with their designs. Spellcheck is off (the design has no red underlines).
* **Empty title:** the tab and breadcrumb fall back to "Untitled".
* **Window:** native OS frame; the design is the client area (1280 × 800).
* **Core runs in the Electron main process** behind the ports, so it can move to its own
  process later without touching the domain.
* **Search** runs in the core process against the latest local note versions. It ranks title matches above body matches, requires all query terms, returns a short excerpt, and sorts empty-query results by most recently updated. The first implementation scans notes in memory; a persistent FTS index is deferred. Canvas search stays empty until Canvas records are designed.
* **Slash commands** are exposed only for existing functionality; they invoke the same editor commands as the keyboard shortcuts and do not add unsupported page or canvas actions.
* **Motion** uses short panel, palette and result transitions and respects \`prefers-reduced-motion\`.
* **Versions:** Electron 45 (current stable; the report names 44 as of Aug 2026).
  \`lucide-react\` is pinned to 1.82.0, because the newest release was under the
  supply-chain minimum age.
