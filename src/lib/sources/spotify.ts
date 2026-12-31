import { AuthExpiredError } from "@/lib/auth/errors";
import { UpstreamError } from "@/lib/http";
import { t } from "@/lib/i18n";
import type { PlaylistSummary, Track, TrackPage } from "@/lib/types";

/*
 * Spotify Web API (2026년 2~3월 Development Mode 변경 반영)
 *  - GET /me/tracks            : Liked Songs
 *  - GET /me/playlists         : 내 플레이리스트 (플레이리스트 객체의 tracks 필드가 items로 바뀜)
 *  - GET /playlists/{id}/items : 플레이리스트 곡 (/tracks 엔드포인트는 개발 모드에서 403, 항목의 track 필드가 item으로 바뀜)
 * 바뀌기 전 형식도 같이 읽을 수 있게 해 둔다.
 */

const API = "https://api.spotify.com/v1";
const PAGE = 50;

interface SpotifyImage {
  url: string;
  width?: number | null;
}

interface SpotifyTrackObject {
  id?: string | null;
  name?: string;
  type?: string;
  is_local?: boolean;
  artists?: Array<{ name?: string }>;
  album?: { name?: string; images?: SpotifyImage[] };
  external_urls?: { spotify?: string };
}

interface SpotifyItem {
  track?: SpotifyTrackObject | null;
  item?: SpotifyTrackObject | null;
}

interface Paging<T> {
  items?: T[];
  next?: string | null;
  total?: number;
}

interface SpotifyPlaylist {
  id: string;
  name?: string;
  images?: SpotifyImage[] | null;
  owner?: { display_name?: string | null };
  tracks?: { total?: number };
  items?: { total?: number };
}

export function pickImage(images: SpotifyImage[] | null | undefined): string | undefined {
  if (!images?.length) return undefined;
  const sized = images.filter((i) => (i.width ?? 0) >= 64).sort((a, b) => (a.width ?? 0) - (b.width ?? 0));
  return (sized[0] ?? images[images.length - 1]).url;
}

export function normalizeSpotifyTrack(t: SpotifyTrackObject | null | undefined): Track | null {
  if (!t || !t.id || t.is_local || (t.type && t.type !== "track") || !t.name) return null;
  return {
    id: `spotify:${t.id}`,
    source: "spotify",
    title: t.name,
    artists: (t.artists ?? []).map((a) => a.name ?? "").filter(Boolean),
    album: t.album?.name,
    imageUrl: pickImage(t.album?.images),
    url: t.external_urls?.spotify,
  };
}

export function normalizeSpotifyItems(items: SpotifyItem[] | undefined): Track[] {
  return (items ?? []).map((it) => normalizeSpotifyTrack(it?.item ?? it?.track)).filter((t): t is Track => t !== null);
}

async function spotifyGet<T>(token: string, path: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.6" },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 401) throw new AuthExpiredError();
  if (res.status === 403) {
    throw new UpstreamError(t("error.spotifyForbidden"), 403);
  }
  if (res.status === 429) {
    throw new UpstreamError(t("error.spotifyRateLimit", { seconds: res.headers.get("retry-after") ?? "30" }), 429);
  }
  if (!res.ok) throw new UpstreamError(t("error.spotifyHttp", { status: res.status }), res.status);
  return (await res.json()) as T;
}

/** Only use the numeric offset. Never forward a bearer token to a URL from a response. */
function nextOffset(page: Paging<unknown>, offset: number): string | null {
  if (!page.next) return null;
  const raw = new URL(page.next, API).searchParams.get("offset");
  const next = raw === null ? offset + (page.items?.length ?? 0) : Number(raw);
  if (!Number.isSafeInteger(next) || next <= offset) throw new UpstreamError(t("library.stalled"));
  return String(next);
}

function offsetFrom(cursor: string | null): number {
  const n = Number(cursor);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

export async function fetchDisplayName(token: string): Promise<string | undefined> {
  try {
    const me = await spotifyGet<{ display_name?: string | null; id?: string }>(token, "/me");
    return me.display_name ?? me.id ?? undefined;
  } catch {
    return undefined;
  }
}

export async function fetchLikedTracks(token: string, cursor: string | null): Promise<TrackPage> {
  const offset = offsetFrom(cursor);
  const page = await spotifyGet<Paging<SpotifyItem>>(token, "/me/tracks", { limit: String(PAGE), offset: String(offset) });
  return {
    tracks: normalizeSpotifyItems(page.items),
    next: nextOffset(page, offset),
    total: page.total,
  };
}

export async function fetchPlaylists(token: string): Promise<PlaylistSummary[]> {
  const out: PlaylistSummary[] = [];
  let offset = 0;
  while (true) {
    const page = await spotifyGet<Paging<SpotifyPlaylist | null>>(token, "/me/playlists", { limit: String(PAGE), offset: String(offset) });
    for (const p of page.items ?? []) {
      if (!p?.id) continue;
      out.push({
        id: p.id,
        name: p.name ?? t("common.untitled"),
        imageUrl: pickImage(p.images),
        trackCount: p.items?.total ?? p.tracks?.total,
        owner: p.owner?.display_name ?? undefined,
      });
    }
    const next = nextOffset(page, offset);
    if (!next) break;
    offset = Number(next);
  }
  return out;
}

/** 플레이리스트 제목. 못 가져와도 곡 목록은 보여 줄 수 있으니 실패하면 undefined */
export async function fetchPlaylistName(token: string, playlistId: string): Promise<string | undefined> {
  try {
    const p = await spotifyGet<{ name?: string }>(token, `/playlists/${encodeURIComponent(playlistId)}`, { fields: "name" });
    return p.name;
  } catch {
    return undefined;
  }
}

export async function fetchPlaylistTracks(token: string, playlistId: string, cursor: string | null): Promise<TrackPage> {
  const offset = offsetFrom(cursor);
  const params = { limit: String(PAGE), offset: String(offset), additional_types: "track" };
  const id = encodeURIComponent(playlistId);
  let page: Paging<SpotifyItem>;
  try {
    page = await spotifyGet<Paging<SpotifyItem>>(token, `/playlists/${id}/items`, params);
  } catch (error) {
    // 예전 엔드포인트만 열려 있는 앱(확장 할당량 등)을 위한 대비
    if (error instanceof UpstreamError && error.status === 404) {
      page = await spotifyGet<Paging<SpotifyItem>>(token, `/playlists/${id}/tracks`, params);
    } else {
      throw error;
    }
  }
  return {
    tracks: normalizeSpotifyItems(page.items),
    next: nextOffset(page, offset),
    total: page.total,
  };
}
