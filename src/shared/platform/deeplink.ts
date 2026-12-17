import type { DeeplinkTarget } from "../../../electron/preload";

// Matches electron/deeplink.ts strict allowlist without importing from electron/ at runtime.
export const DEEP_LINK_SCHEME = "liner";

const DEEP_LINK_IDS: Record<DeeplinkTarget["type"], RegExp> = {
  artist:
    /^(?:UC[A-Za-z0-9_-]{22}|[A-Za-z0-9_-]{1,22}|(?=.*[^A-Za-z0-9_-])[^\p{Cc}/\\]{1,160})(?![\s\S])/u,
  album: /^MPRE[A-Za-z0-9_-]{4,64}$/,
  playlist: /^[A-Za-z0-9_-]{8,64}$/,
  track: /^(?:[A-Za-z0-9_-]{11}|sc:[1-9][0-9]{0,19})$/,
  profile: /^[a-z0-9_]{3,30}$/,
};

const VALID_TYPES = new Set<string>(Object.keys(DEEP_LINK_IDS));

export function parseDeeplink(raw: string): DeeplinkTarget | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== `${DEEP_LINK_SCHEME}:`) return null;
  const type = url.hostname.toLowerCase();
  if (!VALID_TYPES.has(type)) return null;
  const typed = type as DeeplinkTarget["type"];
  const ids = url.searchParams.getAll("id");
  if (ids.length !== 1) return null;
  const id = ids[0];
  if (!id || !DEEP_LINK_IDS[typed].test(id)) return null;
  return { type: typed, id };
}
