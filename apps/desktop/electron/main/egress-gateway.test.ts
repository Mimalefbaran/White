import { describe, expect, it } from "vitest";
import type { Session } from "electron";
import { AllowlistPolicy, denyAllPolicy } from "@kos/adapters-desktop";
import { installBrowserEgressGateway, installEgressGateway, type AuditEntry } from "./egress-gateway";

type Handler = (details: { url: string }, cb: (r: { cancel?: boolean }) => void) => void;

function fakeSession() {
  const s = {
    onBeforeRequest: undefined as Handler | undefined,
    permissionRequest: undefined as ((...a: unknown[]) => void) | undefined,
    permissionCheck: undefined as (() => boolean) | undefined,
    listeners: {} as Record<string, (e: { preventDefault(): void }) => void>,
  };
  const session = {
    webRequest: { onBeforeRequest: (h: Handler) => { s.onBeforeRequest = h; } },
    setPermissionRequestHandler: (h: (...a: unknown[]) => void) => { s.permissionRequest = h; },
    setPermissionCheckHandler: (h: () => boolean) => { s.permissionCheck = h; },
    on: (name: string, h: (e: { preventDefault(): void }) => void) => { s.listeners[name] = h; },
  } as unknown as Session;
  return { s, session };
}

const request = (s: ReturnType<typeof fakeSession>["s"], url: string) =>
  new Promise<{ cancel?: boolean }>((resolve) => s.onBeforeRequest!({ url }, resolve));

describe("egress gateway (Day-One Contract #9)", () => {
  it("lets local schemes through without involving the network policy", async () => {
    const { s, session } = fakeSession();
    const audit: AuditEntry[] = [];
    installEgressGateway(session, denyAllPolicy, { record: (e) => audit.push(e) });
    for (const url of ["file:///app/index.html", "data:text/plain,x", "blob:null/abc", "devtools://devtools/x"]) {
      expect(await request(s, url)).toEqual({});
    }
    expect(audit).toHaveLength(0);
  });

  it("blocks and audit-logs everything else by default, recording only scheme and host", async () => {
    const { s, session } = fakeSession();
    const audit: AuditEntry[] = [];
    installEgressGateway(session, denyAllPolicy, { record: (e) => audit.push(e) });
    expect(await request(s, "https://example.com/secret/path?token=abc")).toEqual({ cancel: true });
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ scheme: "https", host: "example.com", allowed: false });
    expect(JSON.stringify(audit[0])).not.toContain("secret");
    expect(JSON.stringify(audit[0])).not.toContain("token");
  });

  it("allows an explicitly allowlisted origin and logs it", async () => {
    const { s, session } = fakeSession();
    const audit: AuditEntry[] = [];
    const policy = new AllowlistPolicy([{ purpose: "renderer", origin: "http://localhost:5173" }]);
    installEgressGateway(session, policy, { record: (e) => audit.push(e) });
    expect(await request(s, "http://localhost:5173/src/main.tsx")).toEqual({ cancel: false });
    expect(await request(s, "http://localhost:9999/")).toEqual({ cancel: true });
    expect(audit.map((a) => a.allowed)).toEqual([true, false]);
  });

  it("cancels unparseable URLs", async () => {
    const { s, session } = fakeSession();
    installEgressGateway(session, denyAllPolicy, { record: () => undefined });
    expect(await request(s, "not a url")).toEqual({ cancel: true });
  });

  it("refuses every permission and blocks downloads", () => {
    const { s, session } = fakeSession();
    installEgressGateway(session, denyAllPolicy, { record: () => undefined });
    let answer: unknown = "unset";
    s.permissionRequest!({}, "geolocation", (granted: boolean) => { answer = granted; });
    expect(answer).toBe(false);
    expect(s.permissionCheck!()).toBe(false);
    let prevented = false;
    s.listeners["will-download"]!({ preventDefault: () => { prevented = true; } });
    expect(prevented).toBe(true);
  });
});


describe("isolated browser egress gateway", () => {
  it("allows HTTP(S), local page data and blobs, but rejects other protocols", async () => {
    const { s, session } = fakeSession();
    const audit: AuditEntry[] = [];
    installBrowserEgressGateway(session, { record: (entry) => audit.push(entry) });

    expect(await request(s, "https://example.com/page")).toEqual({ cancel: false });
    expect(await request(s, "http://example.com/image.png")).toEqual({ cancel: false });
    expect(await request(s, "wss://example.com/socket")).toEqual({ cancel: false });
    expect(await request(s, "ws://example.com/socket")).toEqual({ cancel: false });
    expect(await request(s, "data:image/svg+xml,<svg/>")).toEqual({});
    expect(await request(s, "blob:https://example.com/id")).toEqual({});
    expect(await request(s, "file:///etc/passwd")).toEqual({ cancel: true });
    expect(await request(s, "javascript:alert(1)")).toEqual({ cancel: true });
    expect(audit.map((entry) => entry.allowed)).toEqual([true, true, true, true, false, false]);
  });
});
