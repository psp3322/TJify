import { expect, it, vi } from "vitest";
import { UpstreamError } from "@/lib/http";
import type { KaraokeSong } from "@/lib/types";

const manana = vi.hoisted(() => ({ searchManana: vi.fn<() => Promise<KaraokeSong[]>>() }));
vi.mock("./manana", () => manana);

import { retryKaraokeServer, searchers } from "./providers";

/** 서로 다른 제목 n개를 한꺼번에 찾는다 */
const searchMany = (name: string, n: number) => Promise.allSettled(Array.from({ length: n }, (_, i) => searchers.tj.searchByTitle(`${name}${i}`)));

it("노래방 서버가 계속 실패하면 줄 서 있던 검색도 보내지 않고, 다시 시도할 때도 조금만 보내 본다", async () => {
  let active = 0;
  let peak = 0;
  manana.searchManana.mockImplementation(async () => {
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active--;
    throw new UpstreamError("down", 503);
  });

  await searchMany("처음", 50);
  expect(peak).toBe(4);
  // 여섯 번째 실패로 쉬기 시작할 때 이미 나가 있던 요청이 최대 3개
  expect(manana.searchManana.mock.calls.length).toBeLessThanOrEqual(9);

  manana.searchManana.mockClear();
  await searchMany("쉬는중", 50);
  expect(manana.searchManana).not.toHaveBeenCalled();

  retryKaraokeServer();
  await searchMany("다시", 50);
  expect(manana.searchManana.mock.calls.length).toBeLessThanOrEqual(4);
});
