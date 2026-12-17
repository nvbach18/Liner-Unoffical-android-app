import type { LocalMediaKind, PlatformAdapter } from "./types";

export function createWebPlatform(): PlatformAdapter {
  return {
    kind: "web",
    os: "web",
    capabilities: {
      windowControls: false,
      windowDrag: false,
      overlay: false,
      touchBar: false,
      discordRpc: false,
      autoUpdater: false,
      globalShortcuts: false,
      fileDrop: false,
      openOsFolder: false,
      customStoragePath: false,
      deeplinks: false,
      nativeBridge: false,
      serviceWorkerCovers: true,
    },
    bridge: null,
    async init() {},
    resolveLocalMediaUrl(kind: LocalMediaKind, id: string): string {
      return `liner-local://${kind}/${id}`;
    },
  };
}
