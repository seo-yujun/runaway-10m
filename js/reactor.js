// reactor.js — 반응기 폭주 '교육용 단순 모델' (순수 함수, 단위 SI: K, Pa, s, J, W)
//
// ⚠ 이 파일의 계수는 모두 '교육용 가정값'이다. 실제 물질의 값이 아니다.
//    목표는 "냉각 문제를 알린 뒤 약 10분 만에 폭발(13:23 → 13:33)"이라는 CSB 보고서의 시간 흐름을 비슷하게 보여주는 것.
//    실제로 냉각이 언제부터 멈췄는지는 보고서에 없다. 그래서 모델의 '냉각 상실 0초'를 13:23(알린 시각)에 맞춘다(가정).
//    제조 방법·레시피·투입량은 담지 않는다. 농도는 0~1로 정규화한 '남은 반응 정도'일 뿐이다.
//
// 보고서에서 가져온 값(출처 표시): 2차 반응 시작 약 390°F(198.9°C)[CSB 25쪽], 파열판 설정 400 psig[CSB 19쪽].
//
// 모델(SPEC 2절)
//   에너지:  m·cp·dT/dt = Qgen1 + Qgen2 − Qremove
//   1차(원하는) 반응:  Qgen1 = H1·k1(T)·C1,  k1 = k1ref·exp(−Ea1/R·(1/T − 1/Tref))   (아레니우스 식)
//   2차(원하지 않는) 반응: T2on(≈199°C) 근처에서 켜지고, 발열과 기체 발생이 훨씬 크다.
//   냉각:  Qremove = UA·(T − Tc). 평소엔 온도 조절기가 UA를 조절. 냉각 상실이면 UA가 크게 줄어든다.
//   압력:  P = 증기압(T) + 기체 압력(G·T/Tref). 파열판이 열리면 배출, 배출보다 발생이 크면 계속 상승 → 파열 한계 = 폭발.

export const R = 8.314; // 기체 상수 J/(mol·K)
export const C2K = (c) => c + 273.15;
export const K2C = (k) => k - 273.15;
export const F2C = (f) => (f - 32) * 5 / 9;
export const PSIG2PA = (psig) => psig * 6894.757 + 101325; // 게이지 psi → 절대 Pa
export const PA2BAR = (pa) => pa / 1e5;

// 기본 계수(모두 가정값, 근거는 docs 표 참고). 함수에서 {...DEFAULTS, ...바꿀 값} 식으로 쓴다.
export const DEFAULTS = Object.freeze({
  mcp: 2.0e7,          // 열용량 m·cp [J/K] — 가정
  Tref: C2K(175),      // 기준·운전 온도 [K] — 가정(보도자료: 정상 운전 온도는 390°F보다 조금 낮음)
  Tset: C2K(175),      // 온도 조절기 목표 [K] — 가정
  Tc: C2K(30),         // 냉각수 온도 [K] — 가정(수돗물 정도)
  // 1차 반응
  k1ref: 1 / 3600,     // 기준 온도에서 속도 상수 [1/s] — 가정(한 시간 규모의 느린 반응)
  Ea1: 1.1e5,          // 활성화 에너지 [J/mol] — 가정(10°C 오르면 속도 약 2배)
  dTad1: 120,          // 1차 반응을 다 했을 때 단열 온도 상승 [K] — 가정
  // 2차 반응(원하지 않는 반응)
  T2on: C2K(F2C(390)), // 시작 온도 ≈198.9°C — CSB 보고서 25쪽
  k2on: 0.01,          // 시작 온도에서 속도 상수 [1/s] — 가정
  Ea2: 2.0e5,          // [J/mol] — 가정(아주 가파름)
  dTad2: 1500,         // 단열 온도 상승 [K] — 가정(보고서 실험에서 시험 용기가 터질 만큼 큼)
  gas2: 4.0e7,         // 2차 반응을 다 했을 때 생기는 기체 압력 [Pa] — 가정
  // 냉각
  UAmax: 1.2e5,        // 정상 냉각 최대 열전달 [W/K] — 가정
  Kp: 0.25,            // 조절기 비례 이득 [1/K] — 가정
  lossFactor: 0.024,   // 냉각 상실 시 남는 냉각 비율(2.4%) — 가정, '약 10분'에 맞춘 값
  UAemerg: 1.0e4,      // 비상 냉각 최대 열전달 [W/K] — 가정(정상 냉각의 약 1/12)
  emergRamp: 120,      // 비상 냉각이 다 듣기까지 걸리는 시간 [s] — 가정(물을 대고 재킷이 차는 시간)
  // 압력
  Pvap0: 4.0e5,        // 기준 온도 증기압 [Pa] — 가정
  Bvap: 4500,          // 증기압 기울기 [K] (클라우지우스-클라페이롱 꼴) — 가정
  G0: 0,               // 처음 기체 압력 [Pa]
  Pdisk: PSIG2PA(400), // 파열판 열림 ≈ 28.6 bar(절대) — CSB 보고서 19쪽(직원 진술)
  Kvent: 0.6,          // 파열판 열린 뒤 기체 배출 속도 [1/s] — 가정(작은 배출구)
  Pburst: 1.0e7,       // 파열 한계 100 bar(절대) — 가정
  // 반응 중지제(퀜치)
  quenchFactor: 0.02,  // 투입 뒤 반응 속도 배율 — 가정
  quenchCool: 3.0e4,   // 중지제가 열을 가져가는 효과 [W/K 상당] — 가정
});

// 세미배치(원료를 나눠 넣음) + 충분한 비상 배출 설계 — 가정값
export const SEMIBATCH = Object.freeze({
  C1start: 0.12,       // 냉각이 멈춘 순간 반응기 안에 '쌓여 있는' 미반응 원료 비율(투입 즉시 반응하므로 적음)
  Pdisk: 6.0e5,        // 낮은 압력에서 미리 배출(6 bar) — 가정
  Kvent: 5.0,          // 큰 비상 배출구 — 가정
});

export function initialState(p = DEFAULTS, over = {}) {
  return {
    t: 0,
    T: p.Tset,
    C1: 1,          // 남은 1차 반응 정도(0~1, 정규화)
    C2: 1,          // 남은 2차 반응 정도(0~1, 정규화)
    G: p.G0,        // 기체 압력 [Pa]
    cooling: 'normal', // 'normal' | 'lost' | 'emergency'
    quenched: false,
    diskOpen: false,
    burst: false,
    ...over,
  };
}

export function vaporPressure(T, p = DEFAULTS) {
  return p.Pvap0 * Math.exp(p.Bvap * (1 / p.Tref - 1 / T));
}

export function pressure(s, p = DEFAULTS) {
  return vaporPressure(s.T, p) + s.G * (s.T / p.Tref);
}

export function k1(T, p = DEFAULTS) {
  return p.k1ref * Math.exp(-(p.Ea1 / R) * (1 / T - 1 / p.Tref));
}

// 2차 반응: 아레니우스 × 부드러운 스위치(T2on 근처 몇 도에서 켜짐)
export function k2(T, p = DEFAULTS) {
  const arr = p.k2on * Math.exp(-(p.Ea2 / R) * (1 / Math.min(T, 3000) - 1 / p.T2on));
  const gate = 1 / (1 + Math.exp(-(T - p.T2on) / 1.5));
  return arr * gate;
}

export function coolingUA(s, p = DEFAULTS) {
  // 평소: 비례 조절기(목표보다 뜨거우면 냉각수 밸브를 더 열고, 차가우면 닫는다). 목표 온도에서 30% 열림.
  const open = Math.min(1, Math.max(0, 0.3 + p.Kp * (s.T - p.Tset)));
  const ua = p.UAmax * open;
  if (s.cooling === 'normal') return ua;
  const left = ua * p.lossFactor; // 고장 난 냉각에서 남은 몫
  if (s.cooling === 'emergency') {
    // 비상 냉각은 남은 몫에 '더해지고', emergRamp초에 걸쳐 서서히 듣는다
    const since = Math.max(0, s.t - (s.emergAt ?? s.t));
    return left + p.UAemerg * Math.min(1, since / p.emergRamp);
  }
  return left;
}

// 미분식: 상태 → 변화율
export function derivatives(s, p = DEFAULTS) {
  const slow = s.quenched ? p.quenchFactor : 1;
  const r1 = k1(s.T, p) * s.C1 * slow;
  const r2 = k2(s.T, p) * s.C2 * slow;
  const qgen = p.mcp * (p.dTad1 * r1 + p.dTad2 * r2); // [W]
  const ua = coolingUA(s, p) + (s.quenched ? p.quenchCool : 0);
  const qrem = ua * (s.T - p.Tc);
  const P = pressure(s, p);
  const vent = s.diskOpen ? p.Kvent * s.G : 0; // [Pa/s] 파열판이 열리면 기체가 빠져나간다(배출구 크기 = Kvent)
  return {
    dT: (qgen - qrem) / p.mcp,
    dC1: -r1,
    dC2: -r2,
    dG: p.gas2 * r2 - vent,
    qgen, qrem, P,
  };
}

// 한 걸음(RK4, 4차 룽게-쿠타). 원래 상태는 바꾸지 않고 새 상태를 돌려준다.
export function step(state, p = DEFAULTS, dt = 0.05) {
  if (state.burst) return state;
  const add = (s, d, h) => ({
    ...s,
    t: s.t + h,
    T: s.T + d.dT * h,
    C1: Math.max(0, s.C1 + d.dC1 * h),
    C2: Math.max(0, s.C2 + d.dC2 * h),
    G: Math.max(0, s.G + d.dG * h),
  });
  const a = derivatives(state, p);
  const b = derivatives(add(state, a, dt / 2), p);
  const c = derivatives(add(state, b, dt / 2), p);
  const d = derivatives(add(state, c, dt), p);
  const mix = (key) => (a[key] + 2 * b[key] + 2 * c[key] + d[key]) / 6;
  const next = add(state, { dT: mix('dT'), dC1: mix('dC1'), dC2: mix('dC2'), dG: mix('dG') }, dt);
  const P = pressure(next, p);
  if (!next.diskOpen && P >= p.Pdisk) next.diskOpen = true;
  if (P >= p.Pburst) next.burst = true;
  return next;
}

// 이벤트: [{t, type}] type = 'coolingLost' | 'emergencyCooling' | 'quench'
function applyEvent(s, ev) {
  if (ev.type === 'coolingLost') return { ...s, cooling: 'lost' };
  if (ev.type === 'emergencyCooling') return { ...s, cooling: 'emergency', emergAt: s.t };
  if (ev.type === 'quench') return { ...s, quenched: true };
  return s;
}

// 시뮬레이션: 기록 간격(sampleEvery초)마다 한 줄씩 남긴다.
export function simulate(params = {}, events = [], tEnd = 1200, opts = {}) {
  const p = { ...DEFAULTS, ...params };
  const dt = opts.dt ?? 0.05;
  const sampleEvery = opts.sampleEvery ?? 10;
  let s = initialState(p, opts.init);
  const evs = [...events].sort((x, y) => x.t - y.t);
  let ei = 0;
  const samples = [];
  const record = () => samples.push({
    t: s.t, T: s.T, P: pressure(s, p), C1: s.C1, C2: s.C2, cooling: s.cooling, diskOpen: s.diskOpen, burst: s.burst,
  });
  record();
  let nextSample = sampleEvery;
  let diskOpenAt = null;
  let peakT = s.T;
  while (s.t < tEnd - 1e-9 && !s.burst) {
    while (ei < evs.length && evs[ei].t <= s.t + 1e-9) s = applyEvent(s, evs[ei++]);
    const wasOpen = s.diskOpen;
    // 온도가 빨리 변하면 걸음을 잘게 나눈다(한 걸음에 0.5 K 이하로, 계산 안정)
    const target = s.t + dt;
    while (s.t < target - 1e-12 && !s.burst) {
      const d = derivatives(s, p);
      const h = Math.min(target - s.t, Math.max(1e-7, Math.min(0.5 / (Math.abs(d.dT) + 1e-9), 5e4 / (Math.abs(d.dG) + 1e-9), 0.02 / (Math.abs(d.dC2) + 1e-9))));
      s = step(s, p, h);
    }
    if (!wasOpen && s.diskOpen) diskOpenAt = s.t;
    peakT = Math.max(peakT, s.T);
    if (s.t >= nextSample - 1e-9 || s.burst) { record(); nextSample += sampleEvery; }
  }
  return {
    samples,
    burst: s.burst,
    burstAt: s.burst ? s.t : null,
    diskOpenAt,
    peakT,
    final: s,
    params: p,
  };
}

// 냉각 상실 뒤 파열까지 걸리는 시간 [s]. 파열이 없으면 null.
export function timeToRunaway(params = {}, opts = {}) {
  const tLoss = opts.tLoss ?? 0;
  const r = simulate(params, [{ t: tLoss, type: 'coolingLost' }], opts.tEnd ?? 3600, { sampleEvery: 60, ...opts });
  return r.burst ? r.burstAt - tLoss : null;
}

// '멈출 수 있는 마지막 순간': 냉각 상실 뒤 몇 초 안에 비상 냉각(또는 퀜치)을 시작해야 파열을 막는가 [s].
// 이분 탐색. 아무리 빨라도 못 막으면 null, 끝까지 기다려도 안 터지면 Infinity.
export function lastChance(params = {}, opts = {}) {
  const action = opts.action ?? 'emergencyCooling';
  const tEnd = opts.tEnd ?? 3600;
  const stops = (delay) => !simulate(params, [
    { t: 0, type: 'coolingLost' },
    { t: delay, type: action },
  ], tEnd, { sampleEvery: 600 }).burst;
  const ttr = timeToRunaway(params, { tEnd });
  if (ttr === null) return Infinity;
  if (!stops(0)) return null;
  let lo = 0;
  let hi = ttr;
  while (hi - lo > (opts.tol ?? 1)) {
    const mid = (lo + hi) / 2;
    if (stops(mid)) lo = mid; else hi = mid;
  }
  return lo;
}

// 세미배치 설계: 미반응 원료가 적게 쌓여 있고, 낮은 압력에서 크게 배출한다.
export function simulateSemiBatch(params = {}, events = [{ t: 0, type: 'coolingLost' }], tEnd = 1800, opts = {}) {
  const p = { ...SEMIBATCH, ...params };
  return simulate(p, events, tEnd, { ...opts, init: { C1: p.C1start, ...(opts.init || {}) } });
}
