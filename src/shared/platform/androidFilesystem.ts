import { Capacitor } from "@capacitor/core";
import {
  Directory,
  Encoding,
  Filesystem,
  type FilesystemPlugin,
} from "@capacitor/filesystem";
import type {
  LocalImportResult,
  LocalLibraryUsage,
  LocalTrackRecord,
} from "../../../electron/local-tracks/types";
import type {
  SavedLibraryUsage,
  SavedLyricsState,
  SavedTrackInput,
  SavedTrackRecord,
  SavedTracksPartUsage,
} from "../../../electron/saved-tracks/types";
import type { LocalMediaKind } from "./types";

const SAVED_ROOT = "saved-tracks";
const LOCAL_ROOT = "local-tracks";
const SAVED_FOLDERS = ["audio", "covers", "lyrics"] as const;
const LOCAL_FOLDERS = ["audio", "covers"] as const;

const AUDIO_EXTENSIONS: Record<string, string> = {
  "audio/webm": "webm",
  "video/webm": "webm",
  "audio/mp4": "m4a",
  "video/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/ogg": "ogg",
  "audio/opus": "opus",
  "audio/flac": "flac",
  "audio/wav": "wav",
};

const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

const EXT_TO_AUDIO_MIME: Record<string, string> = {
  mp3: "audio/mpeg",
  flac: "audio/flac",
  m4a: "audio/mp4",
  aac: "audio/aac",
  ogg: "audio/ogg",
  opus: "audio/opus",
  wav: "audio/wav",
  webm: "audio/webm",
};

// Multiple of 3 bytes so intermediate chunks encode without '=' padding.
const BASE64_CHUNK_BYTES = 24_576;

export interface AndroidFilesystemDeps {
  filesystem?: Pick<
    FilesystemPlugin,
    | "readFile"
    | "writeFile"
    | "deleteFile"
    | "mkdir"
    | "rmdir"
    | "readdir"
    | "stat"
    | "getUri"
    | "copy"
  >;
  convertFileSrc?: (filePath: string) => string;
}

function baseMime(mimeType: string): string {
  return mimeType.split(";")[0].trim().toLowerCase();
}

function joinPath(...parts: string[]): string {
  return parts.map((part) => part.replace(/^\/+|\/+$/g, "")).join("/");
}

function stripTrailingSlash(uri: string): string {
  return uri.replace(/\/+$/, "");
}

function toHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

export async function sha1Key20(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest("SHA-1", encoded);
  return toHex(new Uint8Array(digest)).slice(0, 20);
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) return "";
  const parts: string[] = [];
  for (
    let offset = 0;
    offset < bytes.byteLength;
    offset += BASE64_CHUNK_BYTES
  ) {
    const end = Math.min(offset + BASE64_CHUNK_BYTES, bytes.byteLength);
    let binary = "";
    for (let i = offset; i < end; i++) {
      binary += String.fromCharCode(bytes[i]!);
    }
    parts.push(btoa(binary));
  }
  return parts.join("");
}

async function readTextData(data: string | Blob): Promise<string> {
  return typeof data === "string" ? data : data.text();
}

async function estimateFreeBytes(): Promise<number | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) {
    return null;
  }
  try {
    const { quota, usage } = await navigator.storage.estimate();
    if (
      typeof quota === "number" &&
      typeof usage === "number" &&
      Number.isFinite(quota) &&
      Number.isFinite(usage)
    ) {
      return Math.max(0, quota - usage);
    }
  } catch {}
  return null;
}

function baseName(rawPath: string): string {
  const cleaned = rawPath.split("?")[0]?.split("#")[0] ?? rawPath;
  const parts = cleaned.split(/[\\/]/);
  return parts[parts.length - 1] || rawPath;
}

export class AndroidFilesystemLibrary {
  private readonly fs: NonNullable<AndroidFilesystemDeps["filesystem"]>;
  private readonly convertFileSrc: (filePath: string) => string;

  private savedRootUri: string | null = null;
  private localRootUri: string | null = null;

  private savedRecords: SavedTrackRecord[] | null = null;
  private savedByKey = new Map<string, SavedTrackRecord>();
  private savedQueue: Promise<unknown> = Promise.resolve();

  private localRecords: LocalTrackRecord[] | null = null;
  private localById = new Map<string, LocalTrackRecord>();
  private localQueue: Promise<unknown> = Promise.resolve();

  constructor(deps: AndroidFilesystemDeps = {}) {
    this.fs = deps.filesystem ?? Filesystem;
    this.convertFileSrc =
      deps.convertFileSrc ?? ((filePath) => Capacitor.convertFileSrc(filePath));
  }

  async init(): Promise<void> {
    const [savedUri, localUri] = await Promise.all([
      this.fs
        .getUri({ directory: Directory.Data, path: SAVED_ROOT })
        .then((res) => stripTrailingSlash(res.uri))
        .catch(() => null),
      this.fs
        .getUri({ directory: Directory.Data, path: LOCAL_ROOT })
        .then((res) => stripTrailingSlash(res.uri))
        .catch(() => null),
    ]);
    this.savedRootUri = savedUri;
    this.localRootUri = localUri;

    await Promise.all([
      this.savedTracksList().catch(() => []),
      this.localTracksList().catch(() => []),
    ]);
  }

  resolveMediaUrl(kind: LocalMediaKind, id: string, fileName?: string): string {
    if (kind === "saved-audio" || kind === "saved-cover") {
      if (!this.savedRootUri) return "";
      const record = this.savedByKey.get(id);
      const file =
        fileName ??
        (kind === "saved-audio" ? record?.audioFile : record?.coverFile);
      if (!file) return "";
      const folder = kind === "saved-audio" ? "audio" : "covers";
      return this.convertFileSrc(
        `${this.savedRootUri}/${folder}/${encodeURIComponent(file)}`,
      );
    }

    if (!this.localRootUri) return "";
    const record = this.localById.get(id);
    const file =
      fileName ?? (kind === "audio" ? record?.audioFile : record?.coverFile);
    if (!file) return "";
    const folder = kind === "audio" ? "audio" : "covers";
    return this.convertFileSrc(
      `${this.localRootUri}/${folder}/${encodeURIComponent(file)}`,
    );
  }

  private serializeSaved<T>(task: () => Promise<T>): Promise<T> {
    const next = this.savedQueue.then(task, task);
    this.savedQueue = next.catch(() => undefined);
    return next;
  }

  private serializeLocal<T>(task: () => Promise<T>): Promise<T> {
    const next = this.localQueue.then(task, task);
    this.localQueue = next.catch(() => undefined);
    return next;
  }

  private async readJsonFile<T>(path: string): Promise<T | null> {
    try {
      const res = await this.fs.readFile({
        directory: Directory.Data,
        path,
        encoding: Encoding.UTF8,
      });
      return JSON.parse(await readTextData(res.data)) as T;
    } catch {
      return null;
    }
  }

  private async writeJsonFile(path: string, value: unknown): Promise<void> {
    await this.fs.writeFile({
      directory: Directory.Data,
      path,
      data: JSON.stringify(value),
      encoding: Encoding.UTF8,
      recursive: true,
    });
  }

  private async writeBinaryFile(
    path: string,
    bytes: Uint8Array,
  ): Promise<void> {
    await this.fs.writeFile({
      directory: Directory.Data,
      path,
      data: uint8ArrayToBase64(bytes),
      recursive: true,
    });
  }

  private async deleteFileQuietly(path: string): Promise<void> {
    try {
      await this.fs.deleteFile({ directory: Directory.Data, path });
    } catch {}
  }

  private async rmdirQuietly(path: string): Promise<void> {
    try {
      await this.fs.rmdir({
        directory: Directory.Data,
        path,
        recursive: true,
      });
    } catch {}
  }

  private async fileSize(path: string): Promise<number> {
    try {
      const info = await this.fs.stat({ directory: Directory.Data, path });
      return typeof info.size === "number" && Number.isFinite(info.size)
        ? info.size
        : 0;
    } catch {
      return 0;
    }
  }

  private async folderBytes(path: string): Promise<number> {
    try {
      const { files } = await this.fs.readdir({
        directory: Directory.Data,
        path,
      });
      let total = 0;
      for (const entry of files) {
        if (entry.type !== "file") continue;
        if (typeof entry.size === "number" && Number.isFinite(entry.size)) {
          total += entry.size;
        } else {
          total += await this.fileSize(joinPath(path, entry.name));
        }
      }
      return total;
    } catch {
      return 0;
    }
  }

  private setSavedCache(records: SavedTrackRecord[]): void {
    this.savedRecords = records;
    this.savedByKey = new Map(records.map((record) => [record.key, record]));
  }

  private async loadSaved(): Promise<SavedTrackRecord[]> {
    if (this.savedRecords) return this.savedRecords;
    const parsed = await this.readJsonFile<unknown>(
      joinPath(SAVED_ROOT, "library.json"),
    );
    const records = Array.isArray(parsed) ? (parsed as SavedTrackRecord[]) : [];
    this.setSavedCache(records);
    return records;
  }

  private async persistSaved(records: SavedTrackRecord[]): Promise<void> {
    await this.writeJsonFile(joinPath(SAVED_ROOT, "library.json"), records);
    this.setSavedCache(records);
  }

  private savedLyricsPath(key: string): string {
    return joinPath(SAVED_ROOT, "lyrics", `${key}.json`);
  }

  savedTracksList(): Promise<SavedTrackRecord[]> {
    return this.serializeSaved(() => this.loadSaved());
  }

  savedTracksSave(input: SavedTrackInput): Promise<SavedTrackRecord | null> {
    return this.serializeSaved(async () => {
      const extension = AUDIO_EXTENSIONS[baseMime(input.mimeType)];
      if (!extension || input.audio.byteLength === 0) return null;

      const key = await sha1Key20(input.meta.trackId);
      const records = await this.loadSaved();
      const previous = records.find((record) => record.key === key);

      const audioFile = `${key}.${extension}`;
      await this.writeBinaryFile(
        joinPath(SAVED_ROOT, "audio", audioFile),
        input.audio,
      );
      if (previous && previous.audioFile !== audioFile) {
        await this.deleteFileQuietly(
          joinPath(SAVED_ROOT, "audio", previous.audioFile),
        );
      }

      let coverFile: string | undefined;
      const coverExtension = input.cover
        ? IMAGE_EXTENSIONS[baseMime(input.cover.mimeType)]
        : undefined;
      if (input.cover && coverExtension && input.cover.data.byteLength > 0) {
        coverFile = `${key}.${coverExtension}`;
        await this.writeBinaryFile(
          joinPath(SAVED_ROOT, "covers", coverFile),
          input.cover.data,
        );
        if (previous?.coverFile && previous.coverFile !== coverFile) {
          await this.deleteFileQuietly(
            joinPath(SAVED_ROOT, "covers", previous.coverFile),
          );
        }
      } else if (previous?.coverFile) {
        coverFile = previous.coverFile;
      }

      let lyrics = previous?.lyrics;
      if (input.lyricsState === "found" && input.lyrics) {
        await this.writeJsonFile(this.savedLyricsPath(key), input.lyrics);
        lyrics = "found";
      } else if (input.lyricsState === "missing") {
        lyrics = "missing";
      }

      const record: SavedTrackRecord = {
        ...input.meta,
        key,
        audioFile,
        mimeType: baseMime(input.mimeType).replace(/^video\//, "audio/"),
        ...(coverFile ? { coverFile } : {}),
        byteSize: input.audio.byteLength,
        savedAt: previous?.savedAt ?? Date.now(),
        ...(lyrics ? { lyrics } : {}),
      };

      await this.persistSaved([
        ...records.filter((entry) => entry.key !== key),
        record,
      ]);
      return record;
    });
  }

  savedTracksRemove(trackIds: string[]): Promise<number> {
    return this.serializeSaved(async () => {
      const removing = new Set(trackIds);
      const records = await this.loadSaved();
      const gone = records.filter((record) => removing.has(record.trackId));
      if (gone.length === 0) return 0;

      await this.persistSaved(
        records.filter((record) => !removing.has(record.trackId)),
      );
      for (const record of gone) {
        await this.deleteFileQuietly(
          joinPath(SAVED_ROOT, "audio", record.audioFile),
        );
        if (record.coverFile) {
          await this.deleteFileQuietly(
            joinPath(SAVED_ROOT, "covers", record.coverFile),
          );
        }
        await this.deleteFileQuietly(this.savedLyricsPath(record.key));
      }
      return gone.length;
    });
  }

  savedTracksRemoveAll(): Promise<number> {
    return this.serializeSaved(async () => {
      const count = (await this.loadSaved()).length;
      await this.persistSaved([]);
      for (const folder of SAVED_FOLDERS) {
        await this.rmdirQuietly(joinPath(SAVED_ROOT, folder));
      }
      return count;
    });
  }

  savedTracksUsage(): Promise<SavedLibraryUsage> {
    return this.serializeSaved(async () => {
      const records = await this.loadSaved();
      let bytes = 0;
      for (const folder of SAVED_FOLDERS) {
        bytes += await this.folderBytes(joinPath(SAVED_ROOT, folder));
      }
      if (records.length > 0) {
        bytes += await this.fileSize(joinPath(SAVED_ROOT, "library.json"));
      }
      const freeBytes = await estimateFreeBytes();
      return { count: records.length, bytes, freeBytes };
    });
  }

  savedTracksUsageOf(trackIds: string[]): Promise<SavedTracksPartUsage> {
    return this.serializeSaved(async () => {
      const wanted = new Set(trackIds);
      const records = (await this.loadSaved()).filter((record) =>
        wanted.has(record.trackId),
      );
      let bytes = 0;
      for (const record of records) {
        const files = [
          joinPath(SAVED_ROOT, "audio", record.audioFile),
          this.savedLyricsPath(record.key),
          ...(record.coverFile
            ? [joinPath(SAVED_ROOT, "covers", record.coverFile)]
            : []),
        ];
        for (const file of files) {
          bytes += await this.fileSize(file);
        }
      }
      return { count: records.length, bytes };
    });
  }

  async savedTracksGetLyrics(trackId: string): Promise<unknown | null> {
    const key = await sha1Key20(trackId);
    return this.readJsonFile<unknown>(this.savedLyricsPath(key));
  }

  savedTracksSetLyrics(
    trackId: string,
    state: SavedLyricsState,
    lyrics?: unknown,
  ): Promise<boolean> {
    return this.serializeSaved(async () => {
      const key = await sha1Key20(trackId);
      const records = await this.loadSaved();
      const index = records.findIndex((record) => record.key === key);
      if (index === -1) return false;

      if (state === "found") {
        if (lyrics === undefined || lyrics === null) return false;
        await this.writeJsonFile(this.savedLyricsPath(key), lyrics);
      } else {
        await this.deleteFileQuietly(this.savedLyricsPath(key));
      }

      const next = [...records];
      next[index] = { ...records[index]!, lyrics: state };
      await this.persistSaved(next);
      return true;
    });
  }

  private setLocalCache(records: LocalTrackRecord[]): void {
    this.localRecords = records;
    this.localById = new Map(records.map((record) => [record.id, record]));
  }

  private async loadLocal(): Promise<LocalTrackRecord[]> {
    if (this.localRecords) return this.localRecords;
    const parsed = await this.readJsonFile<unknown>(
      joinPath(LOCAL_ROOT, "library.json"),
    );
    const records = Array.isArray(parsed) ? (parsed as LocalTrackRecord[]) : [];
    this.setLocalCache(records);
    return records;
  }

  private async persistLocal(records: LocalTrackRecord[]): Promise<void> {
    await this.writeJsonFile(joinPath(LOCAL_ROOT, "library.json"), records);
    this.setLocalCache(records);
  }

  localTracksList(): Promise<LocalTrackRecord[]> {
    return this.serializeLocal(() => this.loadLocal());
  }

  localTracksImport(paths: string[]): Promise<LocalImportResult> {
    return this.serializeLocal(async () => {
      const records = [...(await this.loadLocal())];
      const known = new Set(records.map((record) => record.id));
      const result: LocalImportResult = {
        added: [],
        duplicates: 0,
        failed: [],
      };

      if (paths.length > 0) {
        try {
          await this.fs.mkdir({
            directory: Directory.Data,
            path: joinPath(LOCAL_ROOT, "audio"),
            recursive: true,
          });
        } catch {}
      }

      for (const source of paths) {
        const fileName = baseName(source);
        const dot = fileName.lastIndexOf(".");
        const ext = dot > 0 ? fileName.slice(dot + 1).toLowerCase() : "";
        const mimeType = EXT_TO_AUDIO_MIME[ext];
        if (!mimeType) {
          result.failed.push(fileName);
          continue;
        }
        try {
          const id = await sha1Key20(source);
          if (known.has(id)) {
            result.duplicates += 1;
            continue;
          }
          const audioFile = `${id}.${ext}`;
          const destPath = joinPath(LOCAL_ROOT, "audio", audioFile);
          await this.fs.copy({
            from: source,
            to: destPath,
            toDirectory: Directory.Data,
          });
          const byteSize = await this.fileSize(destPath);
          const title = dot > 0 ? fileName.slice(0, dot) : fileName;
          const record: LocalTrackRecord = {
            id,
            title,
            artist: "",
            durationMs: 0,
            fileName,
            audioFile,
            mimeType,
            byteSize,
            addedAt: Date.now(),
          };
          known.add(id);
          records.push(record);
          result.added.push(record);
        } catch {
          result.failed.push(fileName);
        }
      }

      if (result.added.length > 0) {
        await this.persistLocal(records);
      }
      return result;
    });
  }

  localTracksPick(): Promise<LocalImportResult | null> {
    return Promise.resolve(null);
  }

  localTracksRemove(ids: string[]): Promise<void> {
    return this.serializeLocal(async () => {
      const removing = new Set(ids);
      const records = await this.loadLocal();
      const gone = records.filter((record) => removing.has(record.id));
      if (gone.length === 0) return;

      await this.persistLocal(
        records.filter((record) => !removing.has(record.id)),
      );
      for (const record of gone) {
        await this.deleteFileQuietly(
          joinPath(LOCAL_ROOT, "audio", record.audioFile),
        );
        if (record.coverFile) {
          await this.deleteFileQuietly(
            joinPath(LOCAL_ROOT, "covers", record.coverFile),
          );
        }
      }
    });
  }

  localTracksRemoveAll(): Promise<number> {
    return this.serializeLocal(async () => {
      const count = (await this.loadLocal()).length;
      await this.persistLocal([]);
      for (const folder of LOCAL_FOLDERS) {
        await this.rmdirQuietly(joinPath(LOCAL_ROOT, folder));
      }
      return count;
    });
  }

  localTracksUsage(): Promise<LocalLibraryUsage> {
    return this.serializeLocal(async () => {
      const records = await this.loadLocal();
      let bytes = 0;
      for (const folder of LOCAL_FOLDERS) {
        bytes += await this.folderBytes(joinPath(LOCAL_ROOT, folder));
      }
      if (records.length > 0) {
        bytes += await this.fileSize(joinPath(LOCAL_ROOT, "library.json"));
      }
      return { count: records.length, bytes };
    });
  }
}
