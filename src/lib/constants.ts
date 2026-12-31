/** 번호를 동시에 찾는 곡 수. 실제로 동시에 나가는 요청 수는 karaoke/providers.ts에서 따로 제한한다 */
export const MATCH_CONCURRENCY = 4;

/** 매칭 규칙이나 번호 출처가 바뀌면 올려서 브라우저에 저장된 예전 결과를 다시 찾게 한다 (2: TJ도 Manana에서 찾음) */
export const MATCHER_VERSION = 2;
