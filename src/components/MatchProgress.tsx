"use client";

import { useEffect, useState } from "react";
import { matchQueue } from "@/lib/client/match-queue";
import type { MatchCounts } from "@/lib/client/match-store";
import { useT } from "@/lib/i18n/react";
import type { Track } from "@/lib/types";

/** 이 시간 동안 끝난 곡이 하나도 없으면 서버를 기다리는 중이라고 알린다 */
const SLOW_MS = 8000;

interface Props {
  counts: MatchCounts;
  /** 지금 찾고 있는 곡 */
  current?: Track;
  running: boolean;
  error: string | null;
}

/** 번호 찾기 진행 상황 */
export function MatchProgress({ counts, current, running, error }: Props) {
  const { t } = useT();
  const { total, done, found, none, failed } = counts;
  const finished = done >= total;
  const searching = running && !finished && !error;
  const slow = useStalled(searching, done);

  if (total === 0) return null;

  const retry = (
    <button type="button" onClick={() => matchQueue.retryFailed()} className="shrink-0 px-3 text-xs">
      {t("common.retry")}
    </button>
  );

  if (error) {
    return (
      <div className="match-status flex items-center gap-3">
        <p role="alert" className="min-w-0 flex-1 text-sm text-danger">
          {t("match.stopped", { error })}
        </p>
        {retry}
      </div>
    );
  }

  const failedText = failed > 0 && <span className="text-danger">{t("match.failed", { n: failed })}</span>;
  const now =
    searching &&
    (slow ? (
      <span className="text-warn">{t("match.slow")}</span>
    ) : (
      current && <span className="min-w-0 flex-1 truncate">{t("match.now", { title: [current.title, ...current.artists.slice(0, 1)].join(" · ") })}</span>
    ));
  const tally = found + none > 0 && <span className="shrink-0">{t("match.counts", { found, none })}</span>;

  return (
    <div className="match-status space-y-2">
      <div className="flex items-center gap-3">
        <p className="min-w-0 flex-1 text-sm font-semibold">
          {/* 곡마다 바뀌는 숫자는 role="status" 밖에 두어, 읽어 주기 프로그램이 상태가 바뀔 때만 읽게 한다 */}
          <span role="status">{finished ? failedText || t("match.done", { n: total }) : t(running ? "match.progress" : "match.paused")}</span>
          {!finished && (
            <span className="num ml-2 text-accent">
              {done}/{total}
            </span>
          )}
        </p>
        {finished ? (
          failed > 0 && retry
        ) : (
          <button type="button" onClick={() => (running ? matchQueue.pause() : matchQueue.resume())} className="shrink-0 px-3 text-xs">
            {running ? t("match.pause") : t("match.resume")}
          </button>
        )}
      </div>

      {!finished && (
        <div
          className={`match-bar ${searching ? "is-searching" : ""}`}
          role="progressbar"
          aria-label={t("match.progress")}
          aria-valuenow={done}
          aria-valuemin={0}
          aria-valuemax={total}
        >
          <div style={{ width: `${(done / total) * 100}%` }} />
        </div>
      )}

      {(now || tally) && (
        <div className="flex flex-wrap justify-between gap-x-3 text-xs text-muted">
          {now}
          {tally}
        </div>
      )}

      {!finished && failed > 0 && (
        <div className="flex items-center justify-between gap-3 text-xs">
          {failedText}
          {retry}
        </div>
      )}
    </div>
  );
}

/** active인 동안 progress가 SLOW_MS 넘게 그대로인지 */
function useStalled(active: boolean, progress: number): boolean {
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setStalled(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setStalled(false);
    };
  }, [active, progress]);
  return stalled;
}
