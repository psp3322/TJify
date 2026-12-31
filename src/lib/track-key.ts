import { compact } from "@/lib/text/normalize";

type Titled = { title: string; artists: string[] };

/** 번호가 하나 들어올 때마다 목록 전체의 키가 필요해서, 곡 객체마다 한 번만 만든다. 곡 객체의 제목·가수는 만든 뒤에 바꾸지 않는다 */
const keys = new WeakMap<Titled, string>();

/** 같은 곡이면 출처(Spotify/YouTube/붙여넣기)가 달라도 같은 키를 갖게 한다 */
export function trackKey(track: Titled): string {
  let key = keys.get(track);
  if (key === undefined) {
    const artists = track.artists.map(compact).filter(Boolean).sort().join(",");
    key = `${compact(track.title)}|${artists}`;
    keys.set(track, key);
  }
  return key;
}
