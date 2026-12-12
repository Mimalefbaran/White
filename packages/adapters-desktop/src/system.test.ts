import { describe, expect, it } from "vitest";
import { isUuidV7 } from "@kos/domain";
import { AllowlistPolicy, createSystemIdPort, denyAllPolicy, systemClock } from "./system.js";

describe("system adapters", () => {
  it("issues valid, strictly increasing UUIDv7 ids", () => {
    const ids = createSystemIdPort();
    let prev = ids.newId();
    expect(isUuidV7(prev)).toBe(true);
    for (let i = 0; i < 5000; i++) {
      const n = ids.newId();
      expect(n > prev).toBe(true);
      prev = n;
    }
  });

  it("reads the wall clock", () => {
    expect(Math.abs(systemClock.nowMs() - Date.now())).toBeLessThan(50);
  });
});

describe("egress policy (Day-One Contract #9)", () => {
  it("denies everything by default", () => {
    for (const purpose of ["renderer", "update-check", "model-download", "diagnostics", "cloud-ai"] as const) {
      expect(denyAllPolicy.decideEgress({ url: "https://example.com/x", purpose }).allow).toBe(false);
    }
    expect(denyAllPolicy.decideEgress({ url: "not a url", purpose: "renderer" }).allow).toBe(false);
  });

  it("allows only an exact origin for the exact purpose", () => {
    const p = new AllowlistPolicy([{ purpose: "renderer", origin: "http://localhost:5173" }]);
    expect(p.decideEgress({ url: "http://localhost:5173/src/main.tsx", purpose: "renderer" }).allow).toBe(true);
    expect(p.decideEgress({ url: "http://localhost:5174/", purpose: "renderer" }).allow).toBe(false);
    expect(p.decideEgress({ url: "http://localhost:5173/", purpose: "cloud-ai" }).allow).toBe(false);
    expect(p.decideEgress({ url: "https://localhost:5173/", purpose: "renderer" }).allow).toBe(false);
  });
});
