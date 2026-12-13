// perf.js — fps 측정 + 화질 자동 낮춤
// 2초 평균이 '두 번 연속' 50fps 미만이면 한 단계씩 낮춘다(순간 멈춤 한 번으로는 안 낮춤).
// 자동으로 다시 올리지는 않는다(깜빡임 방지).
// 단계: 0 기본 → 1 해상도↓ → 2 그림자 끔 → 3 해상도 더↓ + 장식(울타리·마당 소품) 숨김
export const LEVELS = [
  { name: '높음', pixelRatio: 1.5, shadows: true, decor: true },
  { name: '보통', pixelRatio: 1.0, shadows: true, decor: true },
  { name: '낮음', pixelRatio: 0.85, shadows: false, decor: true },
  { name: '최저', pixelRatio: 0.7, shadows: false, decor: false },
];

export function createPerf({ renderer, decor = [], lights = [], onChange = () => {} }) {
  let level = 0;
  let frames = 0;
  let acc = 0;
  let fps = 60;
  let warmup = 1.5; // 처음 로딩 직후 1.5초는 재지 않는다
  let auto = true;
  let lowStreak = 0;

  function apply() {
    const L = LEVELS[level];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, L.pixelRatio));
    renderer.shadowMap.enabled = L.shadows;
    for (const l of lights) l.castShadow = L.shadows;
    renderer.shadowMap.needsUpdate = true;
    for (const d of decor) d.visible = L.decor;
    onChange(level, L);
  }
  apply();

  return {
    get fps() { return fps; },
    get level() { return level; },
    get levelName() { return LEVELS[level].name; },
    setAuto(v) { auto = v; },
    setLevel(l) { level = Math.max(0, Math.min(LEVELS.length - 1, l)); apply(); },
    // 매 프레임 호출. dt = 실제 경과 초
    tick(dt) {
      if (warmup > 0) { warmup -= dt; return; }
      frames++;
      acc += dt;
      if (acc >= 2) {
        fps = frames / acc;
        frames = 0;
        acc = 0;
        lowStreak = fps < 50 ? lowStreak + 1 : 0;
        if (auto && lowStreak >= 2 && level < LEVELS.length - 1) {
          level++;
          lowStreak = 0;
          apply();
          warmup = 1; // 바꾼 직후 1초는 다시 재지 않는다
        }
      }
    },
  };
}
