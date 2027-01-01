import type { HlcClock } from "@kos/domain";
import type { IdPort, SearchIndexPort, StoragePort } from "@kos/ports";

export interface ServiceContext {
  storage: StoragePort;
  searchIndex: SearchIndexPort;
  ids: IdPort;
  hlc: HlcClock;
  workspaceId: string;
  deviceId: string;
}
