import { createCapacitorPlatform } from "./capacitor";
import { detectPlatformKind, detectPlatformOS } from "./detect";
import { createElectronPlatform } from "./electron";
import type {
  LocalMediaKind,
  PlatformAdapter,
  PlatformCapabilities,
} from "./types";
import { createWebPlatform } from "./web";

export { parseDeeplink, DEEP_LINK_SCHEME } from "./deeplink";
export {
  AndroidFilesystemLibrary,
  sha1Key20,
  uint8ArrayToBase64,
  type AndroidFilesystemDeps,
} from "./androidFilesystem";
export {
  createCapacitorPlatform,
  installCapacitorApiFetchPatch,
  type CapacitorPlatformDeps,
} from "./capacitor";
export { createElectronPlatform } from "./electron";
export { createWebPlatform } from "./web";
export {
  detectPlatformKind,
  detectPlatformOS,
  isRealElectronBridge,
} from "./detect";
export {
  CAPACITOR_BRIDGE_MARKER,
  type LocalMediaKind,
  type PlatformAdapter,
  type PlatformBridge,
  type PlatformCapabilities,
  type PlatformKind,
  type PlatformOS,
} from "./types";

let activePlatform: PlatformAdapter | null = null;
let testOverride: PlatformAdapter | null = null;
let initPromise: Promise<PlatformAdapter> | null = null;

function createPlatformForCurrentEnv(): PlatformAdapter {
  const kind = detectPlatformKind();
  const os = detectPlatformOS(kind);
  if (kind === "electron") return createElectronPlatform(os);
  if (kind === "capacitor") return createCapacitorPlatform(os);
  return createWebPlatform();
}

export function getPlatform(): PlatformAdapter {
  if (testOverride) return testOverride;
  const detectedKind = detectPlatformKind();
  if (!activePlatform || activePlatform.kind !== detectedKind) {
    activePlatform = createPlatformForCurrentEnv();
    initPromise = null;
  }
  return activePlatform;
}

export function initPlatform(): Promise<PlatformAdapter> {
  const current = getPlatform();
  if (!initPromise) {
    initPromise = current.init().then(() => current);
  }
  return initPromise;
}

export function resolveLocalMediaUrl(
  kind: LocalMediaKind,
  id: string,
  fileName?: string,
): string {
  return getPlatform().resolveLocalMediaUrl(kind, id, fileName);
}

export function platformCapabilities(): PlatformCapabilities {
  return getPlatform().capabilities;
}

export function isElectron(): boolean {
  return getPlatform().kind === "electron";
}

export function isCapacitor(): boolean {
  return getPlatform().kind === "capacitor";
}

export function isAndroid(): boolean {
  return getPlatform().os === "android";
}

export function setPlatformForTests(adapter: PlatformAdapter | null): void {
  testOverride = adapter;
  activePlatform = adapter;
  initPromise = null;
}
