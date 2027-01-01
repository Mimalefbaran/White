import "@fontsource-variable/inter";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/app.css";
import "./styles/fullscreen-search.css";
import "./styles/search.css";
import "./styles/new-tab.css";
import "./styles/note.css";
import "./styles/split-view.css";
import "./styles/custom-scrollbars.css";
import "./styles/security.css";
import "./styles/security-settings.css";
import { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { SecurityGate } from "./components/SecurityGate";

function Root() {
  const [unlocked, setUnlocked] = useState<boolean | null>(null);
  const [workspaceRevision, setWorkspaceRevision] = useState(0);
  const onUnlocked = useCallback(() => setUnlocked(true), []);

  useEffect(() => {
    let cancelled = false;
    const unsubscribeLocked = window.kos.security.onLocked(() => setUnlocked(false));
    const unsubscribeReload = window.kos.security.onWorkspaceReload(() => {
      setWorkspaceRevision((revision) => revision + 1);
    });

    // Resolve the workspace mode before mounting the security gate. A fresh or
    // legacy plaintext workspace opens directly into its note without briefly
    // showing a passphrase setup screen.
    window.kos.security.getStatus()
      .then((status) => {
        if (cancelled) return;
        if (status.state === "unprotected") {
          return window.kos.security.continueWithoutPassphrase()
            .then(() => {
              if (!cancelled) setUnlocked(true);
            });
        }
        if (!cancelled) setUnlocked(status.state === "unlocked");
      })
      .catch((error: unknown) => {
        console.error("[security] Could not initialize the workspace:", error);
        if (!cancelled) setUnlocked(false);
      });

    return () => {
      cancelled = true;
      unsubscribeLocked();
      unsubscribeReload();
    };
  }, []);

  if (unlocked === null) return null;
  return unlocked
    ? <App key={workspaceRevision} />
    : <SecurityGate onUnlocked={onUnlocked} />;
}

const savedTheme = window.localStorage.getItem("kos-theme");
document.documentElement.dataset.theme = savedTheme === "light" ? "light" : "dark";

type AccessibilityFont = "inter" | "system" | "arial";
const fontFamilies: Record<AccessibilityFont, string> = {
  inter: '"Inter Variable", "Inter", system-ui, -apple-system, "Segoe UI", sans-serif',
  system: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  arial: 'Arial, "Helvetica Neue", sans-serif',
};
const defaultAccessibility = {
  interfaceFont: "inter" as AccessibilityFont,
  fontSize: 16,
  highContrast: false,
  underlineLinks: true,
  reduceMotion: false,
};
let savedAccessibility = defaultAccessibility;
try {
  const raw = window.localStorage.getItem("kos-accessibility");
  const value: unknown = raw ? JSON.parse(raw) : null;
  if (value && typeof value === "object") {
    const candidate = value as Record<string, unknown>;
    savedAccessibility = {
      interfaceFont: candidate.interfaceFont === "system" || candidate.interfaceFont === "arial"
        ? candidate.interfaceFont
        : "inter",
      fontSize: typeof candidate.fontSize === "number" && Number.isFinite(candidate.fontSize)
        ? Math.min(22, Math.max(14, Math.round(candidate.fontSize)))
        : 16,
      highContrast: candidate.highContrast === true,
      underlineLinks: candidate.underlineLinks !== false,
      reduceMotion: candidate.reduceMotion === true,
    };
  }
} catch {
  // Ignore malformed local preferences and fall back to safe defaults.
}
const root = document.documentElement;
root.dataset.highContrast = String(savedAccessibility.highContrast);
root.dataset.underlineLinks = String(savedAccessibility.underlineLinks);
root.dataset.reducedMotion = String(savedAccessibility.reduceMotion);
root.dataset.interfaceFont = savedAccessibility.interfaceFont;
root.style.setProperty("--font", fontFamilies[savedAccessibility.interfaceFont]);
root.style.setProperty("--reading-font-size", `${savedAccessibility.fontSize}px`);

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
