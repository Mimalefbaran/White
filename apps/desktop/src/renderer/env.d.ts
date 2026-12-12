/// <reference types="vite/client" />
import type { KosBridge } from "../shared/ipc";

declare global {
  interface Window {
    kos: KosBridge;
  }
}

export {};
