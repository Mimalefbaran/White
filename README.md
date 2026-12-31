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
pnpm build && pnpm test:e2e   # the real app end to end
```

The Electron binary is downloaded by Electron's package installer during `pnpm install`; the desktop postinstall script verifies the installed runtime.
Renderer network requests are blocked. Explicitly activated external links are validated by Electron and handed to the operating system.

Unit, contract and architecture-boundary tests cover the domain, adapters, core and desktop packages, including page-image placement and editing.
The desktop end-to-end suite exercises the real Electron app, including workspace security, tab interactions, note editing, page-image operations, sandboxing, network lockdown, autosave, backup recovery and restart persistence.

Data lives in the OS user-data folder under `workspace/core.db` and
`workspace/blobs/<BLAKE3-hash>` (set `KOS_USER_DATA=<dir>` to use another folder,
e.g. a throw-away one). Back up or move the complete `workspace` directory;
copying `core.db` alone does not include page-image blobs.

On first launch, create a master passphrase and save the Recovery Key displayed by the
app. The Recovery Key is shown once; store it in a trusted password manager or another
safe place separate from this computer. At every later launch, unlock the workspace with
the passphrase. If it is forgotten, choose **Forgot your passphrase? Use Recovery Key**,
enter the Recovery Key, and set a new passphrase. The database key itself does not change.

Security metadata is stored in `workspace/security.json`; it contains only authenticated,
encrypted key envelopes, never the plaintext master passphrase, Recovery Key, or database
key. The application opens the encrypted database only after successful unlock. Existing
plaintext workspaces are encrypted in place during setup, retaining their notes and history.
On a fresh install the app opens on the note shown in the design.

## What works

| Area | What exists |
|---|---|
| **UI** | The screen in `Note.png`: top bar (sidebar toggle, search, tabs, new-tab, tab list, right-sidebar toggle), left and right rails, breadcrumb, editing toolbar, Add Icon / Add Banner, title, property chips, New Property, and rich-text body. |
| **New tabs** | New Tab creates session-only tabs; the strip scrolls to keep the active tab visible. Closing the final open tab opens a fresh New Tab page, and Recent files returns to the note. |
| **Tab groups** | All tabs start independent; no groups are created for a fresh session. Dropping one independent tab on the middle 52% of another creates a group; the first/last 24% reorder before/after. Dropping on a group header moves a tab into it, while dropping a grouped tab into unused strip space or outside tab/group targets ungroups it. Groups can be collapsed, resized, renamed, recoloured, and ungrouped. |
| **Page images** | Drop image files from Windows Explorer directly onto `div.page`. Each image is an independent, freely positioned element with four single-axis side grips and four L-shaped proportional corner grips, drag-to-move, double-click crop mode, guides, two-axis pan and zoom. Images are rasterised locally to bounded WebP data URLs, then stored once in the content-addressed blob directory using BLAKE3; note versions and events retain only `blob:<hash>` references. |

| **Editing** | Rich-text formatting (headings, bold, italic, underline, strike, highlight, quotes, alignment, lists, circular checklists with selectable marker styles, links, inline code), undo/redo, inline LaTeX equations rendered as MathML, and anchored comments with edit/delete. The tab label and breadcrumb follow the title. |
| **Saving** | Debounced autosave (800 ms), flush on close and when the window is hidden. A save with unchanged content writes nothing. Every real change is a new immutable version. |
| **Persistence** | `core.db` (SQLite, WAL, `synchronous=FULL`): append-only `events`, `items`, `item_versions`, forward-only migrations with a pre-migration snapshot. Immutable image blobs are stored separately under `workspace/blobs`; keep that directory with the database in backups. |
| **Workspace security** | On first run, a master passphrase protects a random 256-bit database key; SQLite pages and WAL are encrypted with the ChaCha20-Poly1305 (Sqleet) cipher. A separately wrapped Recovery Key can replace a forgotten passphrase without re-encrypting the database. The Settings tab manages English/Persian interface language, a high-contrast dark/light appearance preference, passphrase changes, Recovery Key rotation, inactivity locking, encrypted backups and verified restore. |
| **Privacy posture** | Renderer is sandboxed (`contextIsolation`, no Node, typed bridge only), strict CSP (`connect-src 'none'`), egress gateway with a default-deny policy and a local audit log, all permissions refused, downloads and renderer-created windows blocked. Renderer fetch/XHR traffic is denied; explicitly activated http, https, mailto and tel links are validated in Electron before being opened by the operating system. |


## Free page images

Drop one or more supported image files (PNG, JPEG, WebP, GIF or AVIF) from Windows Explorer onto any point inside `div.page`. Each dropped image is prepared locally as bounded WebP data and placed around the drop point while retaining its source aspect ratio.

Select an image to reveal four small white side grips and four white L-shaped corner grips. The left/right side grips change width only; the top/bottom grips change height only. Drag a corner grip to resize the frame proportionally. Drag the image itself to move it around the page. Double-click the image to enter crop mode: the frame stays in place, thirds guides appear, and dragging pans the image inside the frame (a small zoom is added automatically when needed to make both axes movable). Use the mouse wheel to zoom while cropping, double-click again or press Escape to leave crop mode. Delete/Backspace removes the selected image.

Position, dimensions and crop state are part of the note's immutable version and are restored on restart. Existing notes that still contain a legacy horizontal or vertical banner are migrated to an ordinary page image the first time the note is opened and saved; no image is discarded.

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
screenshot px**. All sizes were measured from the image (bounding boxes, colours)
and the result was compared with it pixel by pixel.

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
sidebar toggles, search, tab list, back and
forward, Add Icon, the property chips and toggle, New Property, the more-options
and new-note buttons, and the three bottom-left rail buttons.
The Calendar and Canvas tabs have no content designed, so switching to them
does not change the note editor content.

The following are deliberately deferred until their designs and data models are ready:

* Folders, properties, tags (their labels in the design are display-only values in
  `src/renderer/design.ts`), search/FTS, derived data, local models, import/export,
  sync, packaging/signing/updates.

## Security

Workspace encryption uses a random 256-bit database key. The master passphrase and the
192-bit Recovery Key independently wrap that database key with AES-256-GCM; password
wrapping keys are derived with scrypt. The Recovery Key is displayed during first-run
setup and is not stored in plaintext. Keep it outside this device. If both the master
passphrase and Recovery Key are lost, the encrypted database cannot be recovered.

## Decisions worth knowing

* **First-run content** is the design's note (`electron/main/seed.ts`), so a fresh
  install opens on the designed screen. It is ordinary user data.
* **Editor schema** is only what the design shows (paragraph, bold, rule). Headings,
  lists, links, etc. are added with their designs. Spellcheck is off (the design has no
  red underlines).
* **Empty title:** the tab and breadcrumb fall back to "Untitled".
* **Window:** native OS frame; the design is the client area (1280 × 800).
* **Core runs in the Electron main process** behind the ports, so it can move to its own
  process later without touching the domain.
* **Versions:** Electron 45 (current stable; the report names 44 as of Aug 2026).
  `lucide-react` is pinned to 1.82.0, because the newest release was under the
  supply-chain minimum age.
