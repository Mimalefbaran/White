import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fold, isUuidV7 } from "@kos/domain";
import { fakeClock, openReplica } from "./test-helpers.js";

const input = {
  title: "Design review",
  startsAt: "2026-03-05T10:00:00.000Z",
  endsAt: "2026-03-05T11:00:00.000Z",
  category: "work" as const,
  description: "Review the calendar interaction states.",
  allDay: false,
};

describe("CalendarService", () => {
  it("creates, updates and tombstones calendar events in the append-only log", () => {
    const { core, storage } = openReplica();
    const created = core.calendar.createEvent(input);
    expect(isUuidV7(created.id)).toBe(true);
    expect(created.workspaceId).toBe(core.workspaceId);
    expect(core.calendar.listEvents()).toEqual([created]);
    expect(created.kind).toBe("event");
    expect(created.borderStyle).toBe("solid");
    expect(storage.readEvents(0).map((event) => event.type)).toEqual(["calendar.event_created"]);

    const unchanged = core.calendar.updateEvent(created.id, input);
    expect(unchanged.changed).toBe(false);
    expect(storage.readEvents(0)).toHaveLength(1);

    const updated = core.calendar.updateEvent(created.id, {
      ...input,
      title: "Updated review",
      borderStyle: "dashed",
      repeat: "weekly",
      alert: "15m",
      tags: ["planning", "release"],
      flagged: true,
      priority: "high",
      location: "Studio 4",
      reminderAt: "2026-03-05T09:45:00.000Z",
    });
    expect(updated.changed).toBe(true);
    expect(updated.event).toMatchObject({
      title: "Updated review",
      borderStyle: "dashed",
      repeat: "weekly",
      alert: "15m",
      tags: ["planning", "release"],
      flagged: true,
      priority: "high",
      location: "Studio 4",
      reminderAt: "2026-03-05T09:45:00.000Z",
    });
    expect(storage.readEvents(0).map((event) => event.type)).toEqual(["calendar.event_created", "calendar.event_updated"]);

    core.calendar.deleteEvent(created.id);
    expect(core.calendar.getEvent(created.id)).toBeUndefined();
    expect(core.calendar.listEvents()).toEqual([]);
    expect(storage.readEvents(0).map((event) => event.type)).toEqual([
      "calendar.event_created", "calendar.event_updated", "calendar.event_deleted",
    ]);
  });

  it("creates and updates Frame time blocks as a distinct calendar item kind", () => {
    const { core, storage } = openReplica();
    const created = core.calendar.createEvent({ ...input, kind: "frame" });
    expect(created).toMatchObject({ kind: "frame", title: input.title });
    const updated = core.calendar.updateEvent(created.id, { ...input, kind: "frame", title: "Deep work" });
    expect(updated.event).toMatchObject({ kind: "frame", title: "Deep work" });
    expect(storage.readEvents(0).filter((event) => event.type === "calendar.event_created" || event.type === "calendar.event_updated").every((event) => event.schemaVersion === 4)).toBe(true);
  });

  it("validates date ranges, titles, categories and missing events", () => {
    const { core } = openReplica();
    expect(() => core.calendar.createEvent({ ...input, title: " " })).toThrow(/title/);
    expect(() => core.calendar.createEvent({ ...input, endsAt: input.startsAt })).toThrow(/after its start/);
    expect(() => core.calendar.createEvent({ ...input, category: "other" as unknown as "work" })).toThrow(/category/);
    expect(() => core.calendar.createEvent({ ...input, repeat: "hourly" as never })).toThrow(/repeat/);
    expect(() => core.calendar.createEvent({ ...input, borderStyle: "double" as never })).toThrow(/border style/);
    expect(() => core.calendar.createEvent({ ...input, tags: ["x".repeat(41)] })).toThrow(/tags/);
    expect(() => core.calendar.createEvent({ ...input, reminderAt: "not-a-date" })).toThrow(/reminder/);
    expect(() => core.calendar.updateEvent("01900000-0000-7000-8000-000000000001", input)).toThrow(/not found/);
    expect(() => core.calendar.deleteEvent("01900000-0000-7000-8000-000000000001")).toThrow(/not found/);
  });

  it("filters overlapping events by range and reconstructs state from the event log", () => {
    const { core, storage } = openReplica();
    const a = core.calendar.createEvent(input);
    core.calendar.createEvent({ ...input, title: "Later", startsAt: "2026-03-06T10:00:00.000Z", endsAt: "2026-03-06T11:00:00.000Z" });
    expect(core.calendar.listEvents("2026-03-05T10:30:00.000Z", "2026-03-05T12:00:00.000Z").map((event) => event.id)).toEqual([a.id]);
    expect(fold(storage.readEvents(0)).calendarEvents[a.id]?.title).toBe(a.title);
  });

  it("replicates calendar create, update and delete events between workspaces replicas", () => {
    const source = openReplica();
    const receiver = openReplica({ joinWorkspaceId: source.core.workspaceId });
    const created = source.core.calendar.createEvent(input);
    receiver.core.replication.applyRemote(source.core.replication.exportEvents());
    expect(receiver.core.calendar.getEvent(created.id)?.title).toBe(input.title);

    source.core.calendar.updateEvent(created.id, { ...input, title: "Synced update" });
    receiver.core.replication.applyRemote(source.core.replication.exportEvents(1));
    expect(receiver.core.calendar.getEvent(created.id)?.title).toBe("Synced update");

    source.core.calendar.deleteEvent(created.id);
    receiver.core.replication.applyRemote(source.core.replication.exportEvents(2));
    expect(receiver.core.calendar.getEvent(created.id)).toBeUndefined();
  });

  it("survives an application restart without losing events", () => {
    const dir = mkdtempSync(join(tmpdir(), "kos-calendar-restart-"));
    try {
      const path = join(dir, "core.db");
      const first = openReplica({ path, snapshotDir: dir, clock: fakeClock() });
      const created = first.core.calendar.createEvent({
        ...input, borderStyle: "dashed", repeat: "monthly", alert: "1h", tags: ["review"],
        flagged: true, priority: "medium", location: "Meeting room",
        reminderAt: "2026-03-05T09:00:00.000Z",
      });
      first.storage.close();

      const second = openReplica({ path, snapshotDir: dir, clock: fakeClock() });
      expect(second.core.calendar.getEvent(created.id)).toMatchObject({
        id: created.id, title: input.title, category: input.category, borderStyle: "dashed",
        repeat: "monthly", alert: "1h", tags: ["review"], flagged: true,
        priority: "medium", location: "Meeting room", reminderAt: "2026-03-05T09:00:00.000Z",
      });
      second.core.calendar.updateEvent(created.id, { ...input, title: "Persisted edit" });
      second.storage.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
