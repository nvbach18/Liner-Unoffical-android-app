import type { LinerElectronApi } from "../../../electron/preload";

export type PlatformKind = "electron" | "capacitor" | "web";
export type PlatformOS =
  "win32" | "darwin" | "linux" | "android" | "ios" | "web";

export type LocalMediaKind = "audio" | "cover" | "saved-audio" | "saved-cover";

export const CAPACITOR_BRIDGE_MARKER = "__linerCapacitorBridge" as const;

export type PlatformBridge = Partial<LinerElectronApi> & {
  readonly [CAPACITOR_BRIDGE_MARKER]?: true;
};

export interface PlatformCapabilities {
  windowControls: boolean;
  windowDrag: boolean;
  overlay: boolean;
  touchBar: boolean;
  discordRpc: boolean;
  autoUpdater: boolean;
  globalShortcuts: boolean;
  fileDrop: boolean;
  openOsFolder: boolean;
  customStoragePath: boolean;
  deeplinks: boolean;
  nativeBridge: boolean;
  serviceWorkerCovers: boolean;
}

export interface PlatformAdapter {
  readonly kind: PlatformKind;
  readonly os: PlatformOS;
  readonly capabilities: PlatformCapabilities;
  readonly bridge: PlatformBridge | null;
  init(): Promise<void>;
  resolveLocalMediaUrl(
    kind: LocalMediaKind,
    id: string,
    fileName?: string,
  ): string;
}
