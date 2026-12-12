import { createHlcClock, type HlcClock } from "@kos/domain";
import type { ClockPort, IdPort, StoragePort } from "@kos/ports";
import { CalendarService } from "./calendar-service.js";
import { CaptureService } from "./capture-service.js";
import { ReplicationService } from "./replication-service.js";

export interface CoreDeps {
  storage: StoragePort;
  clock: ClockPort;
  ids: IdPort;
  /**
   * Only for a replica joining an existing workspace (two-device substrate).
   * Ignored when the storage already knows its workspace.
   */
  joinWorkspaceId?: string;
}

export interface Core {
  workspaceId: string;
  deviceId: string;
  capture: CaptureService;
  calendar: CalendarService;
  replication: ReplicationService;
}

const META_WORKSPACE_ID = "workspace_id";
const META_DEVICE_ID = "device_id";

/**
 * Composition root of the application services.
 * First run: a workspace id and a device id are minted and persisted.
 * Nothing here knows about SQLite, Electron or the network (ports only).
 */
export function createCore(deps: CoreDeps): Core {
  const { storage, clock, ids } = deps;

  let workspaceId = storage.readMeta(META_WORKSPACE_ID);
  if (!workspaceId) {
    workspaceId = deps.joinWorkspaceId ?? ids.newId();
    storage.writeMeta(META_WORKSPACE_ID, workspaceId);
  }
  let deviceId = storage.readMeta(META_DEVICE_ID);
  if (!deviceId) {
    deviceId = ids.newId();
    storage.writeMeta(META_DEVICE_ID, deviceId);
  }

  const hlc: HlcClock = createHlcClock(deviceId, () => clock.nowMs(), storage.maxHlc());
  const ctx = { storage, ids, hlc, workspaceId, deviceId };

  return {
    workspaceId,
    deviceId,
    capture: new CaptureService(ctx),
    calendar: new CalendarService(ctx),
    replication: new ReplicationService(ctx),
  };
}
