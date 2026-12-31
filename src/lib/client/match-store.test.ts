import { describe, expect, it } from "vitest";
import type { BrandMatch, KaraokeSong, Track } from "@/lib/types";
import { countMatches, dropErrors, hasNumber, isFresh, mergeResults, pruneStore, resolveNumber, trackKey, type MatchStore } from "./match-store";

// 저장·표시 규칙 확인용 테스트 데이터 (실제 노래방 번호 아님)
const song: KaraokeSong = { brand: "tj", no: "12345", title: "곡", singer: "가수" };
const found: BrandMatch = { best: song, score: 0.95, confidence: "high", candidates: [song] };
const maybe: BrandMatch = { ...found, confidence: "low" };
const none: BrandMatch = { best: null, score: 0, confidence: "none", candidates: [] };
const failed: BrandMatch = { ...none, error: "노래방 검색에 연결하지 못했어요." };

describe("trackKey", () => {
  it("공백·대소문자·가수 순서가 달라도 같은 키", () => {
    expect(trackKey({ title: "Love Wins All", artists: ["IU", "B"] })).toBe(trackKey({ title: "love wins all", artists: ["b", "iu"] }));
  });
});

describe("mergeResults / isFresh", () => {
  it("결과를 저장하고, 오류였던 브랜드는 다시 찾게 한다", () => {
    const store = mergeResults({}, [{ key: "a", tj: found, ky: failed }]);
    expect(isFresh(store.a, ["tj"])).toBe(true);
    expect(isFresh(store.a, ["tj", "ky"])).toBe(false);
  });

  it("버전이 다른 예전 결과는 버린다", () => {
    const store: MatchStore = { a: { v: 0, at: Date.now(), tj: { best: song, confidence: "high", candidates: [] } } };
    expect(isFresh(store.a, ["tj"])).toBe(false);
  });

  it("dropErrors는 오류였던 브랜드만 지우고, 남는 결과가 없으면 곡을 지운다", () => {
    const store = dropErrors(mergeResults({}, [{ key: "half", tj: found, ky: failed }, { key: "all", tj: failed, ky: failed }, { key: "ok", tj: none, ky: none }]));
    expect(store.half.tj?.best).toEqual(song);
    expect(store.half).not.toHaveProperty("ky");
    expect(store).not.toHaveProperty("all");
    expect(isFresh(store.ok, ["tj", "ky"])).toBe(true);
  });

  it("오래된 항목부터 지운다", () => {
    const big: MatchStore = {};
    for (let i = 0; i < 6005; i++) big[`k${i}`] = { v: 1, at: i, tj: { best: null, confidence: "none", candidates: [] } };
    const pruned = pruneStore(big);
    expect(Object.keys(pruned)).toHaveLength(6000);
    expect(pruned.k0).toBeUndefined();
    expect(pruned.k6004).toBeDefined();
  });
});

describe("resolveNumber", () => {
  const store = mergeResults({}, [
    { key: "found", tj: found },
    { key: "maybe", tj: maybe },
    { key: "none", tj: none },
    { key: "failed", tj: failed },
  ]);

  it("상태를 구분한다", () => {
    expect(resolveNumber("found", "tj", store, {}).status).toBe("found");
    expect(resolveNumber("maybe", "tj", store, {}).status).toBe("maybe");
    expect(resolveNumber("none", "tj", store, {}).status).toBe("none");
    expect(resolveNumber("failed", "tj", store, {}).status).toBe("error");
    expect(resolveNumber("unknown", "tj", store, {}).status).toBe("pending");
  });

  it("직접 고른 번호가 자동 결과보다 앞선다", () => {
    const manual = { ...song, no: "99999" };
    expect(resolveNumber("none", "tj", store, { none: { tj: manual } })).toMatchObject({ status: "manual", song: manual });
    expect(resolveNumber("found", "tj", store, { found: { tj: null } }).status).toBe("none");
  });

  it("번호가 있는 상태만 hasNumber", () => {
    expect(hasNumber(resolveNumber("found", "tj", store, {}))).toBe(true);
    expect(hasNumber(resolveNumber("maybe", "tj", store, {}))).toBe(true);
    expect(hasNumber(resolveNumber("none", "tj", store, {}))).toBe(false);
  });
});

describe("countMatches", () => {
  const track = (title: string): Track => ({ id: title, source: "paste", title, artists: [] });
  const store = mergeResults({}, [
    { key: "both|", tj: found, ky: found },
    { key: "tjonly|", tj: found, ky: none },
    { key: "nowhere|", tj: none, ky: none },
    { key: "kyfailed|", tj: none, ky: failed },
  ]);
  const tracks = ["both", "tjonly", "nowhere", "kyfailed", "waiting"].map(track);

  it("확인한 곡, 번호가 있는 곡, 없는 곡, 확인하지 못한 곡을 센다", () => {
    expect(countMatches(tracks, ["tj", "ky"], ["tj", "ky"], store, {})).toEqual({ total: 5, done: 4, found: 2, none: 1, failed: 1 });
  });

  it("번호가 있는지는 화면에 보이는 브랜드로만 따진다", () => {
    expect(countMatches(tracks, ["tj", "ky"], ["ky"], store, {})).toMatchObject({ done: 4, found: 1, none: 2 });
  });

  it("같은 곡이 두 줄이면 두 곡으로 세고, 직접 고른 번호도 번호가 있는 곡으로 센다", () => {
    expect(countMatches([track("both"), track("Both")], ["tj", "ky"], ["tj"], store, {})).toMatchObject({ total: 2, done: 2, found: 2 });
    expect(countMatches([track("nowhere")], ["tj", "ky"], ["tj"], store, { "nowhere|": { tj: song } })).toMatchObject({ found: 1, none: 0 });
  });
});
