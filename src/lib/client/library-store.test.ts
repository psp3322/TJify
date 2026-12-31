import { beforeEach, expect, it, vi } from "vitest";
import type { TrackPage } from "@/lib/types";
import { libraryStore } from "./library-store";

const page = vi.hoisted(() => vi.fn<(cursor: string | null) => Promise<TrackPage>>());
vi.mock("./library", () => ({ libraryLoader: () => page }));

const key = "link:spotify:test";
const song = (id: string) => ({ id, title: id, artists: [], source: "spotify" as const });

beforeEach(() => {
  libraryStore.forget(key);
  page.mockReset();
});

it("reads past 5000, skips duplicates and follows empty pages", async () => {
  page.mockImplementation(async (cursor) => {
    const start = Number(cursor);
    if (start === 5000) return { tracks: [], next: "5050" };
    if (start === 5050) return { tracks: [song("0"), song("last")], next: null };
    return { tracks: Array.from({ length: 50 }, (_, i) => song(String(start + i))), next: String(start + 50) };
  });
  await libraryStore.load(key);
  expect(libraryStore.get(key).tracks).toHaveLength(5001);
  expect(libraryStore.get(key).tracks.at(-1)?.title).toBe("last");
});

it("resumes a failed page without restarting or duplicating earlier tracks", async () => {
  page.mockResolvedValueOnce({ tracks: [song("a")], next: "1" })
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ tracks: [song("a"), song("b")], next: null });
  await libraryStore.load(key);
  expect(libraryStore.get(key).status).toBe("error");
  await libraryStore.load(key, true, true);
  expect(page.mock.calls.flat()).toEqual([null, "1", "1"]);
  expect(libraryStore.get(key).tracks).toEqual([song("a"), song("b")]);
});

it("stops on a cyclic cursor", async () => {
  page.mockResolvedValue({ tracks: [], next: "loop" });
  await libraryStore.load(key);
  expect(page).toHaveBeenCalledTimes(2);
  expect(libraryStore.get(key).status).toBe("error");
});
