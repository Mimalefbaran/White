import "@fontsource-variable/inter";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/app.css";
import "./styles/new-tab.css";
import "./styles/note.css";
import "./styles/custom-scrollbars.css";
import "./styles/security.css";
import "./styles/security-settings.css";
import { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { SecurityGate } from "./components/SecurityGate";

function Root() {
  const [unlocked, setUnlocked] = useState(false);
  const [workspaceRevision, setWorkspaceRevision] = useState(0);
  const onUnlocked = useCallback(() => setUnlocked(true), []);

  useEffect(() => {
    const unsubscribeLocked = window.kos.security.onLocked(() => setUnlocked(false));
    const unsubscribeReload = window.kos.security.onWorkspaceReload(() => {
      setWorkspaceRevision((revision) => revision + 1);
    });
    return () => {
      unsubscribeLocked();
      unsubscribeReload();
    };
  }, []);

  return unlocked
    ? <App key={workspaceRevision} />
    : <SecurityGate onUnlocked={onUnlocked} />;
}

const savedTheme = window.localStorage.getItem("kos-theme");
document.documentElement.dataset.theme = savedTheme === "light" ? "light" : "dark";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
