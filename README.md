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

The first `pnpm dev` / `pnpm start` downloads the Electron binary (developer tooling only;
the app itself never uses the network).

Tests: 80 unit/contract/boundary tests (domain 29, adapters 21, core 17, desktop 13)
plus 9 end-to-end checks on the real app: designed first screen, sandbox, no network,
edit, autosave, flush on close, restart persistence.

Data lives in the OS user-data folder under `workspace/core.db`
(set `KOS_USER_DATA=<dir>` to use another folder, e.g. a throw-away one).
On a fresh install the app opens on the note shown in the design.

## What works

| Area | What exists |
|---|---|
| **UI** | The screen in `Note.png`: top bar (sidebar toggle, search, three tabs, new-tab, tab list, right-sidebar toggle), left and right rails, breadcrumb, Add Icon / Add Banner, title, property chips, New Property, rich-text body with a horizontal rule. |
| **Editing** | Editable title and body (paragraphs, **bold** with Ctrl/Cmd+B or `**x**`, `---` rule, undo/redo). The tab label and breadcrumb follow the title. |
| **Saving** | Debounced autosave (800 ms), flush on close and when the window is hidden. A save with unchanged content writes nothing. Every real change is a new immutable version. |
| **Persistence** | `core.db` (SQLite, WAL, `synchronous=FULL`): append-only `events`, `items`, `item_versions`, forward-only migrations with a pre-migration snapshot. |
| **Privacy posture** | Renderer is sandboxed (`contextIsolation`, no Node, typed bridge only), strict CSP (`connect-src 'none'`), egress gateway with a default-deny policy and a local audit log, all permissions refused, downloads and window creation blocked. The app makes no network request. |

## PDF reading view

From the Notes workspace, use the **+** button in the tab strip to open the dark
PDF reading view. The reader includes page navigation, zoom, document search
for the built-in sample, optional outline, thumbnails, annotation-manager and details panels, a right-side tool rail,
and back navigation to Notes. Use **More options → Open PDF…** to select a local
PDF; pages are parsed and drawn locally with PDF.js onto an HTML canvas.
Print and Save a copy… actions are available from the same menu; Save a copy
opens the native Save dialog and ensures the saved file has a `.pdf` extension.

The first page shown before opening a file is a static reference-style sample
based on the supplied screenshot, not the original PDF. Local PDF files can be
opened from the menu or dropped onto the reader. Dropping a PDF onto the Notes
`.main` area opens the reading view and renders a preview of its first page.
The PDF.js library and its worker are bundled with the app, so rendering does
not require a network connection. Files larger than 250 MiB are rejected before
being loaded; the reader uses PDF.js's parsed page count for navigation.

Keyboard shortcuts include `Ctrl/Cmd+F` for document search, `PageUp`/`PageDown`
and arrow keys for page navigation, `Home`/`End` to jump to the beginning or end,
`+`/`-` for zoom, and `Ctrl/Cmd+0` to fit the page. Shortcuts do not intercept
typing or cursor movement in form fields.

Highlight, area, underline, strike-through, sticky-note, text-label, and
internal page-link tools create page-positioned overlays. Annotations are saved
locally in browser storage under a SHA-256 fingerprint of the PDF bytes, so they
remain attached to the same document even if its filename changes. Malformed or
unavailable local storage is handled without preventing the PDF from opening;
annotations are not embedded into the original PDF file. Search extracts text from every page with PDF.js, reports all matching pages,
and supports cycling through those results. The Annotations panel lists saved
marks by page, lets the reader jump back to each mark, and supports removing
individual annotations. Scanned PDFs without a text layer still require OCR,
which is not included yet.

## How it follows the architecture

| Architecture requirement | Where | Proven by |
|---|---|---|
| Ports & adapters; domain imports no I/O, DB, runtime or provider SDK (§3.1, Day-One #7) | `packages/domain`, `packages/ports`, `packages/core` | `core/src/boundaries.test.ts` |
| UUIDv7 ids and `workspace_id` on every record (Day-One #1) | `domain/ids.ts`, schema | `ids.test.ts`, `capture-service.test.ts` |
| Source is append-only; edits are new versions; tombstones, never hard deletes (Day-One #2) | SQL triggers in `migrations.ts` | `sqlite-storage.test.ts` |
| State is a fold of an event log with (device_id, HLC) (Day-One #5) | `domain/state.ts`, `hlc.ts` | contract suite "equals fold(events)", `state.test.ts`, `hlc.test.ts` |
| Versioned payloads + upcasters; forward-only migrations with snapshot (Day-One #6) | `domain/events.ts`, `migrations.ts` | `events.test.ts`, migration tests |
| Two-device convergence substrate | `core/replication-service.ts` | `two-device.test.ts` |
| Stable block ids in notes; canonical JSON + BLAKE3 content hash | `domain/note.ts` | `note.test.ts` |
| Default-deny egress, audit-logged (Day-One #9) | `PolicyPort`, `AllowlistPolicy`, `egress-gateway.ts`, CSP | `system.test.ts`, `egress-gateway.test.ts`, E2E |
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
* Font: Inter (bundled locally, no network). Icons: Lucide, matched one by one
  (the folder icon is the *closed* folder; arrows are 19 px; panel icons 18 px).

Not reproduced on purpose: the thin white bar at the very bottom of the
screenshot is the tablet OS **home indicator**, not part of the app. It is a
one-line addition if you do want it drawn.

## What is not built yet

Rendered as designed but **inert** (no behaviour is defined for them yet):
sidebar toggles, search, tab switching / closing / new tab, tab list, back and
forward, Add Icon, Add Banner, the property chips and toggle, New Property, the
more-options and new-note buttons, and the three bottom-left rail buttons.
The Calendar and Canvas tabs have no content designed, so switching to them
is not implemented.

Also deliberately absent, because the architecture schedules them with features
that need a design first:

* **Encryption at rest and the recovery key** — needs a first-run screen. `core.db` is
  currently **not encrypted** (the SQLite engine that will encrypt it, SQLite3 Multiple
  Ciphers, is already in place). Do not store sensitive content until this step is done.
* Folders, properties, tags (their labels in the design are display-only values in
  `src/renderer/design.ts`), search/FTS, derived data, local models, import/export,
  sync, packaging/signing/updates.

## Decisions worth knowing

* **First-run content** is the design's note (`electron/main/seed.ts`), so a fresh
  install opens on the designed screen. It is ordinary user data.
* **Editor schema** is only what the design shows (paragraph, bold, rule). Headings,
  lists, links, etc. are added with their designs. Spellcheck is off (the design has no red underlines).
* **Empty title:** the tab and breadcrumb fall back to "Untitled".
* **Window:** native OS frame; the design is the client area (1280 × 800).
* **Core runs in the Electron main process** behind the ports, so it can move to its own
  process later without touching the domain.
* **Versions:** Electron 45 (current stable; the report names 44 as of Aug 2026).
  `lucide-react` is pinned to 1.82.0, because the newest release was under the
  supply-chain minimum age.


### Live PDF translation

The PDF reading view supports mouse-hover translation using the Google Translate GTX endpoint, following the hover-delay, word/sentence selection and in-memory caching approach of [Mouse Tooltip Translator](https://github.com/amanetoki7/mouse-tooltip-translator).

Open **More actions → Settings** and enable **Live translation on hover**. The target language defaults to Persian; the hover unit (word or sentence) and delay are configurable. Hovering over selectable PDF text displays a small translation tooltip. Results are cached in memory for the current reader session.

For privacy, live translation is **off by default**. When enabled, only the word or sentence under the pointer is sent to Google Translate. The renderer cannot make arbitrary network requests: translation is invoked through the trusted main-process IPC handler, which validates the text and language codes and calls the single allowlisted Google Translate origin. The translation response is not persisted to disk.
