import { appendFileSync } from "node:fs";
import type { Session } from "electron";
import type { PolicyPort } from "@kos/ports";

/**
 * Egress gateway (Day-One Contract #9): the only place in the app that decides
 * whether a request may leave the renderer, and it asks the PolicyPort.
 *
 *  - default is deny: the production policy allowlist is empty;
 *  - local schemes (file, data, blob, devtools) never leave the device;
 *  - every decision that went through the policy is audit-logged
 *    (scheme + host only, never paths or query strings, so the log itself
 *    holds no content);
 *  - permissions (camera, mic, geolocation, notifications...) are refused and
 *    downloads are blocked.
 */
const LOCAL_PROTOCOLS = new Set(["file:", "data:", "blob:", "devtools:"]);
const BROWSER_LOCAL_PROTOCOLS = new Set(["data:", "blob:"]);

export interface AuditEntry {
  at: string;
  scheme: string;
  host: string;
  allowed: boolean;
  reason: string;
}

export interface AuditSink {
  record(entry: AuditEntry): void;
}

export function fileAuditSink(path: string): AuditSink {
  return {
    record(entry) {
      try {
        appendFileSync(path, JSON.stringify(entry) + "\n", "utf8");
      } catch {
        // Auditing must never break the app; a failed write is not a reason to allow egress.
      }
    },
  };
}

export function installEgressGateway(ses: Session, policy: PolicyPort, audit: AuditSink): void {
  ses.webRequest.onBeforeRequest((details, callback) => {
    let url: URL;
    try {
      url = new URL(details.url);
    } catch {
      callback({ cancel: true });
      return;
    }
    if (LOCAL_PROTOCOLS.has(url.protocol)) {
      callback({});
      return;
    }
    const decision = policy.decideEgress({ url: details.url, purpose: "renderer" });
    audit.record({
      at: new Date().toISOString(),
      scheme: url.protocol.replace(":", ""),
      host: url.host,
      allowed: decision.allow,
      reason: decision.reason,
    });
    callback({ cancel: !decision.allow });
  });

  ses.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on("will-download", (event) => event.preventDefault());
}


/**
 * The optional web browser uses a separate session. It may request HTTP(S)
 * resources, while non-web protocols, permissions and downloads remain blocked.
 * The main app renderer keeps using the default-deny gateway above.
 */
export function installBrowserEgressGateway(ses: Session, audit: AuditSink): void {
  ses.webRequest.onBeforeRequest((details, callback) => {
    let url: URL;
    try {
      url = new URL(details.url);
    } catch {
      callback({ cancel: true });
      return;
    }

    if (BROWSER_LOCAL_PROTOCOLS.has(url.protocol)) {
      callback({});
      return;
    }

    const allowed = ["http:", "https:", "ws:", "wss:"].includes(url.protocol);
    audit.record({
      at: new Date().toISOString(),
      scheme: url.protocol.replace(":", ""),
      host: url.host,
      allowed,
      reason: allowed ? "browser-web" : "browser-protocol-denied",
    });
    callback({ cancel: !allowed });
  });

  ses.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on("will-download", (event) => event.preventDefault());
}
