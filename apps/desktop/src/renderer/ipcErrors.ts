/**
 * Electron rejects `ipcRenderer.invoke` with
 *   "Error invoking remote method 'kos:x:y': Error: <the real message>"
 * which is noise to a reader. Show only the real message, or the fallback.
 */
export function describeIpcError(error: unknown, fallback: string): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const message = raw
    .replace(/^Error invoking remote method '[^']*':\s*/, "")
    .replace(/^[A-Za-z]*Error:\s*/, "")
    .trim();
  return message || fallback;
}
