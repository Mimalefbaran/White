import { randomBytes } from "node:crypto";
import { createUuidV7Generator } from "@kos/domain";
import type {
  ClockPort,
  EgressDecision,
  EgressRequest,
  IdPort,
  PolicyPort,
} from "@kos/ports";

export const systemClock: ClockPort = { nowMs: () => Date.now() };

export function createSystemIdPort(clock: ClockPort = systemClock): IdPort {
  const gen = createUuidV7Generator({
    nowMs: () => clock.nowMs(),
    randomBytes: (n) => new Uint8Array(randomBytes(n)),
  });
  return { newId: gen };
}

export interface AllowRule {
  purpose: EgressRequest["purpose"];
  /** Exact origin, e.g. "http://localhost:5173". */
  origin: string;
}

/**
 * Egress policy with an allowlist. The production configuration is the empty
 * list, i.e. deny everything: "default is deny" (Day-One Contract #9).
 */
export class AllowlistPolicy implements PolicyPort {
  constructor(private readonly rules: readonly AllowRule[] = []) {}

  decideEgress(request: EgressRequest): EgressDecision {
    let origin: string;
    try {
      origin = new URL(request.url).origin;
    } catch {
      return { allow: false, reason: "unparseable URL" };
    }
    const hit = this.rules.find((r) => r.purpose === request.purpose && r.origin === origin);
    return hit
      ? { allow: true, reason: `allowlisted for ${request.purpose}` }
      : { allow: false, reason: "default-deny: destination is not allowlisted" };
  }
}

export const denyAllPolicy: PolicyPort = new AllowlistPolicy([]);
