"use client";

import { useState } from "react";
import { libraryStore } from "@/lib/client/library-store";
import { useT } from "@/lib/i18n/react";
import { readSpotifyEmbed } from "@/lib/sources/spotify-embed.mjs";
import { looksLikeCsv, parsePastedList } from "@/lib/text/paste-import";

export function SpotifyFile({ id, libraryKey }: { id: string; libraryKey: string }) {
  const { t } = useT();
  const [invalid, setInvalid] = useState(false);

  async function replace(file: File) {
    const original = libraryStore.get(libraryKey);
    try {
      const text = (await file.text()).trim();
      const csv = looksLikeCsv(text);
      const tracks = csv ? parsePastedList(text) : readSpotifyEmbed(text, id)?.tracks;
      if (!tracks?.length) throw new Error();
      if (original !== libraryStore.get(libraryKey)) return;
      setInvalid(false);
      libraryStore.setStatic(libraryKey, tracks, !csv);
    } catch {
      setInvalid(true);
    }
  }

  return (
    <div className="space-y-2 rounded-xl border border-line p-3 text-sm">
      <a className="underline" target="_blank" rel="noreferrer" href={`https://open.spotify.com/embed/playlist/${id}`}>
        {t("library.open")}
      </a>
      <p className="text-xs text-muted">{t("library.save")}</p>
      <label className="block">
        {t("library.file")}
        <input type="file" accept=".html,.htm,.csv" className="mt-2 block w-full file:mr-2 file:rounded-full file:bg-ink file:px-3 file:py-1 file:text-bg"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void replace(file);
            e.target.value = "";
          }} />
      </label>
      {invalid && <p role="alert" className="text-danger">{t("library.invalid")}</p>}
    </div>
  );
}
