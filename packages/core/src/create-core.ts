import { createHlcClock, type HlcClock } from "@kos/domain";
import type { ClockPort, IdPort, SearchIndexPort, StoragePort } from "@kos/ports";
import { CaptureService } from "./capture-service.js";
import { ReplicationService } from "./replication-service.js";
import { SearchService } from "./search-service.js";

export interface CoreDeps {
  storage: StoragePort;
  searchIndex: SearchIndexPort;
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
  replication: ReplicationService;
  search: SearchService;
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
  const ctx = { storage, searchIndex: deps.searchIndex, ids, hlc, workspaceId, deviceId };
  const search = new SearchService(ctx);
  search.rebuild();

  return {
    workspaceId,
    deviceId,
    capture: new CaptureService(ctx, search),
    replication: new ReplicationService(ctx, search),
    search,
  };
}
