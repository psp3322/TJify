import { readSpotifyEmbed } from "./src/lib/sources/spotify-embed.mjs";

const origin = "https://psp3322.github.io";
const headers = {
  "Access-Control-Allow-Origin": origin,
  "Cache-Control": "private, max-age=300",
  "X-Content-Type-Options": "nosniff",
  "Vary": "Origin",
};

const worker = {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/") return Response.redirect(origin + "/TJify/", 302);
    if (request.headers.get("Origin") !== origin) return new Response(null, { status: 403 });
    const match = /^\/api\/spotify\/([A-Za-z0-9]{22})$/.exec(url.pathname);
    if (!match || url.search) return new Response(null, { status: 404, headers });
    if (request.method !== "GET") return new Response(null, { status: 405, headers });
    const id = match[1];
    try {
      const response = await fetch(`https://open.spotify.com/embed/playlist/${id}`, {
        redirect: "error", signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) return new Response(null, { status: response.status === 429 ? 429 : 502, headers });
      const page = readSpotifyEmbed(await response.text(), id);
      if (page) return Response.json(page, { headers });
      return new Response(null, { status: 404, headers });
    } catch {
      return new Response(null, { status: 502, headers });
    }
  },
};

export default worker;
