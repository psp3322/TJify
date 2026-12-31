import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MATCH_CONCURRENCY } from "@/lib/constants";
import type { BrandMatch, MatchRequestItem, MatchResult, Track } from "@/lib/types";
import { STORAGE_KEYS } from "./storage";

const service = vi.hoisted(() => ({ matchTrack: vi.fn<(item: MatchRequestItem) => Promise<MatchResult>>() }));
const providers = vi.hoisted(() => ({ retryKaraokeServer: vi.fn() }));
vi.mock("@/lib/karaoke/service", () => service);
vi.mock("@/lib/karaoke/providers", () => providers);

// 저장·표시 규칙 확인용 테스트 데이터 (실제 노래방 번호 아님)
const found = (no: string): BrandMatch => {
  const song = { brand: "tj" as const, no, title: "곡", singer: "가수" };
  return { best: song, score: 1, confidence: "high", candidates: [song] };
};
const failed: BrandMatch = { best: null, score: 0, confidence: "none", candidates: [], error: "연결 실패" };

const songs = (n: number): Track[] => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, source: "paste", title: `곡${i}`, artists: [] }));
const key = (i: number) => `곡${i}|`;

/** 요청을 붙잡아 두었다가 원하는 곡부터 끝낸다 */
let waiting: Map<string, (result: Pick<MatchResult, "tj" | "ky">) => void>;
let saved: Map<string, string>;

async function finish(i: number, result: Pick<MatchResult, "tj" | "ky"> = { tj: found("1"), ky: found("2") }) {
  waiting.get(key(i))!(result);
  waiting.delete(key(i));
  await vi.advanceTimersByTimeAsync(100);
}

async function openQueue() {
  vi.resetModules();
  const { matchQueue } = await import("./match-queue");
  return matchQueue;
}

beforeEach(() => {
  vi.useFakeTimers();
  waiting = new Map();
  saved = new Map();
  service.matchTrack.mockReset();
  service.matchTrack.mockImplementation((item) => new Promise((resolve) => waiting.set(item.key, (r) => resolve({ key: item.key, ...r }))));
  providers.retryKaraokeServer.mockReset();
  vi.stubGlobal("window", { localStorage: { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("한 곡이 끝날 때마다 화면에 알리고 다음 곡을 시작한다", async () => {
  const queue = await openQueue();
  queue.setWork(songs(100), ["tj", "ky"]);
  await vi.advanceTimersByTimeAsync(100);
  expect([...queue.getSnapshot().searching]).toEqual(Array.from({ length: MATCH_CONCURRENCY }, (_, i) => key(i)));
  expect(queue.getSnapshot().store).toEqual({});

  await finish(1);
  expect(Object.keys(queue.getSnapshot().store)).toEqual([key(1)]);
  expect(queue.getSnapshot().searching.has(key(1))).toBe(false);
  expect(queue.getSnapshot().searching.has(key(MATCH_CONCURRENCY))).toBe(true);
  expect(queue.getSnapshot().searching.size).toBe(MATCH_CONCURRENCY);
});

it("긴 목록이 한꺼번에 실패해도 오래 걸리지 않고, 화면은 한 번만 다시 그린다", async () => {
  service.matchTrack.mockImplementation(async (item) => ({ key: item.key, tj: failed, ky: failed }));
  const queue = await openQueue();
  const listener = vi.fn();
  queue.subscribe(listener);
  queue.setWork(songs(5000), ["tj", "ky"]);
  await vi.advanceTimersByTimeAsync(1000);
  expect(Object.keys(queue.getSnapshot().store)).toHaveLength(5000);
  expect(listener).toHaveBeenCalledTimes(1);
});

it("일시정지하면 새 곡을 시작하지 않고, 계속하면 이어서 찾는다", async () => {
  const queue = await openQueue();
  queue.setWork(songs(10), ["tj", "ky"]);
  queue.pause();
  await finish(0);
  expect(service.matchTrack).toHaveBeenCalledTimes(MATCH_CONCURRENCY);
  queue.resume();
  expect(service.matchTrack).toHaveBeenCalledTimes(MATCH_CONCURRENCY + 1);
});

it("다시 시도하면 오류였던 브랜드만 비우고 바로 다시 찾는다", async () => {
  const queue = await openQueue();
  queue.setWork(songs(1), ["tj", "ky"]);
  await finish(0, { tj: found("1"), ky: failed });
  expect(queue.getSnapshot().store[key(0)].ky?.error).toBe("연결 실패");
  expect(queue.getSnapshot().searching.size).toBe(0);

  queue.retryFailed();
  expect(providers.retryKaraokeServer).toHaveBeenCalledOnce();
  expect(queue.getSnapshot().store[key(0)].tj?.best?.no).toBe("1");
  expect(queue.getSnapshot().store[key(0)].ky).toBeUndefined();
  expect(queue.getSnapshot().searching.has(key(0))).toBe(true);
});

it("지난 방문 때 오류로 끝난 곡은 찾은 적 없는 곡으로 시작한다", async () => {
  const error = { best: null, confidence: "none", candidates: [], error: "연결 실패" };
  saved.set(STORAGE_KEYS.matches, JSON.stringify({ [key(0)]: { v: 2, at: Date.now(), tj: error, ky: error } }));
  const queue = await openQueue();
  expect(queue.getSnapshot().store).toEqual({});
});

it("곡이 잇달아 끝나는 중에도 결과를 저장한다", async () => {
  const queue = await openQueue();
  queue.setWork(songs(40), ["tj", "ky"]);
  for (let i = 0; i < 25; i++) await finish(i);
  expect(Object.keys(JSON.parse(saved.get(STORAGE_KEYS.matches)!)).length).toBeGreaterThan(10);
});
