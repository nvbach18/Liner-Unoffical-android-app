import { Capacitor } from "@capacitor/core";
import {
  CAPACITOR_BRIDGE_MARKER,
  type PlatformKind,
  type PlatformOS,
} from "./types";

export function isRealElectronBridge(api: unknown): boolean {
  return (
    typeof api === "object" && api !== null && !(CAPACITOR_BRIDGE_MARKER in api)
  );
}

export function detectPlatformKind(): PlatformKind {
  if (typeof window === "undefined") return "web";
  if (isRealElectronBridge(window.linerElectron)) return "electron";
  if (Capacitor.isNativePlatform()) return "capacitor";
  return "web";
}

export function detectPlatformOS(kind: PlatformKind): PlatformOS {
  if (kind === "electron") {
    const p = window.linerElectron?.platform;
    if (p === "win32" || p === "darwin" || p === "linux") return p;
  }
  if (kind === "capacitor") {
    const p = Capacitor.getPlatform();
    if (p === "android" || p === "ios") return p;
  }
  return "web";
}
