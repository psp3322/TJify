// Read only playlist metadata. Never execute the saved HTML or return media URLs.
export function readSpotifyEmbed(html, id) {
  const data = html.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!data) return null;
  let entity;
  try {
    entity = JSON.parse(data[1]).props.pageProps.state.data.entity;
  } catch {
    return null;
  }
  if (entity?.id !== id || !Array.isArray(entity.trackList)) return null;
  const tracks = new Map();
  for (const item of entity.trackList) {
    const match = /^spotify:track:([A-Za-z0-9]{22})$/.exec(item?.uri);
    if (!match || typeof item.title !== "string" || !item.title.trim()) continue;
    const key = "spotify:" + match[1];
    tracks.set(key, {
      id: key, source: "spotify", title: item.title.trim(),
      artists: typeof item.subtitle === "string" ? item.subtitle.split(/,\s+/).map(s => s.trim()).filter(Boolean) : [],
      url: "https://open.spotify.com/track/" + match[1],
    });
  }
  if (!tracks.size) return null;
  return {
    title: typeof entity.title === "string" ? entity.title : undefined,
    tracks: [...tracks.values()], next: null, preview: true,
  };
}
