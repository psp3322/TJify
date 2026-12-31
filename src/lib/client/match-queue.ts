"use client";

import { useSyncExternalStore } from "react";
import { MATCH_CONCURRENCY } from "@/lib/constants";
import { t } from "@/lib/i18n";
import { retryKaraokeServer } from "@/lib/karaoke/providers";
import { matchTrack } from "@/lib/karaoke/service";
import type { Brand, MatchRequestItem, MatchResult, Track } from "@/lib/types";
import { dropErrors, isFresh, mergeResults, pruneStore, trackKey, type MatchStore } from "./match-store";
import { loadJson, saveJson, STORAGE_KEYS } from "./storage";

export interface QueueSnapshot {
  store: MatchStore;
  running: boolean;
  error: string | null;
  /** 지금 찾고 있는 곡 키. 여기에도 store에도 없는 곡은 차례를 기다리는 중이다 */
  searching: ReadonlySet<string>;
}

const SERVER_SNAPSHOT: QueueSnapshot = { store: {}, running: false, error: null, searching: new Set() };

/** 결과가 한꺼번에 쏟아져도 화면은 이 간격에 한 번만 다시 그린다 */
const EMIT_MS = 100;
const SAVE_MS = 2000;

/**
 * 화면에 올라온 곡들의 노래방 번호를 위에서부터 MATCH_CONCURRENCY곡씩 찾는다 (브라우저에서 노래방 번호 API를 바로 부른다).
 * 노래방 서버가 느릴 때도 찾고 있다는 게 보이도록, 한 곡이 끝날 때마다 화면에 알리고 다음 곡을 시작한다.
 * 결과는 localStorage에 남겨서 다음 방문 때 다시 찾지 않는다.
 */
class MatchQueue {
  private store: MatchStore = {};
  private loaded = false;
  private items: MatchRequestItem[] = [];
  /** items에서 이 앞의 곡들은 더 볼 필요가 없다 (결과가 있거나 이미 찾기 시작했다) */
  private cursor = 0;
  private brands: Brand[] = [];
  /** 찾기는 끝났지만 아직 store에 합치지 않은 결과. 서버 장애로 수천 곡이 한꺼번에 끝나도 멈추지 않게 모아서 합친다 */
  private finished: MatchResult[] = [];
  private readonly attempted = new Set<string>();
  private readonly inflight = new Set<string>();
  private running = true;
  private error: string | null = null;
  private snapshot: QueueSnapshot = SERVER_SNAPSHOT;
  private readonly listeners = new Set<() => void>();
  private emitTimer: ReturnType<typeof setTimeout> | undefined;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  subscribe = (listener: () => void) => {
    this.ensureLoaded();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => {
    this.ensureLoaded();
    return this.snapshot;
  };

  getServerSnapshot = () => SERVER_SNAPSHOT;

  setWork(tracks: Track[], brands: Brand[]) {
    this.items = tracks.map((track) => ({ key: trackKey(track), title: track.title, artists: track.artists }));
    this.cursor = 0;
    this.brands = brands;
    this.pump();
  }

  pause() {
    this.running = false;
    this.emit();
  }

  resume() {
    this.running = true;
    this.error = null;
    this.pump();
    this.emit();
  }

  /** 한 곡을 처음부터 다시 찾는다 */
  rematch(key: string) {
    this.mergeFinished();
    const next = { ...this.store };
    delete next[key];
    this.store = next;
    this.attempted.delete(key);
    this.cursor = 0;
    this.scheduleSave();
    this.pump();
    this.emit();
  }

  /** 검색 오류가 났던 곡들을 다시 대기열에 올린다. 서버를 쉬게 하던 중이어도 직접 누른 것이므로 바로 요청해 본다 */
  retryFailed() {
    this.mergeFinished();
    this.store = dropErrors(this.store);
    for (const key of [...this.attempted]) {
      if (!isFresh(this.store[key], this.brands)) this.attempted.delete(key);
    }
    this.cursor = 0;
    retryKaraokeServer();
    this.resume();
  }

  private ensureLoaded() {
    if (this.loaded || typeof window === "undefined") return;
    this.loaded = true;
    // 지난 방문 때 오류로 끝난 곡은 다시 찾을 것이므로 "확인 불가"로 보여 주지 않는다
    this.store = dropErrors(loadJson<MatchStore>(STORAGE_KEYS.matches, {}));
    this.snapshot = this.makeSnapshot();
  }

  private makeSnapshot(): QueueSnapshot {
    return { store: this.store, running: this.running, error: this.error, searching: new Set(this.inflight) };
  }

  private emit() {
    clearTimeout(this.emitTimer);
    this.emitTimer = undefined;
    this.mergeFinished();
    this.snapshot = this.makeSnapshot();
    for (const l of this.listeners) l();
  }

  private emitSoon() {
    this.emitTimer ??= setTimeout(() => this.emit(), EMIT_MS);
  }

  private mergeFinished() {
    if (this.finished.length === 0) return;
    this.store = pruneStore(mergeResults(this.store, this.finished));
    this.finished = [];
    this.scheduleSave();
  }

  /** 곡이 잇달아 끝나는 동안에도 저장이 밀리지 않게, 예약된 저장이 있으면 그대로 둔다 */
  private scheduleSave() {
    this.saveTimer ??= setTimeout(() => {
      this.saveTimer = undefined;
      saveJson(STORAGE_KEYS.matches, this.store);
    }, SAVE_MS);
  }

  private nextItem(): MatchRequestItem | undefined {
    for (; this.cursor < this.items.length; this.cursor++) {
      const { key } = this.items[this.cursor];
      if (!this.inflight.has(key) && !this.attempted.has(key) && !isFresh(this.store[key], this.brands)) return this.items[this.cursor];
    }
    return undefined;
  }

  /** 빈자리만큼 다음 곡을 시작한다 */
  private pump() {
    if (typeof window === "undefined") return;
    this.ensureLoaded();
    while (this.running && !this.error && this.brands.length > 0 && this.inflight.size < MATCH_CONCURRENCY) {
      const item = this.nextItem();
      if (!item) break;
      void this.search(item);
    }
  }

  private async search(item: MatchRequestItem) {
    this.inflight.add(item.key);
    this.attempted.add(item.key);
    this.emitSoon();
    try {
      // 검색 실패는 결과의 error로 담겨 오므로, 여기서 잡히는 건 예상하지 못한 오류뿐이다
      const result = await matchTrack(item, this.brands);
      this.finished.push(result);
    } catch (error) {
      this.attempted.delete(item.key);
      this.cursor = 0;
      this.error = error instanceof Error ? error.message : t("match.unexpected");
    } finally {
      this.inflight.delete(item.key);
      this.emitSoon();
      this.pump();
    }
  }
}

export const matchQueue = new MatchQueue();

export function useMatchQueue(): QueueSnapshot {
  return useSyncExternalStore(matchQueue.subscribe, matchQueue.getSnapshot, matchQueue.getServerSnapshot);
}
