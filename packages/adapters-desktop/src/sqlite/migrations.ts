/**
 * Forward-only migrations for core.db (Day-One Contract #6).
 * The schema version lives in `PRAGMA user_version`.
 *
 * Rules:
 *  - a migration is never edited after release; add a new one;
 *  - before migrating a database that already holds data, a snapshot is taken
 *    (VACUUM INTO), so a failed or regretted migration can be rolled back by
 *    restoring the snapshot (there are no down-migrations);
 *  - a database newer than this build is refused, never downgraded.
 */
export interface Migration {
  version: number;
  description: string;
  up: string;
}

export const CORE_DB_MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    description: "meta, event log, items, item versions (source of truth)",
    up: `
      CREATE TABLE meta (
        key   TEXT PRIMARY KEY,
        value TEXT NOT NULL
      ) STRICT;

      -- Append-only log of source (S) and decision (D) mutations.
      CREATE TABLE events (
        seq            INTEGER PRIMARY KEY AUTOINCREMENT,
        event_id       TEXT NOT NULL UNIQUE,
        workspace_id   TEXT NOT NULL,
        device_id      TEXT NOT NULL,
        hlc            TEXT NOT NULL,
        actor          TEXT NOT NULL,
        type           TEXT NOT NULL,
        schema_version INTEGER NOT NULL,
        payload        BLOB NOT NULL
      ) STRICT;
      CREATE INDEX events_hlc ON events (hlc);

      CREATE TABLE items (
        id              TEXT PRIMARY KEY,               -- UUIDv7
        workspace_id    TEXT NOT NULL,
        kind            TEXT NOT NULL CHECK (kind IN ('note', 'file', 'clip')),
        head_version_id TEXT NOT NULL,
        created_hlc     TEXT NOT NULL,
        deleted_hlc     TEXT,                           -- tombstone
        UNIQUE (workspace_id, id),
        FOREIGN KEY (head_version_id) REFERENCES item_versions (id) DEFERRABLE INITIALLY DEFERRED
      ) STRICT;

      CREATE TABLE item_versions (
        id                TEXT PRIMARY KEY,             -- UUIDv7
        item_id           TEXT NOT NULL,
        workspace_id      TEXT NOT NULL,
        content_hash      TEXT NOT NULL,                -- BLAKE3 of canonical content
        body_ref          TEXT NOT NULL,                -- inline JSON ("{...}") or "blob:<hash>"
        author_device_id  TEXT NOT NULL,
        hlc               TEXT NOT NULL,
        parent_version_id TEXT REFERENCES item_versions (id) DEFERRABLE INITIALLY DEFERRED,
        -- A reference can never cross workspaces (cloud-first §7.1).
        FOREIGN KEY (workspace_id, item_id) REFERENCES items (workspace_id, id) DEFERRABLE INITIALLY DEFERRED
      ) STRICT;
      CREATE INDEX item_versions_item ON item_versions (item_id, hlc);

      -- Day-One Contract #2: source is append-only.
      CREATE TRIGGER events_no_update BEFORE UPDATE ON events
        BEGIN SELECT RAISE(ABORT, 'events is append-only'); END;
      CREATE TRIGGER events_no_delete BEFORE DELETE ON events
        BEGIN SELECT RAISE(ABORT, 'events is append-only'); END;
      CREATE TRIGGER item_versions_no_update BEFORE UPDATE ON item_versions
        BEGIN SELECT RAISE(ABORT, 'item_versions is append-only'); END;
      CREATE TRIGGER item_versions_no_delete BEFORE DELETE ON item_versions
        BEGIN SELECT RAISE(ABORT, 'item_versions is append-only'); END;
      CREATE TRIGGER items_no_delete BEFORE DELETE ON items
        BEGIN SELECT RAISE(ABORT, 'items are tombstoned, never deleted'); END;
      CREATE TRIGGER items_identity_immutable BEFORE UPDATE OF id, workspace_id, kind, created_hlc ON items
        BEGIN SELECT RAISE(ABORT, 'item identity is immutable'); END;
    `,
  },
  {
    version: 2,
    description: "track the latest item lifecycle decision for deterministic delete/restore replay",
    up: `
      ALTER TABLE items ADD COLUMN lifecycle_hlc TEXT NOT NULL DEFAULT '';
      UPDATE items SET lifecycle_hlc = created_hlc WHERE lifecycle_hlc = '';
    `,
  },
  {
    version: 3,
    description: "persist remote events while causal item or version prerequisites are unavailable",
    up: `
      CREATE TABLE pending_remote_events (
        event_id       TEXT PRIMARY KEY,
        workspace_id   TEXT NOT NULL,
        device_id      TEXT NOT NULL,
        hlc            TEXT NOT NULL,
        actor          TEXT NOT NULL,
        type           TEXT NOT NULL,
        schema_version INTEGER NOT NULL,
        payload        BLOB NOT NULL
      ) STRICT;
      CREATE INDEX pending_remote_events_order
        ON pending_remote_events (hlc, event_id);
    `,
  },
  {
    version: 4,
    description: "retain permanently unprojectable remote events outside the retryable inbox",
    up: `
      CREATE TABLE rejected_remote_events (
        event_id        TEXT PRIMARY KEY,
        workspace_id    TEXT NOT NULL,
        device_id       TEXT NOT NULL,
        hlc             TEXT NOT NULL,
        actor           TEXT NOT NULL,
        type            TEXT NOT NULL,
        schema_version  INTEGER NOT NULL,
        payload         BLOB NOT NULL,
        rejection_reason TEXT NOT NULL CHECK (length(rejection_reason) BETWEEN 1 AND 512),
        rejected_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      ) STRICT;
      CREATE INDEX rejected_remote_events_order
        ON rejected_remote_events (rejected_at, event_id);
    `,
  },
  {
    version: 5,
    description: "record immutable operator review receipts for quarantined remote events",
    up: `
      CREATE TABLE rejected_remote_event_reviews (
        event_id               TEXT PRIMARY KEY REFERENCES rejected_remote_events (event_id) ON DELETE RESTRICT,
        reviewed_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        reviewed_by_device_id  TEXT NOT NULL CHECK (length(trim(reviewed_by_device_id)) BETWEEN 1 AND 128),
        review_note            TEXT CHECK (review_note IS NULL OR length(trim(review_note)) BETWEEN 1 AND 512)
      ) STRICT;

      CREATE TRIGGER rejected_remote_event_reviews_no_update
        BEFORE UPDATE ON rejected_remote_event_reviews
        BEGIN SELECT RAISE(ABORT, 'rejected event reviews are append-only'); END;

      CREATE TRIGGER rejected_remote_event_reviews_no_delete
        BEFORE DELETE ON rejected_remote_event_reviews
        BEGIN SELECT RAISE(ABORT, 'rejected event reviews are append-only'); END;
    `,
  },
  {
    version: 6,
    description: "index append-only corrective versions for quarantined remote events",
    up: `
      CREATE TABLE recovered_remote_events (
        source_rejected_event_id TEXT NOT NULL,
        recovery_event_id        TEXT PRIMARY KEY REFERENCES events (event_id) ON DELETE RESTRICT,
        item_id                  TEXT NOT NULL,
        source_version_id        TEXT NOT NULL,
        version_id               TEXT NOT NULL UNIQUE,
        parent_version_id        TEXT NOT NULL,
        hlc                      TEXT NOT NULL
      ) STRICT;

      CREATE TRIGGER recovered_remote_events_no_update
        BEFORE UPDATE ON recovered_remote_events
        BEGIN SELECT RAISE(ABORT, 'recovered remote event projections are append-only'); END;

      CREATE TRIGGER recovered_remote_events_no_delete
        BEFORE DELETE ON recovered_remote_events
        BEGIN SELECT RAISE(ABORT, 'recovered remote event projections are append-only'); END;

      CREATE INDEX recovered_remote_events_item
        ON recovered_remote_events (item_id, hlc);

      CREATE INDEX recovered_remote_events_source
        ON recovered_remote_events (source_rejected_event_id, hlc, recovery_event_id);
    `,
  },
  {
    version: 7,
    description: "link corrective versions to the recovery branch they explicitly resolve",
    up: `
      ALTER TABLE recovered_remote_events
        ADD COLUMN resolves_recovery_event_id TEXT
        REFERENCES recovered_remote_events (recovery_event_id) ON DELETE RESTRICT;

      CREATE INDEX recovered_remote_events_resolutions
        ON recovered_remote_events (resolves_recovery_event_id, hlc);
    `,
  },
  {
    version: 8,
    description: "retain immutable operator notes on reconciliation versions",
    up: `
      ALTER TABLE recovered_remote_events
        ADD COLUMN resolution_note TEXT
        CHECK (resolution_note IS NULL OR length(trim(resolution_note)) BETWEEN 1 AND 512);
    `,
  },
  {
    version: 9,
    description: "rebuildable local full-text index for current live note heads",
    up: "CREATE VIRTUAL TABLE note_search USING fts5(item_id UNINDEXED, version_id UNINDEXED, updated_hlc UNINDEXED, display_title UNINDEXED, title, keywords, body, tokenize='unicode61 remove_diacritics 2');",
  },
  {
    version: 10,
    description: "keep recent local search queries inside the workspace database",
    up: `
      CREATE TABLE search_history (
        position         INTEGER PRIMARY KEY CHECK (position BETWEEN 0 AND 9),
        query            TEXT NOT NULL CHECK (length(trim(query)) BETWEEN 1 AND 200),
        normalized_query TEXT NOT NULL UNIQUE CHECK (length(trim(normalized_query)) BETWEEN 1 AND 200)
      ) STRICT;
    `,
  },
];

export const LATEST_CORE_DB_VERSION = CORE_DB_MIGRATIONS[CORE_DB_MIGRATIONS.length - 1]!.version;
