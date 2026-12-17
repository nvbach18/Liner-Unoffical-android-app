import type { LocalMediaKind, PlatformAdapter, PlatformOS } from "./types";

export function createElectronPlatform(os: PlatformOS): PlatformAdapter {
  return {
    kind: "electron",
    os,
    capabilities: {
      windowControls: true,
      windowDrag: true,
      overlay: true,
      touchBar: true,
      discordRpc: true,
      autoUpdater: true,
      globalShortcuts: true,
      fileDrop: true,
      openOsFolder: true,
      customStoragePath: true,
      deeplinks: true,
      nativeBridge: true,
      serviceWorkerCovers: false,
    },
    get bridge() {
      return typeof window !== "undefined"
        ? (window.linerElectron ?? null)
        : null;
    },
    async init() {
      // Electron preload exposes window.linerElectron synchronously before scripts execute.
    },
    resolveLocalMediaUrl(kind: LocalMediaKind, id: string): string {
      return `liner-local://${kind}/${id}`;
    },
  };
}
