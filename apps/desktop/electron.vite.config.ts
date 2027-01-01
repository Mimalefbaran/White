import { resolve } from "node:path";
import { defineConfig } from "electron-vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";

const WORKSPACE_PACKAGES = ["@kos/domain", "@kos/ports", "@kos/core", "@kos/adapters-desktop"];

/**
 * Content-Security-Policy (Day-One Contract #9: nothing leaves the device).
 * Production: no network at all. Development: the Vite dev server only.
 */
function contentSecurityPolicy(): Plugin {
  return {
    name: "kos-csp",
    transformIndexHtml(html, ctx) {
      const dev = Boolean(ctx.server);
      const policy = dev
        ? "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' ws://localhost:* http://localhost:* ws://127.0.0.1:* http://127.0.0.1:*; object-src 'none'; base-uri 'none'"
        : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'";
      return html.replace("<head>", `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
    },
  };
}

export default defineConfig({
  main: {
    build: {
      // Workspace packages are TypeScript source: bundle them. The native
      // SQLite module stays external (listed in this package's dependencies).
      externalizeDeps: { exclude: WORKSPACE_PACKAGES },
      rollupOptions: { input: { index: resolve(__dirname, "electron/main/index.ts") } },
    },
  },
  preload: {
    build: {
      externalizeDeps: { exclude: WORKSPACE_PACKAGES },
      rollupOptions: { input: { index: resolve(__dirname, "electron/preload/index.ts") } },
    },
  },
  renderer: {
    root: resolve(__dirname, "src/renderer"),
    server: {
      host: "127.0.0.1",
      port: 5173,
      strictPort: true,
      hmr: { host: "127.0.0.1", protocol: "ws", clientPort: 5173 },
    },
    plugins: [react(), contentSecurityPolicy()],
    build: {
      rollupOptions: { input: { index: resolve(__dirname, "src/renderer/index.html") } },
    },
  },
});
