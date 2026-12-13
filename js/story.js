// story.js — 5분 자동·수동 시연 대본(SPEC 8절). 장면 시각과 '늦음' 계산은 DOM 없는 순수 함수(테스트 가능).
// 장면마다 화면을 어떻게 바꿀지는 main.js가 정한다(onScene). 이 파일은 시계·순서·예약 동작만 다룬다.

/** 장면 목록. at = 대본상 시작 시각(초). 발표 5분은 가정값. */
export const SCENES = [
  { id: 'title', at: 0, name: '타이틀' },
  { id: 'normal', at: 30, name: '정상 운전' },
  { id: 'alarm', at: 60, name: '냉각 이상·경보' },
  { id: 'compare', at: 100, name: "'만약에' 4가지 비교" },
  { id: 'audience', at: 150, name: '관객 체험' },
  { id: 'actual', at: 200, name: '실제 경과' },
  { id: 'cause', at: 240, name: '원인과 결론' },
  { id: 'memorial', at: 280, name: '추모·마무리' },
];
export const TOTAL = 300;

/** 지금 장면(idx)에 머문 채 몇 초 늦었는지. 다음 장면 예정 시각(마지막은 끝 시각)을 넘긴 만큼. */
export function lateBy(elapsed, idx) {
  const next = idx + 1 < SCENES.length ? SCENES[idx + 1].at : TOTAL;
  return Math.max(0, elapsed - next);
}
/** 늦음 단계: 0 = 제시간, 1 = 1초 이상(주황), 2 = 30초 이상(빨강) */
export function lateLevel(sec) {
  return sec >= 30 ? 2 : sec >= 1 ? 1 : 0;
}
export function mmss(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
/** 늦음 글자(색만으로 구분하지 않게 ✓/⚠/✕와 말을 함께) */
export function lateText(sec) {
  const lv = lateLevel(sec);
  if (lv === 0) return '✓ 제시간';
  const s = Math.floor(sec);
  const t = s >= 60 ? `${Math.floor(s / 60)}분 ${String(s % 60).padStart(2, '0')}초` : `${s}초`;
  return `${lv === 2 ? '✕' : '⚠'} ${t} 늦음`;
}

/**
 * 시연 진행기
 * @param {{onScene:(scene:object, idx:number, later:(sec:number, fn:Function)=>void)=>void, onPause?:(paused:boolean)=>void}} opts
 */
export function createStory({ onScene, onPause = () => {} }) {
  const st = { running: false, auto: true, paused: false, elapsed: 0, idx: 0, sceneT: 0, jobs: [] };

  function go(idx) {
    st.idx = Math.max(0, Math.min(SCENES.length - 1, idx));
    st.sceneT = 0;
    st.jobs = [];
    const later = (sec, fn) => st.jobs.push({ at: sec, fn });
    onScene(SCENES[st.idx], st.idx, later);
  }

  return {
    start(auto = true) {
      st.running = true;
      st.auto = auto;
      st.paused = false;
      st.elapsed = 0;
      go(0);
    },
    stop() { st.running = false; st.jobs = []; },
    next() { if (st.running) go(st.idx + 1); },
    // 뒤로 가면 자동 진행이 곧바로 다시 앞으로 넘기므로 수동으로 바꾼다
    prev() { if (st.running) { st.auto = false; go(st.idx - 1); } },
    toggleAuto() { st.auto = !st.auto; },
    togglePause() { if (!st.running) return; st.paused = !st.paused; onPause(st.paused); },
    /** 매 프레임 호출(dt: 실제 초) */
    tick(dt) {
      if (!st.running || st.paused) return;
      st.elapsed += dt;
      st.sceneT += dt;
      // 예약 동작(장면 시작 뒤 몇 초)
      const due = st.jobs.filter((j) => j.at <= st.sceneT);
      if (due.length) {
        st.jobs = st.jobs.filter((j) => j.at > st.sceneT);
        due.forEach((j) => j.fn());
      }
      if (st.auto && st.idx + 1 < SCENES.length && st.elapsed >= SCENES[st.idx + 1].at) go(st.idx + 1);
    },
    get running() { return st.running; },
    get auto() { return st.auto; },
    get paused() { return st.paused; },
    get elapsed() { return st.elapsed; },
    get idx() { return st.idx; },
    get scene() { return SCENES[st.idx]; },
    get late() { return lateBy(st.elapsed, st.idx); },
  };
}
