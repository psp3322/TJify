import { MATCHER_VERSION } from "@/lib/constants";
import { trackKey } from "@/lib/track-key";
import { BRANDS, type Brand, type BrandMatch, type Confidence, type KaraokeSong, type MatchResult, type Track } from "@/lib/types";

export { trackKey };

export interface StoredBrandMatch {
  best: KaraokeSong | null;
  confidence: Confidence;
  candidates: KaraokeSong[];
  error?: string;
}

export interface StoredMatch {
  v: number;
  at: number;
  tj?: StoredBrandMatch;
  ky?: StoredBrandMatch;
}

export type MatchStore = Record<string, StoredMatch>;

/** 사용자가 직접 고른 번호. null이면 "이 곡은 번호 없음" */
export type OverrideStore = Record<string, Partial<Record<Brand, KaraokeSong | null>>>;

const DAY = 24 * 60 * 60 * 1000;
const FOUND_TTL = 30 * DAY;
const NOT_FOUND_TTL = 7 * DAY;
const MAX_ENTRIES = 6000;
const MAX_CANDIDATES = 5;

function slim(match: BrandMatch): StoredBrandMatch {
  return {
    best: match.best,
    confidence: match.confidence,
    candidates: match.candidates.slice(0, MAX_CANDIDATES),
    ...(match.error ? { error: match.error } : {}),
  };
}

export function mergeResults(store: MatchStore, results: MatchResult[]): MatchStore {
  const next: MatchStore = { ...store };
  const now = Date.now();
  for (const r of results) {
    const prev = next[r.key]?.v === MATCHER_VERSION ? next[r.key] : undefined;
    next[r.key] = {
      v: MATCHER_VERSION,
      at: now,
      tj: r.tj ? slim(r.tj) : prev?.tj,
      ky: r.ky ? slim(r.ky) : prev?.ky,
    };
  }
  return next;
}

/** 저장된 결과를 그대로 써도 되는지 (오류였던 브랜드는 다시 찾는다) */
export function isFresh(entry: StoredMatch | undefined, brands: Brand[]): boolean {
  if (!entry || entry.v !== MATCHER_VERSION) return false;
  const age = Date.now() - entry.at;
  return brands.every((b) => {
    const m = entry[b];
    if (!m || m.error) return false;
    return age < (m.best ? FOUND_TTL : NOT_FOUND_TTL);
  });
}

/** 검색 오류로 끝난 결과를 지워 아직 찾지 않은 곡으로 되돌린다. 오류가 없던 브랜드의 결과는 남긴다 */
export function dropErrors(store: MatchStore): MatchStore {
  const next: MatchStore = {};
  for (const [key, entry] of Object.entries(store)) {
    const kept: StoredMatch = { v: entry.v, at: entry.at };
    for (const b of BRANDS) {
      const match = entry[b];
      if (match && !match.error) kept[b] = match;
    }
    if (kept.tj || kept.ky) next[key] = kept;
  }
  return next;
}

/** 오래된 항목부터 지워 localStorage 용량을 지킨다 */
export function pruneStore(store: MatchStore): MatchStore {
  const keys = Object.keys(store);
  if (keys.length <= MAX_ENTRIES) return store;
  const keep = keys.sort((a, b) => store[b].at - store[a].at).slice(0, MAX_ENTRIES);
  return Object.fromEntries(keep.map((k) => [k, store[k]]));
}

export type NumberStatus = "pending" | "manual" | "found" | "maybe" | "none" | "error";

export interface ResolvedNumber {
  status: NumberStatus;
  song: KaraokeSong | null;
  confidence?: Confidence;
  error?: string;
}

/** 화면에 보여 줄 번호: 직접 고른 번호 > 자동 매칭 결과 */
export function resolveNumber(key: string, brand: Brand, store: MatchStore, overrides: OverrideStore): ResolvedNumber {
  const override = overrides[key];
  if (override && brand in override) {
    const song = override[brand] ?? null;
    return { status: song ? "manual" : "none", song };
  }
  const m = store[key]?.[brand];
  if (!m) return { status: "pending", song: null };
  if (m.error && !m.best) return { status: "error", song: null, error: m.error };
  if (!m.best) return { status: "none", song: null, confidence: m.confidence };
  return { status: m.confidence === "low" ? "maybe" : "found", song: m.best, confidence: m.confidence };
}

export function hasNumber(r: ResolvedNumber): boolean {
  return r.status === "found" || r.status === "maybe" || r.status === "manual";
}

export interface MatchCounts {
  total: number;
  /** 확인이 끝난 곡 (검색 오류로 끝난 곡도 들어간다) */
  done: number;
  /** 화면에 보이는 브랜드 중 하나라도 번호가 있는 곡 */
  found: number;
  /** 화면에 보이는 브랜드 어디에도 번호가 없는 곡 */
  none: number;
  /** 검색 오류로 확인하지 못한 브랜드가 있는 곡 */
  failed: number;
}

/** 번호 찾기가 어디까지 왔는지 목록에 보이는 줄 수로 센다. brands는 찾는 브랜드, view는 화면에 보이는 브랜드 */
export function countMatches(tracks: Track[], brands: Brand[], view: Brand[], store: MatchStore, overrides: OverrideStore): MatchCounts {
  const counts: MatchCounts = { total: tracks.length, done: 0, found: 0, none: 0, failed: 0 };
  for (const track of tracks) {
    const key = trackKey(track);
    const entry = store[key];
    if (!entry || entry.v !== MATCHER_VERSION || !brands.every((b) => entry[b])) continue;
    counts.done++;
    if (brands.some((b) => entry[b]?.error && !entry[b]?.best)) counts.failed++;
    const shown = view.map((b) => resolveNumber(key, b, store, overrides));
    if (shown.some(hasNumber)) counts.found++;
    else if (shown.every((r) => r.status === "none")) counts.none++;
  }
  return counts;
}
