/**
 * PolicyPort: the single decision point for network egress.
 * Day-One Contract #9: default is deny, every request is audit-logged.
 */
export type EgressPurpose =
  | "renderer"
  | "update-check"
  | "model-download"
  | "diagnostics"
  | "cloud-ai";

export interface EgressRequest {
  url: string;
  purpose: EgressPurpose;
}

export interface EgressDecision {
  allow: boolean;
  reason: string;
}

export interface PolicyPort {
  decideEgress(request: EgressRequest): EgressDecision;
}
