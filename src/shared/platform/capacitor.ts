import { App, type AppPlugin } from "@capacitor/app";
import type {
  DeeplinkTarget,
  LinerElectronApi,
  WindowState,
} from "../../../electron/preload";
import { APP_VERSION } from "@/shared/config/version";
import { getApiBaseUrl } from "@/shared/api/baseUrl";
import {
  AndroidFilesystemLibrary,
  type AndroidFilesystemDeps,
} from "./androidFilesystem";
import { parseDeeplink } from "./deeplink";
import { isRealElectronBridge } from "./detect";
import {
  CAPACITOR_BRIDGE_MARKER,
  type LocalMediaKind,
  type PlatformAdapter,
  type PlatformBridge,
  type PlatformOS,
} from "./types";

const NOOP = () => {};
const NOOP_UNSUB = () => NOOP;

const LINER_FETCH_PATCHED = Symbol.for("liner.capacitor.webFetchPatched");

type CapacitorWindow = Window & {
  CapacitorWebFetch?: typeof fetch;
  [LINER_FETCH_PATCHED]?: boolean;
};

function requestUrlOf(input: RequestInfo | URL): string | null {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  if (typeof Request !== "undefined" && input instanceof Request) {
    return input.url;
  }
  return null;
}

function isLinerApiUrl(raw: string, apiOrigin: string): boolean {
  try {
    return new URL(raw).origin === apiOrigin;
  } catch {
    return false;
  }
}

/**
 * Routes Liner API requests through Chromium WebView's native fetch with
 * credentials omitted (Bearer tokens are used, and api.tryliner.fun allows
 * https://localhost CORS without Access-Control-Allow-Credentials) while
 * keeping third-party media/catalog hosts on CapacitorHttp. This avoids
 * HttpURLConnection's HTTP/1.1 stack triggering Cloudflare challenges on
 * /v1/auth/login.
 */
export function installCapacitorApiFetchPatch(
  win: CapacitorWindow,
  apiBaseUrl: string = getApiBaseUrl(),
): void {
  if (win[LINER_FETCH_PATCHED]) return;
  const webFetch = win.CapacitorWebFetch;
  const nativeFetch = win.fetch;
  if (typeof webFetch !== "function" || typeof nativeFetch !== "function") {
    return;
  }

  let apiOrigin: string;
  try {
    apiOrigin = new URL(apiBaseUrl).origin;
  } catch {
    return;
  }

  win[LINER_FETCH_PATCHED] = true;
  win.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl = requestUrlOf(input);
    if (rawUrl && isLinerApiUrl(rawUrl, apiOrigin)) {
      if (typeof Request !== "undefined" && input instanceof Request) {
        return webFetch.call(
          win,
          new Request(input, { ...init, credentials: "omit" }),
        );
      }
      return webFetch.call(win, input, { ...init, credentials: "omit" });
    }
    return nativeFetch.call(win, input, init);
  };
}

export interface CapacitorPlatformDeps extends AndroidFilesystemDeps {
  app?: Pick<
    AppPlugin,
    | "getInfo"
    | "getLaunchUrl"
    | "getState"
    | "minimizeApp"
    | "exitApp"
    | "addListener"
  >;
}

export function createCapacitorPlatform(
  os: PlatformOS = "android",
  deps: CapacitorPlatformDeps = {},
): PlatformAdapter {
  const app = deps.app ?? App;
  const filesystem = new AndroidFilesystemLibrary({
    filesystem: deps.filesystem,
    convertFileSrc: deps.convertFileSrc,
  });

  let initialized = false;
  let cachedVersion = APP_VERSION;
  let isVisible = true;
  let pendingDeeplink: DeeplinkTarget | null = null;

  const deeplinkListeners = new Set<(target: DeeplinkTarget) => void>();
  const windowStateListeners = new Set<(state: WindowState) => void>();

  const emitDeeplink = (rawUrl: string) => {
    const target = parseDeeplink(rawUrl);
    if (!target) return;
    if (deeplinkListeners.size === 0) {
      pendingDeeplink = target;
      return;
    }
    for (const listener of deeplinkListeners) {
      listener(target);
    }
  };

  const emitVisibility = (active: boolean) => {
    isVisible = active;
    const state: WindowState = {
      isMaximized: true,
      isFullScreen: false,
      isVisible,
    };
    for (const listener of windowStateListeners) {
      listener(state);
    }
  };

  // Facade installed onto window.linerElectron on Capacitor so existing src/
  // modules work without desktop regressions. Intentionally omits authSession
  // and youtubeAuthSession so those stores keep their sync localStorage path,
  // and no-ops Discord RPC, Overlay, TouchBar, Auto-Updater, and native/.
  const bridge: PlatformBridge = {
    [CAPACITOR_BRIDGE_MARKER]: true,
    platform: os,
    isHyprland: false,

    // Window lifecycle mapped to Capacitor App
    minimize: async () => {
      await app.minimizeApp().catch(NOOP);
    },
    toggleMaximize: async () => {},
    toggleFullScreen: async () => {},
    close: async () => {
      await app.exitApp().catch(NOOP);
    },
    isMaximized: async () => true,
    isFullScreen: async () => false,
    getRememberWindowBounds: async () => false,
    setRememberWindowBounds: async () => false,
    onWindowStateChange: (cb) => {
      windowStateListeners.add(cb);
      return () => {
        windowStateListeners.delete(cb);
      };
    },
    dragStart: NOOP,
    dragMove: NOOP,
    dragEnd: NOOP,

    // App version & deeplinks via @capacitor/app
    getAppVersion: async () => cachedVersion,
    takeDeeplink: async () => {
      const target = pendingDeeplink;
      pendingDeeplink = null;
      return target;
    },
    onDeeplink: (cb) => {
      deeplinkListeners.add(cb);
      return () => {
        deeplinkListeners.delete(cb);
      };
    },

    // Offline saved tracks & local tracks via @capacitor/filesystem (replaces liner-local://)
    localTracksList: () => filesystem.localTracksList(),
    localTracksImport: (paths) => filesystem.localTracksImport(paths),
    localTracksPick: () => filesystem.localTracksPick(),
    localTracksRemove: (ids) => filesystem.localTracksRemove(ids),
    localTracksRemoveAll: () => filesystem.localTracksRemoveAll(),
    localTracksUsage: () => filesystem.localTracksUsage(),
    savedTracksList: () => filesystem.savedTracksList(),
    savedTracksSave: (input) => filesystem.savedTracksSave(input),
    savedTracksRemove: (trackIds) => filesystem.savedTracksRemove(trackIds),
    savedTracksRemoveAll: () => filesystem.savedTracksRemoveAll(),
    savedTracksUsage: () => filesystem.savedTracksUsage(),
    savedTracksUsageOf: (trackIds) => filesystem.savedTracksUsageOf(trackIds),
    savedTracksOpenFolder: async () => false,
    savedTracksGetLyrics: (trackId) => filesystem.savedTracksGetLyrics(trackId),
    savedTracksSetLyrics: (trackId, state, lyrics) =>
      filesystem.savedTracksSetLyrics(trackId, state, lyrics),
    pathForFile: () => "",

    // Desktop-only storage & OS shell actions (skipped on Android)
    openDownloads: async () => false,
    openExportFolder: async () => false,
    openCacheFolder: async () => false,
    setAppIcon: async () => {},
    getStorageLocation: async () => ({
      custom: false,
      dir: "",
      unavailable: false,
      result: null,
    }),
    pickStorageLocation: async () => ({
      status: "cancelled",
      target: null,
      bytes: 0,
      freeBytes: null,
      existing: false,
    }),
    planStorageReset: async () => ({
      status: "cancelled",
      target: null,
      bytes: 0,
      freeBytes: null,
      existing: false,
    }),
    applyStorageLocation: async () => "cancelled",
    clearCoversCache: async () => false,
    clearAudioCache: async () => false,
    clearHttpCache: async () => false,

    // Desktop-only Auto-Updater (skipped on Android)
    checkForUpdates: async () => ({ available: false }),
    downloadUpdate: async () => ({ success: false }),
    quitAndInstall: async () => false,
    onUpdateAvailable: NOOP_UNSUB,
    onUpdateDownloadProgress: NOOP_UNSUB,
    onUpdateDownloaded: NOOP_UNSUB,
    onUpdateError: NOOP_UNSUB,

    // Desktop-only TouchBar (skipped on Android)
    touchbarUpdateState: NOOP,
    onTouchBarAction: NOOP_UNSUB,
    sendTouchBarAction: NOOP,
    getTouchBarInitialState: async () => null,
    onTouchBarRequestSync: NOOP_UNSUB,

    // Desktop-only Overlay (skipped on Android)
    overlayUpdateState: NOOP,
    overlayReady: NOOP,
    onOverlayAction: NOOP_UNSUB,
    sendOverlayAction: NOOP,
    toggleOverlay: async () => false,
    isOverlayOpen: async () => false,
    closeOverlay: NOOP,
    onOverlayState: NOOP_UNSUB,
    getOverlayInitialState: async () => null,
    updateOverlaySettings: NOOP,
    pauseOverlayShortcuts: NOOP,
    onOverlaySettingsChanged: NOOP_UNSUB,
    onOverlayVisibility: NOOP_UNSUB,
    setOverlayAuthenticated: NOOP,
    warmOverlay: NOOP,

    // Desktop-only Discord Rich Presence (skipped on Android)
    discordUpdateState: NOOP,
    discordUpdateSettings: NOOP,
    getDiscordStatus: async () => ({ connected: false }),
  };

  return {
    kind: "capacitor",
    os,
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
      deeplinks: true,
      nativeBridge: true,
      serviceWorkerCovers: false,
    },
    bridge,
    async init() {
      if (initialized) return;
      initialized = true;

      // Install facade onto window.linerElectron only when real Electron preload is absent.
      if (
        typeof window !== "undefined" &&
        !isRealElectronBridge(window.linerElectron)
      ) {
        window.linerElectron = bridge as LinerElectronApi;
        installCapacitorApiFetchPatch(window as CapacitorWindow);
      }

      const [info, launchUrl, state] = await Promise.all([
        app.getInfo().catch(() => null),
        app.getLaunchUrl().catch(() => undefined),
        app.getState().catch(() => null),
        filesystem.init().catch(() => undefined),
      ]);

      if (info?.version) cachedVersion = info.version;
      if (launchUrl?.url) {
        const parsed = parseDeeplink(launchUrl.url);
        if (parsed) pendingDeeplink = parsed;
      }
      if (state && typeof state.isActive === "boolean") {
        isVisible = state.isActive;
      }

      await Promise.all([
        app
          .addListener("appUrlOpen", ({ url }) => {
            emitDeeplink(url);
          })
          .catch(() => undefined),
        app
          .addListener("appStateChange", ({ isActive }) => {
            emitVisibility(isActive);
          })
          .catch(() => undefined),
        app
          .addListener("backButton", ({ canGoBack }) => {
            if (canGoBack && typeof window !== "undefined") {
              window.history.back();
            } else {
              void app.minimizeApp().catch(NOOP);
            }
          })
          .catch(() => undefined),
      ]);
    },
    resolveLocalMediaUrl(
      kind: LocalMediaKind,
      id: string,
      fileName?: string,
    ): string {
      return filesystem.resolveMediaUrl(kind, id, fileName);
    },
  };
}
