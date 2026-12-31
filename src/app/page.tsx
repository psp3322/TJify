import { Suspense } from "react";
import TjifyApp from "@/components/TjifyApp";
import { BitmapCover } from "@/components/BitmapCover";

export default function Page() {
  return (
    <Suspense fallback={<Shell />}>
      <TjifyApp />
    </Suspense>
  );
}

/** 자바스크립트가 뜨기 전 잠깐 보이는 정적 화면 */
function Shell() {
  return (
    <div className="mx-auto max-w-4xl px-3 pt-5 sm:px-6">
      <div className="player">
        <div className="title-strip"><span />NOREBANGIFER<span /></div>
        <BitmapCover caption="플레이리스트로 노래방 번호 찾기" />
      </div>
    </div>
  );
}
