"use client";

import type { SongMeta } from "@/lib/client/song-meta";
import { useT } from "@/lib/i18n/react";
import { nichenessLabel } from "@/lib/insights/popularity";
import { difficultyKey, type SingAlong } from "@/lib/insights/types";

const DIFFICULTY_STYLE: Record<number, string> = {
  1: "border-ok/40 text-ok",
  2: "border-ok/30 text-ok/90",
  3: "border-line text-muted",
  4: "border-warn/40 text-warn",
  5: "border-danger/50 text-danger",
};

const SING_ALONG_STYLE: Record<SingAlong, string> = {
  everyone: "border-accent/50 text-accent",
  many: "border-accent/30 text-accent/80",
  some: "border-line text-muted",
  fans: "border-line text-muted/70",
};

/** 목록 한 줄의 난이도·대중성 꼬리표 */
export function SongBadges({ meta }: { meta: SongMeta }) {
  const { t } = useT();
  const { difficulty, singAlong } = meta;
  const badge = "rounded-full border px-1.5 py-px text-[11px] leading-4";
  const unknown = "border-line text-muted";
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      <span
        className={`${badge} ${difficulty === null ? unknown : DIFFICULTY_STYLE[difficulty]}`}
        title={difficulty === null ? undefined : t(meta.difficultyIsMine ? "badge.mineTitle" : "badge.aiTitle")}
      >
        {t("info.difficulty")} {difficulty === null ? t("badge.unknown") : `${difficulty}/5 · ${t(difficultyKey(difficulty))}`}
        {meta.difficultyIsMine && t("badge.mine")}
      </span>
      <span className={`${badge} ${singAlong ? SING_ALONG_STYLE[singAlong] : unknown}`} title={t("info.nicheHelp")}>
        Nicheness {nichenessLabel(singAlong, t)}
      </span>
      {meta.chart && <span className={`${badge} border-accent/30 text-accent`}>{t("badge.chart", { rank: meta.chart[0] })}</span>}
    </span>
  );
}
