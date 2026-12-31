import { afterEach, expect, it, vi } from "vitest";
import worker from "../../../spotify-worker.mjs";

const origin = "https://psp3322.github.io";
const id = "0123456789012345678901";
const endpoint = "https://example.org/api/spotify/" + id;

afterEach(() => vi.unstubAllGlobals());

it("rejects foreign origins, arbitrary URLs and invalid IDs before fetching", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  for (const req of [
    new Request(endpoint, { headers: { origin: "https://example.org" } }),
    new Request(endpoint + "?url=https://example.org", { headers: { origin } }),
    new Request(endpoint + "extra", { headers: { origin } }),
    new Request(endpoint, { method: "POST", headers: { origin } }),
  ]) expect((await worker.fetch(req)).ok).toBe(false);
  expect(fetcher).not.toHaveBeenCalled();
});

it("serves metadata to Pages without forwarding credentials", async () => {
  const entity = { id, trackList: [{ uri: "spotify:track:" + id, title: "Test" }] };
  const html = `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { state: { data: { entity } } } } })}</script>`;
  const fetcher = vi.fn(async () => new Response(html));
  vi.stubGlobal("fetch", fetcher);
  const response = await worker.fetch(new Request(endpoint, { headers: { origin, Authorization: "Bearer test" } }));
  expect(response.headers.get("Access-Control-Allow-Origin")).toBe(origin);
  expect(await response.json()).toMatchObject({ preview: true, tracks: [{ title: "Test" }] });
  expect(fetcher).toHaveBeenCalledWith("https://open.spotify.com/embed/playlist/" + id, {
    redirect: "error", signal: expect.any(AbortSignal),
  });
});
