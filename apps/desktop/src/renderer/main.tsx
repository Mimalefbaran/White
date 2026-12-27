import "@fontsource-variable/inter";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/app.css";
import "./styles/fullscreen-search.css";
import "./styles/commands.css";
import "./styles/search.css";
import "./styles/note.css";
import "./styles/custom-scrollbars.css";
import "./styles/security.css";
import { StrictMode, useCallback, useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { SecurityGate } from "./components/SecurityGate";

function Root() {
  const [unlocked, setUnlocked] = useState(false);
  const onUnlocked = useCallback(() => setUnlocked(true), []);

  return unlocked ? <App /> : <SecurityGate onUnlocked={onUnlocked} />;
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
