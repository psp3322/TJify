import { afterEach, expect, it, vi } from "vitest";
import { fetchPlaylistTracks } from "./spotify";
import { readSpotifyEmbed } from "./spotify-embed.mjs";

afterEach(() => vi.unstubAllGlobals());

it("uses Spotify's actual offset even when fewer than 50 entries are returned", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ items: [null], next: "https://api.spotify.com/v1/me/tracks?offset=20" }));
  expect(await fetchPlaylistTracks("token", "test", null)).toMatchObject({ tracks: [], next: "20" });
});

it("extracts only distinct track metadata from a matching public playlist", () => {
  const track = { title: "Test", subtitle: "A, B", uri: "spotify:track:0123456789012345678901", audioPreview: "ignore" };
  const entity = { id: "test", trackList: [track, track, null, { ...track, uri: "spotify:episode:0123456789012345678901" }] };
  const html = `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { state: { data: { entity } } } } })}</script>`;
  const result = readSpotifyEmbed(html, "test");
  expect(result?.tracks).toHaveLength(1);
  expect(result?.tracks[0].artists).toEqual(["A", "B"]);
  expect(result?.tracks[0]).not.toHaveProperty("audioPreview");
  expect(readSpotifyEmbed(html, "other")).toBeNull();
  expect(readSpotifyEmbed("<script>bad()</script>", "test")).toBeNull();
});
