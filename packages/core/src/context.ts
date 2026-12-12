import type { HlcClock } from "@kos/domain";
import type { IdPort, StoragePort } from "@kos/ports";

export interface ServiceContext {
  storage: StoragePort;
  ids: IdPort;
  hlc: HlcClock;
  workspaceId: string;
  deviceId: string;
}
