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

  if (mode === "loading") {
    return <main className="security-screen" aria-busy="true"><div className="security-card"><p>Checking workspace security…</p></div></main>;
  }

  return (
    <main className="security-screen">
      <section className="security-card" aria-labelledby="security-title">
        <div className="security-mark" aria-hidden="true">W</div>

        {mode === "setup" && (
          <>
            <p className="security-eyebrow">PRIVATE WORKSPACE</p>
            <h1 id="security-title">Protect your workspace</h1>
            <p className="security-description">
              Choose a master passphrase. White will encrypt your local SQLite database before opening your notes.
            </p>
            {status?.hasExistingWorkspace && (
              <p className="security-notice">
                An existing workspace was found. Its notes and history will be preserved and encrypted in place.
              </p>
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
            <p className="security-eyebrow">SAVE THIS KEY</p>
            <h1 id="security-title">Your Recovery Key</h1>
            <p className="security-description">
              This key is the only way to regain access if you forget your master passphrase. It is shown only once.
            </p>
            <div className="security-recovery-key" data-testid="security-recovery-key" aria-label="Recovery Key">
              {recoveryKey}
            </div>
            <p className="security-notice">
              Write it down or store it in a trusted password manager outside this device. Anyone with this key can recover your workspace.
            </p>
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
              Continue to workspace
            </button>
          </>
        )}

        {mode === "unlock" && (
          <>
            <p className="security-eyebrow">ENCRYPTED WORKSPACE</p>
            <h1 id="security-title">Welcome back</h1>
            <p className="security-description">Enter your master passphrase to unlock your local workspace.</p>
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
                {busy ? "Unlocking…" : "Unlock workspace"}
              </button>
            </form>
            <button className="security-link" type="button" onClick={() => { setError(null); setPassword(""); setMode("recovery"); }}>
              Forgot your passphrase? Use Recovery Key
            </button>
          </>
        )}

        {mode === "recovery" && (
          <>
            <p className="security-eyebrow">ACCOUNT RECOVERY</p>
            <h1 id="security-title">Recover your workspace</h1>
            <p className="security-description">
              Enter the Recovery Key you saved during setup, then choose a new master passphrase.
            </p>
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
                {busy ? "Recovering workspace…" : "Recover and unlock"}
              </button>
            </form>
            <button className="security-link" type="button" onClick={() => { setError(null); setRecoveryInput(""); setPassword(""); setConfirmPassword(""); setMode("unlock"); }}>
              Back to passphrase
            </button>
          </>
        )}

        {mode === "damaged" && (
          <>
            <p className="security-eyebrow">WORKSPACE UNAVAILABLE</p>
            <h1 id="security-title">Security files need attention</h1>
            <p className="security-description">
              White could not validate the security metadata or find the encrypted database. Restore both the workspace database and its security metadata from a matching backup. Do not delete either file.
            </p>
          </>
        )}

        {error && <p className="security-error" role="alert">{error}</p>}
      </section>
      <p className="security-footer">Your notes stay on this device. White does not send your database or keys to a server.</p>
    </main>
  );
}
