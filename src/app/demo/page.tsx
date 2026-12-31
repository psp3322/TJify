"use client";

import Link from "next/link";
import { useState } from "react";
import { SongBadges } from "@/components/SongBadges";
import { songMeta, sortByMeta, type SongMeta } from "@/lib/client/song-meta";
import { useT } from "@/lib/i18n/react";
import { SITE_NAME } from "@/lib/site";
import { trackKey } from "@/lib/track-key";
import type { Track } from "@/lib/types";

const samples = [
  ["여름의 끝에서", 4, 5],
  ["새벽 세 시의 우체국", 2, 1],
  ["주말의 드라이브", 1, 4],
  ["파도 너머로", 5, 3],
  ["아직 모르는 노래", null, null],
] as const;
const tracks: Track[] = [];
const meta = new Map<string, SongMeta>();
for (const [title, difficulty, popularity] of samples) {
  const track: Track = { title, id: title, source: "paste", artists: [] };
  const key = trackKey(track);
  tracks.push(track);
  meta.set(key, songMeta(track, key, {
    insights: { [key]: { at: 0, insight: { difficulty, popularity, tags: [] } } },
    myDifficulty: {}, matches: {}, overrides: {}, chart: null,
  }));
}

const modes = ["popular", "niche", "easy", "hard"] as const;

export default function Demo() {
  const { t, lang } = useT();
  const [mode, setMode] = useState<typeof modes[number]>("popular");
  return (
    <main className="mx-auto max-w-xl space-y-5 px-5 py-8">
      <header className="space-y-2">
        <h1 className="text-2xl font-black">{SITE_NAME}<span className="text-accent">.</span></h1>
        <p className="text-sm text-muted">{lang === "ko"
          ? "가상 곡과 예시 점수로 정렬을 바꿔 보세요. Nicheness가 높을수록 취향을 타는 곡이에요."
          : "Try sorting these fictional songs and sample scores. Higher Nicheness means a narrower audience."}</p>
      </header>
      <div className="flex flex-wrap gap-2">
        {modes.map((value) => (
          <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)}
            className="rounded-full bg-surface-2 px-3 py-2 text-sm aria-pressed:bg-ink aria-pressed:text-bg">
            {t(`sort.${value}`)}
          </button>
        ))}
      </div>
      <ol className="divide-y divide-line rounded-2xl border border-line bg-surface px-4">
        {sortByMeta(tracks, mode, meta).map((track) => (
          <li key={track.id} className="py-4">
            <strong>{track.title}</strong>
            <SongBadges meta={meta.get(trackKey(track))!} />
          </li>
        ))}
      </ol>
      <Link href="/" className="block rounded-xl bg-accent p-3 text-center font-bold text-bg">
        {lang === "ko" ? "내 플레이리스트로 시작하기" : "Try my own playlist"}
      </Link>
    </main>
  );
}
