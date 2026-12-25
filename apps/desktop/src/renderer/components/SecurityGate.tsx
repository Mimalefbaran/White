import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { SecurityStatus } from "../../shared/ipc";

type GateMode = "loading" | "setup" | "unlock" | "recovery" | "show-recovery" | "damaged";

interface SecurityGateProps {
  onUnlocked: () => void;
}

export function SecurityGate({ onUnlocked }: SecurityGateProps) {
  const [mode, setMode] = useState<GateMode>("loading");
  const [status, setStatus] = useState<SecurityStatus | null>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveryInput, setRecoveryInput] = useState("");
  const [recoveryKey, setRecoveryKey] = useState("");
  const [recoverySaved, setRecoverySaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.kos.security.getStatus()
      .then((nextStatus) => {
        if (cancelled) return;
        setStatus(nextStatus);
        if (nextStatus.state === "setup-required") setMode("setup");
        else if (nextStatus.state === "locked") setMode("unlock");
        else if (nextStatus.state === "unlocked") onUnlocked();
        else setMode("damaged");
      })
      .catch(() => {
        if (!cancelled) {
          setError("Security status could not be read. Check the workspace files and restart the app.");
          setMode("damaged");
        }
      });
    return () => { cancelled = true; };
  }, [onUnlocked]);

  const handleSetup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError("The passphrases do not match.");
      return;
    }
    setBusy(true);
    try {
      const result = await window.kos.security.setup(password);
      setRecoveryKey(result.recoveryKey);
      setRecoverySaved(false);
      setPassword("");
      setConfirmPassword("");
      setMode("show-recovery");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The workspace could not be secured.");
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await window.kos.security.unlock(password);
      setPassword("");
      onUnlocked();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The workspace could not be unlocked.");
    } finally {
      setBusy(false);
    }
  };

  const handleRecovery = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError("The new passphrases do not match.");
      return;
    }
    setBusy(true);
    try {
      await window.kos.security.recover(recoveryInput, password);
      setPassword("");
      setConfirmPassword("");
      setRecoveryInput("");
      onUnlocked();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The workspace could not be recovered.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="security-screen">
      <section className="security-panel" aria-labelledby="security-title">
        <header className="security-brand" aria-label="White">
          <div className="security-mark" aria-hidden="true">W</div>
          <span className="security-brand__name">WHITE</span>
        </header>

        <section className="security-card">
          <div className="security-card__heading">
            {mode === "loading" && (
              <>
                <h1 id="security-title">Preparing your workspace</h1>
                <p className="security-description">Checking the local security state…</p>
              </>
            )}

            {mode === "setup" && (
              <>
                <h1 id="security-title">A private space, protected.</h1>
                <p className="security-description">
                  Set a master passphrase to encrypt your workspace. Your notes remain on this device.
                </p>
              </>
            )}

            {mode === "show-recovery" && (
              <>
                <h1 id="security-title">Keep a key to get back in.</h1>
                <p className="security-description">
                  Your Recovery Key is the independent way to restore access if your passphrase is forgotten. It is shown only once.
                </p>
              </>
            )}

            {mode === "unlock" && (
              <>
                <h1 id="security-title">Welcome back.</h1>
                <p className="security-description">Unlock your encrypted workspace to continue where you left off.</p>
              </>
            )}

            {mode === "recovery" && (
              <>
                <h1 id="security-title">Recover your workspace.</h1>
                <p className="security-description">
                  Use the Recovery Key saved during setup, then choose a new master passphrase.
                </p>
              </>
            )}

            {mode === "damaged" && (
              <>
                <h1 id="security-title">Your workspace needs attention.</h1>
                <p className="security-description">
                  White could not validate the security metadata or find the encrypted database. Restore both the workspace database and its security metadata from a matching backup. Do not delete either file.
                </p>
              </>
            )}
          </div>

          {mode === "setup" && (
            <>
              {status?.hasExistingWorkspace && (
                <div className="security-notice">
                  <span className="security-notice__marker" aria-hidden="true">i</span>
                  <p>An existing workspace was found. Its notes and history will be preserved and encrypted in place.</p>
                </div>
              )}
              <form className="security-form" onSubmit={(event) => void handleSetup(event)}>
                <label htmlFor="security-password">Master passphrase</label>
                <input
                  id="security-password"
                  data-testid="security-password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={1024}
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="At least 12 characters"
                />
                <label htmlFor="security-confirm-password">Confirm passphrase</label>
                <input
                  id="security-confirm-password"
                  name="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={1024}
                  required
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  placeholder="Enter it again"
                />
                <p className="security-hint">Your passphrase is never stored. It unlocks a random database key protected by authenticated encryption.</p>
                <button className="security-primary" data-testid="security-create" type="submit" disabled={busy}>
                  {busy ? "Securing workspace…" : "Create secure workspace"}
                </button>
              </form>
            </>
          )}

          {mode === "show-recovery" && (
            <>
              <div className="security-recovery-key__label">YOUR RECOVERY KEY</div>
              <div className="security-recovery-key" data-testid="security-recovery-key" aria-label="Recovery Key">
                {recoveryKey}
              </div>
              <div className="security-notice security-notice--warning">
                <span className="security-notice__marker" aria-hidden="true">!</span>
                <p>Store this key outside your device, preferably in a trusted password manager. Anyone with it can recover your workspace.</p>
              </div>
              <label className="security-confirm-saved">
                <input
                  type="checkbox"
                  data-testid="security-recovery-saved"
                  checked={recoverySaved}
                  onChange={(event) => setRecoverySaved(event.target.checked)}
                />
                <span>I have safely saved my Recovery Key.</span>
              </label>
              <button
                className="security-primary"
                data-testid="security-continue"
                type="button"
                disabled={!recoverySaved}
                onClick={onUnlocked}
              >
                Continue to workspace <span aria-hidden="true">→</span>
              </button>
            </>
          )}

          {mode === "unlock" && (
            <>
              <form className="security-form" onSubmit={(event) => void handleUnlock(event)}>
                <label htmlFor="security-password">Master passphrase</label>
                <input
                  id="security-password"
                  data-testid="security-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  maxLength={1024}
                  required
                  autoFocus
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Your master passphrase"
                />
                <button className="security-primary" type="submit" disabled={busy}>
                  {busy ? "Unlocking…" : "Unlock workspace"} <span aria-hidden="true">→</span>
                </button>
              </form>
              <button className="security-link" type="button" onClick={() => { setError(null); setPassword(""); setMode("recovery"); }}>
                Forgot your passphrase? <span>Use Recovery Key</span>
              </button>
            </>
          )}

          {mode === "recovery" && (
            <>
              <form className="security-form" onSubmit={(event) => void handleRecovery(event)}>
                <label htmlFor="security-recovery-input">Recovery Key</label>
                <textarea
                  id="security-recovery-input"
                  data-testid="security-recovery-input"
                  name="recoveryKey"
                  autoComplete="off"
                  spellCheck={false}
                  required
                  rows={3}
                  value={recoveryInput}
                  onChange={(event) => setRecoveryInput(event.target.value)}
                  placeholder="XXXX-XXXX-XXXX-…"
                />
                <label htmlFor="security-password">New master passphrase</label>
                <input
                  id="security-password"
                  data-testid="security-new-password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={1024}
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="At least 12 characters"
                />
                <label htmlFor="security-confirm-password">Confirm new passphrase</label>
                <input
                  id="security-confirm-password"
                  name="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={1024}
                  required
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  placeholder="Enter it again"
                />
                <button className="security-primary" type="submit" disabled={busy}>
                  {busy ? "Recovering workspace…" : "Recover and unlock"} <span aria-hidden="true">→</span>
                </button>
              </form>
              <button className="security-link" type="button" onClick={() => { setError(null); setRecoveryInput(""); setPassword(""); setConfirmPassword(""); setMode("unlock"); }}>
                Back to passphrase
              </button>
            </>
          )}

          {error && <p className="security-error" role="alert">{error}</p>}

        </section>

        <footer className="security-panel__footer">
          <span>LOCAL ENCRYPTION</span>
          <span>Your notes stay on this device.</span>
        </footer>
      </section>

      <aside className="security-visual" aria-label="A private workspace">
        <div className="security-visual__art" aria-hidden="true">
          <span className="security-visual__plane security-visual__plane--one" />
          <span className="security-visual__plane security-visual__plane--two" />
          <span className="security-visual__dots" />
          <span className="security-visual__curve" />
        </div>

        <div className="security-visual__copy">
          <p className="security-visual__eyebrow">WHITE / PRIVATE WORKSPACE</p>
          <h2>Your knowledge, in a space of your own.</h2>
          <p>A focused place for your notes, protected on this device and always in your control.</p>
        </div>

        <div className="security-visual__footer">
          <span>{mode === "damaged" ? "WORKSPACE INTEGRITY" : "PRIVATE BY DESIGN"}</span>
          <div className="security-visual__indicator" aria-hidden="true">
            <span />
            <span />
          </div>
        </div>
      </aside>
    </main>
  );
}
