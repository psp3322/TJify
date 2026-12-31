"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useSiteStatus } from "@/hooks/useSiteStatus";
import { loginErrorMessage } from "@/lib/auth/errors";
import { completeLogin, disconnect as disconnectAccount, readOAuthResponse, startLogin, type LoginOutcome } from "@/lib/client/auth";
import { libraryStore, useLibrary } from "@/lib/client/library-store";
import { useTjChart } from "@/lib/client/chart-store";
import { insightQueue, useInsights } from "@/lib/client/insight-queue";
import { matchQueue, useMatchQueue } from "@/lib/client/match-queue";
import { countMatches, hasNumber, resolveNumber, trackKey, type MatchStore, type OverrideStore } from "@/lib/client/match-store";
import { insightEngine, settingsStore } from "@/lib/client/settings";
import { songMeta, sortByMeta, type SongMeta } from "@/lib/client/song-meta";
import {
  myDifficultyStore,
  overridesStore,
  pasteStore,
  prefsStore,
  rememberLink,
  setLinkTitle,
  sungStore,
  updatePrefs,
  type BrandView,
  type SortMode,
} from "@/lib/client/stores";
import { useStoredValue } from "@/lib/client/stored-value";
import { siteUrl } from "@/lib/config";
import { setLang, type Lang, type MessageKey, type Translate } from "@/lib/i18n";
import { useT } from "@/lib/i18n/react";
import { canonicalLinkUrl, isPlaylistLink, parsePlaylistLink, type PlaylistLink } from "@/lib/playlist-link";
import { SITE_NAME } from "@/lib/site";
import { compact } from "@/lib/text/normalize";
import { parsePastedList } from "@/lib/text/paste-import";
import { BRANDS, type Brand, type Track } from "@/lib/types";
import Link from "next/link";
import { BitmapCover } from "./BitmapCover";
import { AboutSection } from "./AboutSection";
import { ConnectBar } from "./ConnectBar";
import { LinkImport } from "./LinkImport";
import { MatchProgress } from "./MatchProgress";
import { PastePanel } from "./PastePanel";
import { forgetPlaylists, PlaylistPicker, type PlaylistSelection } from "./PlaylistPicker";
import { RandomPick } from "./RandomPick";
import { SettingsPanel } from "./SettingsPanel";
import { SpotifyFile } from "./SpotifyFile";
import { TrackList } from "./TrackList";
import { TrackSheet } from "./TrackSheet";

type TabKey = "link" | "spotify" | "youtube" | "playlists" | "paste";

const TABS: Array<{ key: TabKey; label: MessageKey }> = [
  { key: "link", label: "tab.link" },
  { key: "spotify", label: "tab.spotify" },
  { key: "youtube", label: "tab.youtube" },
  { key: "playlists", label: "tab.playlists" },
  { key: "paste", label: "tab.paste" },
];

const RECENT_MS = 14 * 24 * 60 * 60 * 1000;
/** 번호는 TJ·금영 둘 다 찾고, 화면에는 고른 브랜드만 보여 준다 */
const ALL_BRANDS: Brand[] = [...BRANDS];

let oauthReturn: Promise<LoginOutcome | null> | undefined;

/** 로그인 화면에서 돌아왔으면 한 번만 마무리한다 (개발 모드에서 effect가 두 번 돌아도 같은 결과를 쓴다) */
function finishOAuthReturn(): Promise<LoginOutcome | null> {
  if (!oauthReturn) {
    const response = readOAuthResponse(window.location.search, window.location.hash);
    oauthReturn = response ? completeLogin(response) : Promise.resolve(null);
  }
  return oauthReturn;
}

function sortTracks(tracks: Track[], mode: "title" | "artist"): Track[] {
  const pick = mode === "title" ? (t: Track) => t.title : (t: Track) => t.artists[0] ?? "";
  return [...tracks].sort((a, b) => pick(a).localeCompare(pick(b), "ko"));
}

function availableIn(key: string, brands: Brand[], store: MatchStore, overrides: OverrideStore) {
  return brands.some((b) => hasNumber(resolveNumber(key, b, store, overrides)));
}

export default function TjifyApp() {
  const { t, lang } = useT();
  const s = useSiteStatus();
  const settings = useStoredValue(settingsStore);
  const prefs = useStoredValue(prefsStore);
  const overrides = useStoredValue(overridesStore);
  const sung = useStoredValue(sungStore);
  const pasteText = useStoredValue(pasteStore);
  const queue = useMatchQueue();
  const params = useSearchParams();
  const router = useRouter();

  const [tabChoice, setTabChoice] = useState<TabKey | null>(null);
  const [playlist, setPlaylist] = useState<PlaylistSelection | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Track | null>(null);
  const [random, setRandom] = useState<{ track: Track | null; pool: number } | null>(null);

  const insights = useInsights();
  const chart = useTjChart();
  const myDifficulty = useStoredValue(myDifficultyStore);

  const connected = { spotify: Boolean(s?.spotify.connected), youtube: Boolean(s?.google.connected) };
  const configured = { spotify: Boolean(s?.spotify.configured), youtube: Boolean(s?.google.configured) };
  const aiEnabled = Boolean(s?.ai);
  // 연결 설정이 없는 기능은 탭 자체를 숨겨서 링크·붙여넣기만 있는 깔끔한 사이트로 보이게 한다
  const tabs = TABS.filter(
    (t) =>
      (t.key !== "spotify" || configured.spotify) &&
      (t.key !== "youtube" || configured.youtube) &&
      (t.key !== "playlists" || configured.spotify || configured.youtube),
  );
  const justConnected = params.get("connected");
  // 링크로 연 목록은 주소(?import=)에 남겨서 새로고침하거나 공유해도 같은 목록이 열리게 한다
  const importParam = params.get("import");
  const activeLink = useMemo(() => {
    const parsed = importParam ? parsePlaylistLink(importParam) : null;
    return isPlaylistLink(parsed) ? parsed : null;
  }, [importParam]);
  const tab: TabKey =
    tabChoice ??
    (activeLink
      ? "link"
      : justConnected === "google"
        ? "youtube"
        : justConnected === "spotify" || connected.spotify
          ? "spotify"
          : connected.youtube
            ? "youtube"
            : "link");

  const brands = ALL_BRANDS;
  const viewBrands = useMemo(() => (prefs.brandView === "both" ? brands : brands.filter((b) => b === prefs.brandView)), [brands, prefs.brandView]);

  let libKey: string | null;
  if (tab === "link") libKey = activeLink ? `link:${activeLink.source}:${activeLink.id}` : null;
  else if (tab === "spotify") libKey = connected.spotify ? "spotify:liked" : null;
  else if (tab === "youtube") libKey = connected.youtube ? "youtube:liked" : null;
  else if (tab === "playlists") libKey = playlist ? `${playlist.source}:playlist:${playlist.id}` : null;
  else libKey = "paste";
  const library = useLibrary(libKey);

  useEffect(() => {
    if (libKey && libKey !== "paste") void libraryStore.load(libKey);
  }, [libKey]);

  // 로그인 화면에서 돌아왔으면 토큰을 저장하고, 주소에 남은 OAuth 값은 결과 알림으로 바꾼다
  useEffect(() => {
    let alive = true;
    void finishOAuthReturn().then((outcome) => {
      if (!alive || !outcome) return;
      const query = outcome.ok ? `connected=${outcome.provider}` : `error=${outcome.error}${outcome.provider ? `&provider=${outcome.provider}` : ""}`;
      router.replace(`/?${query}`, { scroll: false });
    });
    return () => {
      alive = false;
    };
  }, [router]);

  // 링크 기록에 플레이리스트 제목을 채워 둔다
  useEffect(() => {
    if (activeLink && library.title) setLinkTitle(activeLink, library.title);
  }, [activeLink, library.title]);

  const openLink = (link: PlaylistLink) => {
    rememberLink(link, Date.now());
    setTabChoice("link");
    router.replace(`/?import=${encodeURIComponent(canonicalLinkUrl(link))}`, { scroll: false });
  };

  // 저장해 둔 붙여넣기 목록 복원
  useEffect(() => {
    if (tab === "paste" && pasteText && libraryStore.get("paste").status === "idle") {
      libraryStore.setStatic("paste", parsePastedList(pasteText, prefs.pasteOrder));
    }
  }, [tab, pasteText, prefs.pasteOrder]);

  const baseTracks = useMemo(() => {
    let list = library.tracks;
    if (libKey?.startsWith("youtube") && prefs.musicOnly) list = list.filter((t) => t.isMusic !== false);
    // 번호·난이도는 화면에 보이는 순서대로 찾는다. 결과에 따라 바뀌는 정렬(난이도·인기)은 대기열 순서에 쓰지 않는다
    return prefs.sort === "title" || prefs.sort === "artist" ? sortTracks(list, prefs.sort) : list;
  }, [library.tracks, libKey, prefs.musicOnly, prefs.sort]);

  useEffect(() => {
    matchQueue.setWork(baseTracks, brands);
  }, [baseTracks, brands]);

  const engine = useMemo(() => insightEngine(settings), [settings]);
  useEffect(() => {
    insightQueue.setWork(baseTracks, engine);
  }, [baseTracks, engine]);

  // 화면 언어를 html lang에도 맞춰 둔다 (읽어 주기 프로그램과 번역기가 참고한다)
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const metaByKey = useMemo(() => {
    const map = new Map<string, SongMeta>();
    const sources = { insights: insights.store, myDifficulty, chart, matches: queue.store, overrides };
    for (const t of baseTracks) {
      const key = trackKey(t);
      if (!map.has(key)) map.set(key, songMeta(t, key, sources));
    }
    return map;
  }, [baseTracks, insights.store, myDifficulty, chart, queue.store, overrides]);

  const rows = useMemo(() => {
    const q = compact(query);
    const filtered = baseTracks.filter((t) => {
      if (q && !compact(`${t.title} ${t.artists.join(" ")}`).includes(q)) return false;
      const key = trackKey(t);
      if (prefs.onlyAvailable && !availableIn(key, viewBrands, queue.store, overrides)) return false;
      if (prefs.onlySingAlong) {
        const level = metaByKey.get(key)?.singAlong;
        if (level !== "everyone" && level !== "many") return false;
      }
      return true;
    });
    return sortByMeta(filtered, prefs.sort, metaByKey);
  }, [baseTracks, query, prefs.onlyAvailable, prefs.onlySingAlong, prefs.sort, viewBrands, queue.store, overrides, metaByKey]);

  const insightProgress = useMemo(() => {
    if (!aiEnabled) return null;
    const keys = new Set(baseTracks.map(trackKey));
    let done = 0;
    for (const k of keys) if (insights.store[k]) done++;
    return { done, total: keys.size };
  }, [aiEnabled, baseTracks, insights.store]);

  const matchCounts = useMemo(
    () => countMatches(baseTracks, brands, viewBrands, queue.store, overrides),
    [baseTracks, brands, viewBrands, queue.store, overrides],
  );
  const searchingTrack = useMemo(
    () => (queue.searching.size > 0 ? baseTracks.find((track) => queue.searching.has(trackKey(track))) : undefined),
    [baseTracks, queue.searching],
  );

  const pickRandom = () => {
    const now = Date.now();
    // 검색어·필터("다 같이 부를 노래만" 등)를 건 목록 안에서 고른다
    const pool = rows.filter((t) => {
      const key = trackKey(t);
      const recentlySung = (sung[key] ?? []).some((at) => now - at < RECENT_MS);
      return !recentlySung && availableIn(key, viewBrands, queue.store, overrides);
    });
    setRandom({ track: pool.length ? pool[Math.floor(Math.random() * pool.length)] : null, pool: pool.length });
  };

  const disconnect = (provider: "spotify" | "google") => {
    disconnectAccount(provider);
    libraryStore.forget(provider === "spotify" ? "spotify:" : "youtube:");
    if (provider === "spotify") libraryStore.forget("link:spotify:");
    forgetPlaylists(provider === "spotify" ? "spotify" : "youtube");
    if (playlist && (playlist.source === "spotify") === (provider === "spotify")) setPlaylist(null);
  };

  const loginError = loginErrorMessage(params.get("error"), t);
  const providerName = (p: string | null) => (p === "spotify" ? "Spotify" : "YouTube");
  const notice = loginError
    ? { tone: "error" as const, text: `${providerName(params.get("provider"))}: ${loginError}` }
    : justConnected
      ? { tone: "ok" as const, text: t("notice.connected", { provider: providerName(justConnected) }) }
      : null;


  const anyConnected = connected.spotify || connected.youtube;
  const showList = libKey !== null;

  return (
    <div className="deck mx-auto flex min-h-dvh w-full max-w-4xl flex-col gap-4 px-3 pt-5 pb-16 sm:px-6">
      <header className="player">
        <div className="title-strip"><span aria-hidden />{SITE_NAME.toUpperCase()}<span aria-hidden /></div>
        {showList || tab !== "link" ? (
          <Link href="/" onClick={() => setTabChoice("link")} className="mini-cover">
            {SITE_NAME}<span>.</span>
          </Link>
        ) : <BitmapCover caption={t("site.tagline")} />}
        <div className="controls flex flex-wrap items-center gap-1">
          <div className="levels" aria-hidden>
            {[2,4,7,5,3,4,2,5,8,6,3,5,6,4,3,1,4,6,5,2,4,7,4,2].map((n,i) =>
              <i key={i} style={{ height: n * 3 }} />)}
          </div>
          <BrandToggle t={t} value={prefs.brandView} brands={brands} onChange={(brandView) => updatePrefs({ brandView })} />
          <LangToggle t={t} lang={lang} />
        </div>
      </header>

      {notice && (
        <div
          role="status"
          className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${
            notice.tone === "error" ? "border-danger/40 bg-danger/10" : "border-ok/40 bg-ok/10"
          }`}
        >
          <span className="flex-1">{notice.text}</span>
          <button
            type="button"
            onClick={() => {
              // 주소의 connected 값이 사라져도 지금 보던 탭과 열어 둔 링크는 유지한다
              setTabChoice(tab);
              router.replace(importParam ? `/?import=${encodeURIComponent(importParam)}` : "/", { scroll: false });
            }}
            className="text-muted hover:text-ink"
            aria-label={t("notice.dismiss")}
          >
            ×
          </button>
        </div>
      )}

      {(configured.spotify || configured.youtube) && <ConnectBar session={s} onDisconnect={disconnect} />}

      <nav className="source-tabs" aria-label={t("tab.navAria")}>
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              onClick={() => setTabChoice(item.key)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm transition-colors ${
                tab === item.key ? "bg-ink font-semibold text-bg" : "text-muted hover:bg-surface hover:text-ink"
              }`}
            >
              {t(item.label)}
            </button>
          ))}
        </div>
      </nav>

      <main className="flex flex-col gap-4">
        {tab === "link" && (
          <>
            <LinkImport session={s} onImport={openLink} />
            {activeLink && (
              <LinkHeader
                key={libKey}
                t={t}
                link={activeLink}
                title={library.title}
                onReload={() => libKey && libraryStore.load(libKey, true)}
                loading={library.status === "loading"}
                failed={library.status === "error"}
              />
            )}
          </>
        )}
        {tab === "spotify" && !connected.spotify && (
          <ConnectPrompt t={t} provider="spotify" configured={s?.spotify.configured} loading={!s} anyConnected={anyConnected} onLink={() => setTabChoice("link")} />
        )}
        {tab === "youtube" && !connected.youtube && (
          <ConnectPrompt t={t} provider="google" configured={s?.google.configured} loading={!s} anyConnected={anyConnected} onLink={() => setTabChoice("link")} />
        )}
        {tab === "playlists" &&
          (playlist ? (
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setPlaylist(null)} className="rounded-full border border-line px-3 py-1 text-sm text-muted hover:text-ink">
                {t("picker.back")}
              </button>
              <h2 className="truncate font-semibold">{playlist.name}</h2>
            </div>
          ) : (
            <PlaylistPicker connected={connected} onSelect={setPlaylist} />
          ))}
        {tab === "paste" && (
          <PastePanel key={pasteText ? "saved" : "empty"} order={prefs.pasteOrder} savedText={pasteText} count={library.tracks.length} onLink={openLink} />
        )}

        {showList && (
          <>
            {/* 휴대폰 첫 화면에서도 번호를 찾고 있는지 보이게 목록 맨 위에 둔다 */}
            <MatchProgress counts={matchCounts} current={searchingTrack} running={queue.running} error={queue.error} />
            {insightProgress && insightProgress.total > 0 && (
              <InsightStatus t={t} done={insightProgress.done} total={insightProgress.total} error={insights.error} />
            )}
            {(library.tracks.length > 0 || library.status === "loading") && (
              <Toolbar
                t={t}
                query={query}
                onQuery={setQuery}
                onlyAvailable={prefs.onlyAvailable}
                onlySingAlong={prefs.onlySingAlong}
                musicOnly={prefs.musicOnly}
                sort={prefs.sort}
                showMusicFilter={Boolean(libKey?.startsWith("youtube"))}
                shown={rows.length}
                total={baseTracks.length}
                onRandom={pickRandom}
              />
            )}
            <LibraryStatus
              t={t}
              status={library.status}
              loaded={library.tracks.length}
              total={library.total}
              error={library.error}
              onRetry={() => libKey && libraryStore.load(libKey, true, true)}
            />
            {tab === "link" && activeLink?.source === "spotify" && libKey && (
              <>
                {library.status === "done" && (
                  <p className="text-sm text-muted">
                    {t(library.preview ? "library.partial" : "library.imported", { n: library.tracks.length })}
                  </p>
                )}
                {(library.preview || library.status === "error") && (
                  <SpotifyFile key={libKey} id={activeLink.id} libraryKey={libKey} />
                )}
              </>
            )}
            {rows.length === 0 && library.status === "done" && (
              <p className="py-10 text-center text-muted">{baseTracks.length === 0 ? t("list.noSongs") : t("list.noMatch")}</p>
            )}
            <TrackList
              key={`${libKey}|${query}|${prefs.sort}|${prefs.onlyAvailable}|${prefs.onlySingAlong}`}
              tracks={rows}
              brands={viewBrands}
              store={queue.store}
              searching={queue.searching}
              overrides={overrides}
              sung={sung}
              meta={metaByKey}
              onSelect={setSelected}
            />
          </>
        )}
      </main>

      <div className="utilities">
        <SettingsPanel />
        <Link className="demo-link" href="/demo/">{lang === "ko" ? "예시 곡 보기" : "Try sample songs"} ↗</Link>
      </div>

      <AboutSection aiEnabled={aiEnabled} />

      <footer className="border-t border-line pt-4 text-xs leading-relaxed text-muted">
        {t("footer.disclaimer")}{" "}
        <a href="https://github.com/psp3322/TJify" target="_blank" rel="noreferrer" className="underline underline-offset-2">
          GitHub
        </a>
      </footer>

      {selected && (
        <TrackSheet
          track={selected}
          brands={viewBrands}
          store={queue.store}
          searching={queue.searching}
          overrides={overrides}
          sung={sung}
          meta={metaByKey.get(trackKey(selected))}
          aiEnabled={aiEnabled}
          aiPending={insights.running}
          onClose={() => setSelected(null)}
        />
      )}
      {random && (
        <RandomPick
          track={random.track}
          poolSize={random.pool}
          brands={viewBrands}
          store={queue.store}
          searching={queue.searching}
          overrides={overrides}
          meta={random.track ? metaByKey.get(trackKey(random.track)) : undefined}
          onReroll={pickRandom}
          onClose={() => setRandom(null)}
        />
      )}
    </div>
  );
}

function LangToggle({ t, lang }: { t: Translate; lang: Lang }) {
  return (
    <button
      type="button"
      onClick={() => setLang(lang === "ko" ? "en" : "ko")}
      aria-label={t("lang.switchAria")}
      lang={lang === "ko" ? "en" : "ko"}
      className="rounded-full border border-line px-3 py-1 text-sm text-muted hover:text-ink"
    >
      {t("lang.switch")}
    </button>
  );
}

function BrandToggle({ t, value, brands, onChange }: { t: Translate; value: BrandView; brands: Brand[]; onChange(v: BrandView): void }) {
  if (brands.length < 2) return null;
  const options: Array<{ v: BrandView; label: string }> = [
    { v: "both", label: t("brand.both") },
    { v: "tj", label: t("brand.tj") },
    { v: "ky", label: t("brand.ky") },
  ];
  return (
    <div className="flex rounded-full border border-line p-0.5 text-sm" role="radiogroup" aria-label={t("brand.groupAria")}>
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          role="radio"
          aria-checked={value === o.v}
          onClick={() => onChange(o.v)}
          className={`rounded-full px-3 py-1 ${value === o.v ? "bg-surface-2 font-semibold" : "text-muted hover:text-ink"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Toolbar(props: {
  t: Translate;
  query: string;
  onQuery(q: string): void;
  onlyAvailable: boolean;
  onlySingAlong: boolean;
  musicOnly: boolean;
  sort: SortMode;
  showMusicFilter: boolean;
  /** 찾기·필터를 거쳐 목록에 보이는 곡 수 */
  shown: number;
  total: number;
  onRandom(): void;
}) {
  const { t, shown, total } = props;
  return (
    <div className="toolbar flex flex-col gap-2">
      <div className="flex gap-2">
        <input
          type="search"
          value={props.query}
          onChange={(e) => props.onQuery(e.target.value)}
          placeholder={t("toolbar.search")}
          aria-label={t("toolbar.searchAria")}
          className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-muted"
        />
        <button type="button" onClick={props.onRandom} className="shrink-0 rounded-xl bg-accent px-3 py-2 text-sm font-semibold text-black hover:brightness-110">
          {t("toolbar.random")}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={props.onlyAvailable} onChange={(e) => updatePrefs({ onlyAvailable: e.target.checked })} className="accent-accent" />
          {t("toolbar.onlyAvailable")}
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={props.onlySingAlong} onChange={(e) => updatePrefs({ onlySingAlong: e.target.checked })} className="accent-accent" />
          {t("toolbar.onlySingAlong")}
        </label>
        {props.showMusicFilter && (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={props.musicOnly} onChange={(e) => updatePrefs({ musicOnly: e.target.checked })} className="accent-accent" />
            {t("toolbar.musicOnly")}
          </label>
        )}
        <div className="flex flex-1 items-center justify-between gap-3 sm:justify-end">
          <span role="status" className={shown < total ? "text-ink" : undefined}>
            {shown < total ? t("toolbar.shown", { shown, total }) : t("common.songs", { n: total })}
          </span>
          <label className="flex items-center gap-1.5">
            {t("toolbar.sort")}
            <select
              value={props.sort}
              onChange={(e) => updatePrefs({ sort: e.target.value as SortMode })}
              className="rounded-lg border border-line bg-surface px-2 py-1 text-ink"
            >
              <option value="default">{t("sort.default")}</option>
              <option value="title">{t("sort.title")}</option>
              <option value="artist">{t("sort.artist")}</option>
              <option value="easy">{t("sort.easy")}</option>
              <option value="hard">{t("sort.hard")}</option>
              <option value="popular">{t("sort.popular")}</option>
              <option value="niche">{t("sort.niche")}</option>
            </select>
          </label>
        </div>
      </div>
    </div>
  );
}

function InsightStatus({ t, done, total, error }: { t: Translate; done: number; total: number; error: string | null }) {
  if (error) {
    return (
      <p className="flex flex-wrap items-center gap-2 text-xs text-danger/90">
        <span>{t("insight.stopped", { error })}</span>
        <button type="button" onClick={() => insightQueue.retry()} className="shrink-0 rounded-full border border-line px-2 py-0.5 text-muted hover:text-ink">
          {t("common.retry")}
        </button>
      </p>
    );
  }
  if (done >= total) return null;
  return (
    <p className="text-xs text-muted">
      {t("insight.progress", { done, total })}
    </p>
  );
}

function LibraryStatus({
  t,
  status,
  loaded,
  total,
  error,
  onRetry,
}: {
  t: Translate;
  status: "idle" | "loading" | "done" | "error";
  loaded: number;
  total?: number;
  error?: string;
  onRetry(): void;
}) {
  if (status === "loading") {
    return (
      <p className="text-xs text-muted">
        {t("library.loading", { count: total ? `${loaded} / ${total}` : loaded })}
      </p>
    );
  }
  if (status === "error") {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm">
        <span className="flex-1">{error}</span>
        <button type="button" onClick={onRetry} className="rounded-full border border-line px-3 py-1 hover:bg-surface-2">
          {t("library.reload")}
        </button>
      </div>
    );
  }
  return null;
}

const LINK_SOURCE_LABEL = { spotify: "Spotify", youtube: "YouTube" } as const;

/** 링크로 연 플레이리스트의 제목줄 */
function LinkHeader({
  t,
  link,
  title,
  loading,
  failed,
  onReload,
}: {
  t: Translate;
  link: PlaylistLink;
  title?: string;
  loading: boolean;
  failed: boolean;
  onReload(): void;
}) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const shareUrl = `${siteUrl()}?import=${encodeURIComponent(canonicalLinkUrl(link))}`;
  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ url: shareUrl, title: title || SITE_NAME });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setManual(true)
    }
  };
  return (
    <div className="space-y-2">
      <div className="min-w-0">
        <p className="text-xs text-muted">{t("link.playlistOf", { source: LINK_SOURCE_LABEL[link.source] })}</p>
        <h2 className="truncate text-lg font-semibold">
          {title ?? (loading ? t("linkHeader.loading") : failed ? t("linkHeader.failed") : t("linkHeader.untitled"))}
        </h2>
      </div>
      <div className="flex flex-wrap gap-2">
        <a
          href={canonicalLinkUrl(link)}
          target="_blank"
          rel="noreferrer"
          className="rounded-full border border-line px-3 py-1 text-sm text-muted hover:text-ink"
        >
          {t("linkHeader.open")}
        </a>
        {(link.source === "youtube" || (!loading && !failed)) && (
          <button type="button" onClick={share} className="rounded-full border border-line px-3 py-1 text-sm text-muted hover:text-ink">
            {copied ? t("linkHeader.copied") : t("linkHeader.share")}
          </button>
        )}
        <button
          type="button"
          onClick={onReload}
          disabled={loading}
          className="rounded-full border border-line px-3 py-1 text-sm text-muted hover:text-ink disabled:opacity-50"
        >
          {t("linkHeader.reload")}
        </button>
        {manual && (
          <input readOnly value={shareUrl} aria-label={t("linkHeader.share")} onFocus={(e) => e.target.select()}
            className="w-full rounded-lg border border-line bg-surface p-2 text-sm" />
        )}
      </div>
    </div>
  );
}

function ConnectPrompt({
  t,
  provider,
  configured,
  loading,
  anyConnected,
  onLink,
}: {
  t: Translate;
  provider: "spotify" | "google";
  configured?: boolean;
  loading: boolean;
  anyConnected: boolean;
  onLink(): void;
}) {
  const isSpotify = provider === "spotify";
  const name = isSpotify ? "Spotify" : "YouTube";
  return (
    <div className="rounded-2xl border border-line bg-surface px-5 py-8 text-center">
      {!anyConnected && (
        <p className="mb-2 text-lg font-bold">{t("connect.headline")}</p>
      )}
      <p className="text-sm text-muted">{isSpotify ? t("connect.spotifyDesc") : t("connect.youtubeDesc")}</p>
      <div className="mt-5 flex flex-col items-center gap-3">
        {loading ? (
          <span className="h-11 w-48 animate-pulse rounded-full bg-surface-2" aria-hidden />
        ) : configured ? (
          <button
            type="button"
            onClick={() => void startLogin(provider)}
            className={`rounded-full px-6 py-3 font-semibold text-black hover:brightness-110 ${isSpotify ? "bg-spotify" : "bg-youtube text-white"}`}
          >
            {t("connect.button", { name })}
          </button>
        ) : (
          <p className="text-sm text-warn">{t("connect.notConfigured", { name })}</p>
        )}
        <button type="button" onClick={onLink} className="text-sm text-muted underline-offset-2 hover:text-ink hover:underline">
          {t("connect.useLink")}
        </button>
      </div>
      <p className="mt-5 text-xs text-muted/80">{t("connect.privacy")}</p>
    </div>
  );
}
