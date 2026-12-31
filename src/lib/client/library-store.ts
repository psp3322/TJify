"use client";

import { useSyncExternalStore } from "react";
import { describeError } from "@/lib/http";
import { t } from "@/lib/i18n";
import type { Track, TrackPage } from "@/lib/types";
import { libraryLoader } from "./library";

export interface LibraryState {
  status: "idle" | "loading" | "done" | "error";
  tracks: Track[];
  total?: number;
  /** 링크로 가져온 플레이리스트의 제목 */
  title?: string;
  error?: string;
  preview?: boolean;
  resume?: string;
}

const EMPTY: LibraryState = { status: "idle", tracks: [] };


const states = new Map<string, LibraryState>();
const listeners = new Set<() => void>();

function set(key: string, state: LibraryState) {
  states.set(key, state);
  for (const l of listeners) l();
}

export const libraryStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  get(key: string | null): LibraryState {
    return (key && states.get(key)) || EMPTY;
  },

  /** 모든 페이지를 차례로 받아 온다. 이미 받는 중이거나 받았으면 아무것도 안 한다 */
  async load(key: string, force = false, retry = false) {
    const current = states.get(key);
    if (current?.status === "loading" || (!force && current?.status === "done")) return;
    const loadPage = libraryLoader(key);
    if (!loadPage) return;

    const saved = retry && current?.resume ? current : undefined;
    const tracks = [...(saved?.tracks ?? [])];
    const seen = new Set(tracks.map((track) => track.id));
    const visited = new Set<string>();
    let cursor: string | null = saved?.resume ?? null;
    let total = saved?.total;
    let title = saved?.title;
    let preview = false;
    let active: LibraryState = { status: "loading", tracks: [...tracks], total, title };
    set(key, active);
    try {
      do {
        if (cursor) visited.add(cursor);
        const page: TrackPage = await loadPage(cursor);
        if (states.get(key) !== active) return;
        if (page.next && visited.has(page.next)) throw new Error(t("library.stalled"));
        preview = Boolean(page.preview);
        for (const t of page.tracks) {
          if (seen.has(t.id)) continue;
          seen.add(t.id);
          tracks.push(t);
        }
        total = page.total ?? total;
        title = page.title ?? title;
        cursor = page.next;
        if (cursor) {
          active = { status: "loading", tracks: [...tracks], total, title };
          set(key, active);
        }
      } while (cursor);
      set(key, { status: "done", tracks, total, title, preview });
    } catch (error) {
      if (states.get(key) !== active) return;
      set(key, {
        status: "error",
        resume: cursor ?? undefined,
        tracks,
        total,
        title,
        error: describeError(error, t("target.music")),
      });
    }
  },

  setStatic(key: string, tracks: Track[], preview = false) {
    set(key, { status: "done", tracks, total: tracks.length, preview });
  },

  forget(prefix: string) {
    for (const k of [...states.keys()]) if (k.startsWith(prefix)) states.delete(k);
    for (const l of listeners) l();
  },
};

export function useLibrary(key: string | null): LibraryState {
  return useSyncExternalStore(
    libraryStore.subscribe,
    () => libraryStore.get(key),
    () => EMPTY,
  );
}
