import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Directory, Encoding } from "@capacitor/filesystem";
import { savedTrackKey } from "../../../electron/saved-tracks/library";
import { localTrackAudioUrl, toLocalTrackId } from "@/shared/media/local";
import { savedAudioUrl, savedCoverUrl } from "@/shared/media/saved";
import {
  CAPACITOR_BRIDGE_MARKER,
  createCapacitorPlatform,
  detectPlatformKind,
  getPlatform,
  installCapacitorApiFetchPatch,
  parseDeeplink,
  platformCapabilities,
  setPlatformForTests,
  sha1Key20,
  uint8ArrayToBase64,
  type AndroidFilesystemDeps,
  type CapacitorPlatformDeps,
} from "./index";

function createMemoryFilesystem() {
  const files = new Map<string, string>();
  const rootUri = "file:///data/user/0/com.hkamori.liner/files";

  const normalize = (p: string) => p.replace(/^\/+|\/+$/g, "");

  const filesystem: NonNullable<AndroidFilesystemDeps["filesystem"]> = {
    getUri: vi.fn(async ({ path }) => ({
      uri: `${rootUri}/${normalize(path)}`,
    })),
    mkdir: vi.fn(async () => {}),
    readFile: vi.fn(async ({ path }) => {
      const key = normalize(path);
      const data = files.get(key);
      if (data === undefined) throw new Error(`ENOENT: ${key}`);
      return { data };
    }),
    writeFile: vi.fn(async ({ path, data, encoding }) => {
      const key = normalize(path);
      const str = typeof data === "string" ? data : await data.text();
      files.set(key, encoding === Encoding.UTF8 ? str : `__b64__:${str}`);
      return { uri: `${rootUri}/${key}` };
    }),
    deleteFile: vi.fn(async ({ path }) => {
      files.delete(normalize(path));
    }),
    rmdir: vi.fn(async ({ path }) => {
      const prefix = `${normalize(path)}/`;
      for (const key of files.keys()) {
        if (key === normalize(path) || key.startsWith(prefix)) {
          files.delete(key);
        }
      }
    }),
    readdir: vi.fn(async ({ path }) => {
      const prefix = `${normalize(path)}/`;
      const entries: {
        name: string;
        type: "file" | "directory";
        size: number;
        mtime: number;
        uri: string;
      }[] = [];
      for (const [key, value] of files.entries()) {
        if (!key.startsWith(prefix)) continue;
        const rest = key.slice(prefix.length);
        if (rest.includes("/")) continue;
        const size = value.startsWith("__b64__:")
          ? Buffer.from(value.slice(8), "base64").byteLength
          : Buffer.byteLength(value, "utf8");
        entries.push({
          name: rest,
          type: "file",
          size,
          mtime: Date.now(),
          uri: `${rootUri}/${key}`,
        });
      }
      return { files: entries };
    }),
    stat: vi.fn(async ({ path }) => {
      const key = normalize(path);
      const value = files.get(key);
      if (value === undefined) throw new Error(`ENOENT: ${key}`);
      const size = value.startsWith("__b64__:")
        ? Buffer.from(value.slice(8), "base64").byteLength
        : Buffer.byteLength(value, "utf8");
      return {
        name: key.split("/").pop() ?? key,
        type: "file" as const,
        size,
        mtime: Date.now(),
        uri: `${rootUri}/${key}`,
      };
    }),
    copy: vi.fn(async ({ from, to }) => {
      const dest = normalize(to);
      files.set(
        dest,
        `__b64__:${Buffer.from(`copied:${from}`).toString("base64")}`,
      );
      return { uri: `${rootUri}/${dest}` };
    }),
  };

  const convertFileSrc = vi.fn((uri: string) =>
    uri.replace("file://", "https://localhost/_capacitor_file_"),
  );

  return { files, filesystem, convertFileSrc };
}

function createMockApp(launchUrl?: string) {
  const listeners = new Map<string, Set<(event: unknown) => void>>();

  const app: NonNullable<CapacitorPlatformDeps["app"]> = {
    getInfo: vi.fn(async () => ({
      name: "Liner",
      id: "com.hkamori.liner",
      build: "100",
      version: "2.2.0-android",
    })),
    getLaunchUrl: vi.fn(async () =>
      launchUrl ? { url: launchUrl } : undefined,
    ),
    getState: vi.fn(async () => ({ isActive: true })),
    minimizeApp: vi.fn(async () => {}),
    exitApp: vi.fn(async () => {}),
    addListener: vi.fn(async (eventName: string, fn: (event: any) => void) => {
      let set = listeners.get(eventName);
      if (!set) {
        set = new Set();
        listeners.set(eventName, set);
      }
      set.add(fn);
      return {
        remove: async () => {
          set?.delete(fn);
        },
      };
    }) as NonNullable<CapacitorPlatformDeps["app"]>["addListener"],
  };

  const emit = (eventName: string, payload: unknown) => {
    for (const fn of listeners.get(eventName) ?? []) {
      fn(payload);
    }
  };

  return { app, emit };
}

describe("platform/deeplink", () => {
  it("parses valid liner:// entity links matching electron rules", () => {
    expect(parseDeeplink("liner://track?id=RGdkabupfPI")).toEqual({
      type: "track",
      id: "RGdkabupfPI",
    });
    expect(parseDeeplink("liner://track?id=sc%3A123456")).toEqual({
      type: "track",
      id: "sc:123456",
    });
    expect(parseDeeplink("liner://artist?id=UCGtGpOIGHfRu1KYL9pi-mNQ")).toEqual(
      {
        type: "artist",
        id: "UCGtGpOIGHfRu1KYL9pi-mNQ",
      },
    );
    expect(parseDeeplink("liner://profile?id=vlad_01")).toEqual({
      type: "profile",
      id: "vlad_01",
    });
  });

  it("rejects unsafe or malformed deeplinks", () => {
    expect(parseDeeplink("https://evil.com")).toBeNull();
    expect(parseDeeplink("liner://evil?id=RGdkabupfPI")).toBeNull();
    expect(parseDeeplink("liner://track?id=a&id=b")).toBeNull();
    expect(parseDeeplink("liner://profile?id=Vlad")).toBeNull();
    expect(parseDeeplink("liner://artist?id=UCaaa/../../../../etc")).toBeNull();
  });
});

describe("platform/runtime detection and desktop preservation", () => {
  beforeEach(() => {
    setPlatformForTests(null);
    delete (window as unknown as Record<string, unknown>).linerElectron;
  });

  afterEach(() => {
    setPlatformForTests(null);
    delete (window as unknown as Record<string, unknown>).linerElectron;
  });

  it("keeps Electron behavior and liner-local:// URLs intact on desktop", () => {
    (window as unknown as Record<string, unknown>).linerElectron = {
      platform: "linux",
    };
    expect(detectPlatformKind()).toBe("electron");
    expect(getPlatform().os).toBe("linux");
    expect(platformCapabilities().windowControls).toBe(true);
    expect(platformCapabilities().overlay).toBe(true);
    expect(platformCapabilities().discordRpc).toBe(true);
    expect(localTrackAudioUrl("local:abc123")).toBe(
      "liner-local://audio/abc123",
    );
    expect(
      savedAudioUrl({
        trackId: "RGdkabupfPI",
        title: "Song",
        artists: "Artist",
        durationMs: 1000,
        key: "0123456789abcdef0123",
        audioFile: "0123456789abcdef0123.m4a",
        mimeType: "audio/mp4",
        byteSize: 10,
        savedAt: 1,
      }),
    ).toBe("liner-local://saved-audio/0123456789abcdef0123");
  });

  it("falls back to web mode when neither Electron nor Capacitor is present", () => {
    expect(detectPlatformKind()).toBe("web");
    expect(platformCapabilities().nativeBridge).toBe(false);
    expect(platformCapabilities().discordRpc).toBe(false);
  });
});

describe("platform/capacitor Android implementation", () => {
  beforeEach(() => {
    setPlatformForTests(null);
    delete (window as unknown as Record<string, unknown>).linerElectron;
  });

  afterEach(() => {
    setPlatformForTests(null);
    delete (window as unknown as Record<string, unknown>).linerElectron;
  });

  it("matches Electron's sha1 savedTrackKey and encodes binary chunks cleanly", async () => {
    expect(await sha1Key20("RGdkabupfPI")).toBe(savedTrackKey("RGdkabupfPI"));
    const sample = new Uint8Array(60_000);
    for (let i = 0; i < sample.length; i++) sample[i] = i % 256;
    expect(uint8ArrayToBase64(sample)).toBe(
      Buffer.from(sample).toString("base64"),
    );
  });

  it("handles @capacitor/app deeplinks, lifecycle, and skips Discord & Overlay", async () => {
    const { filesystem, convertFileSrc } = createMemoryFilesystem();
    const { app, emit } = createMockApp("liner://track?id=RGdkabupfPI");

    const android = createCapacitorPlatform("android", {
      app,
      filesystem,
      convertFileSrc,
    });
    setPlatformForTests(android);
    await android.init();

    expect(window.linerElectron).toBeDefined();
    expect(
      CAPACITOR_BRIDGE_MARKER in
        (window.linerElectron as unknown as Record<string, unknown>),
    ).toBe(true);

    // Capabilities skip Discord RPC, overlay, desktop window chrome
    expect(android.capabilities.discordRpc).toBe(false);
    expect(android.capabilities.overlay).toBe(false);
    expect(android.capabilities.windowControls).toBe(false);
    expect(android.capabilities.deeplinks).toBe(true);
    expect(android.capabilities.nativeBridge).toBe(true);

    // App version & cold-start deeplink consumed once
    expect(await window.linerElectron!.getAppVersion()).toBe("2.2.0-android");
    expect(await window.linerElectron!.takeDeeplink()).toEqual({
      type: "track",
      id: "RGdkabupfPI",
    });
    expect(await window.linerElectron!.takeDeeplink()).toBeNull();

    // Live deeplink via appUrlOpen
    const received: unknown[] = [];
    const offLink = window.linerElectron!.onDeeplink((t) => received.push(t));
    emit("appUrlOpen", { url: "liner://profile?id=vlad_01" });
    emit("appUrlOpen", { url: "https://untrusted.example/track" });
    expect(received).toEqual([{ type: "profile", id: "vlad_01" }]);
    offLink();

    // App visibility via appStateChange
    const states: boolean[] = [];
    const offState = window.linerElectron!.onWindowStateChange((s) =>
      states.push(Boolean(s.isVisible)),
    );
    emit("appStateChange", { isActive: false });
    emit("appStateChange", { isActive: true });
    expect(states).toEqual([false, true]);
    offState();

    // Discord RPC & Overlay are skipped safely
    expect(await window.linerElectron!.getDiscordStatus()).toEqual({
      connected: false,
    });
    expect(await window.linerElectron!.toggleOverlay()).toBe(false);
    expect(await window.linerElectron!.isOverlayOpen()).toBe(false);
    expect(await window.linerElectron!.getOverlayInitialState()).toBeNull();

    await window.linerElectron!.minimize();
    expect(app.minimizeApp).toHaveBeenCalledTimes(1);
    await window.linerElectron!.close();
    expect(app.exitApp).toHaveBeenCalledTimes(1);
  });

  it("replaces liner-local:// with @capacitor/filesystem + convertFileSrc for saved and local tracks", async () => {
    const { filesystem, convertFileSrc } = createMemoryFilesystem();
    const { app } = createMockApp();

    const android = createCapacitorPlatform("android", {
      app,
      filesystem,
      convertFileSrc,
    });
    setPlatformForTests(android);
    await android.init();

    // Save a track with audio, cover, and lyrics
    const audioBytes = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const coverBytes = new Uint8Array([9, 8, 7]);
    const saved = await window.linerElectron!.savedTracksSave({
      meta: {
        trackId: "RGdkabupfPI",
        title: "Test Track",
        artists: "Test Artist",
        durationMs: 180_000,
      },
      audio: audioBytes,
      mimeType: "audio/mp4; codecs=mp4a.40.2",
      cover: { data: coverBytes, mimeType: "image/jpeg" },
      lyricsState: "found",
      lyrics: { lines: ["hello"] },
    });

    expect(saved).not.toBeNull();
    expect(saved!.key).toBe(savedTrackKey("RGdkabupfPI"));
    expect(saved!.audioFile).toBe(`${saved!.key}.m4a`);
    expect(saved!.coverFile).toBe(`${saved!.key}.jpg`);

    // Media URLs resolve to Capacitor WebView URLs instead of liner-local://
    expect(savedAudioUrl(saved!)).toBe(
      `https://localhost/_capacitor_file_/data/user/0/com.hkamori.liner/files/saved-tracks/audio/${saved!.key}.m4a`,
    );
    expect(savedCoverUrl(saved!)).toBe(
      `https://localhost/_capacitor_file_/data/user/0/com.hkamori.liner/files/saved-tracks/covers/${saved!.key}.jpg`,
    );

    // Lyrics read/update & usage calculation
    expect(
      await window.linerElectron!.savedTracksGetLyrics("RGdkabupfPI"),
    ).toEqual({
      lines: ["hello"],
    });
    const usage = await window.linerElectron!.savedTracksUsage();
    expect(usage.count).toBe(1);
    expect(usage.bytes).toBeGreaterThan(audioBytes.byteLength);

    const partUsage = await window.linerElectron!.savedTracksUsageOf([
      "RGdkabupfPI",
    ]);
    expect(partUsage.count).toBe(1);
    expect(partUsage.bytes).toBeGreaterThan(0);

    // Local tracks import & URL resolution
    const imported = await window.linerElectron!.localTracksImport([
      "file:///sdcard/Music/demo.mp3",
      "file:///sdcard/Music/notes.txt",
    ]);
    expect(imported.added).toHaveLength(1);
    expect(imported.failed).toEqual(["notes.txt"]);
    const localRec = imported.added[0]!;
    expect(localTrackAudioUrl(toLocalTrackId(localRec.id))).toBe(
      `https://localhost/_capacitor_file_/data/user/0/com.hkamori.liner/files/local-tracks/audio/${localRec.audioFile}`,
    );
    expect(filesystem.writeFile).toHaveBeenCalledWith(
      expect.objectContaining({ directory: Directory.Data }),
    );

    // Clean removal
    expect(await window.linerElectron!.savedTracksRemove(["RGdkabupfPI"])).toBe(
      1,
    );
    expect(await window.linerElectron!.savedTracksList()).toEqual([]);
    await window.linerElectron!.localTracksRemove([localRec.id]);
    expect(await window.linerElectron!.localTracksList()).toEqual([]);
  });

  it("routes Liner API requests to WebView fetch with credentials omitted and keeps third-party hosts on CapacitorHttp", async () => {
    const webFetch = vi.fn(async () => new Response("ok"));
    const nativeFetch = vi.fn(async () => new Response("native"));
    const fakeWin = {
      CapacitorWebFetch: webFetch,
      fetch: nativeFetch,
    } as unknown as Parameters<typeof installCapacitorApiFetchPatch>[0];

    installCapacitorApiFetchPatch(fakeWin, "https://api.tryliner.fun");
    // Idempotent on second call
    installCapacitorApiFetchPatch(fakeWin, "https://api.tryliner.fun");

    await fakeWin.fetch("https://api.tryliner.fun/v1/auth/login", {
      method: "POST",
      credentials: "include",
    });
    expect(webFetch).toHaveBeenCalledTimes(1);
    expect(webFetch).toHaveBeenCalledWith(
      "https://api.tryliner.fun/v1/auth/login",
      expect.objectContaining({ method: "POST", credentials: "omit" }),
    );
    expect(nativeFetch).not.toHaveBeenCalled();

    await fakeWin.fetch("https://music.youtube.com/youtubei/v1/browse", {
      method: "POST",
    });
    expect(nativeFetch).toHaveBeenCalledTimes(1);
    expect(nativeFetch).toHaveBeenCalledWith(
      "https://music.youtube.com/youtubei/v1/browse",
      expect.objectContaining({ method: "POST" }),
    );
  });
});
