// sim.js — '만약에' 4개 시나리오를 reactor.js로 미리 계산하고, 화면 시각(13:23 …)과 연결한다.
// 계산(물리·화학)은 reactor.js에만 있다. 이 파일은 일정·보간·글자만 다룬다(DOM 없음 → 테스트 가능).
import {
  simulate, simulateSemiBatch, lastChance, DEFAULTS, K2C, PA2BAR, C2K, F2C,
} from './reactor.js';

// 모델의 0초 = 13:23:00(운전원이 냉각 문제를 알린 시각, CSB 보고서 9쪽). 실제로 냉각이 멈춘 시각은 보고서에 없다(가정).
export const CLOCK0 = 13 * 3600 + 23 * 60;
export const T_START = -60;   // 13:22:00부터 보여준다(정상 운전)
export const T_END = 720;     // 13:35:00까지
export const ALARM_K = DEFAULTS.Tset + 5;          // 온도 경보 180°C — 가정값
export const T2ON_K = C2K(F2C(390));               // 2차 반응 시작 약 198.9°C — CSB 25쪽
export const EVAC_BEFORE = 300;                    // 파열 300초 전에 대피 시작 — 시각은 가정

export const SCENARIOS = [
  { id: 'actual', name: '실제 경과', note: '냉각 상실 후 조치 없음', dash: [], color: '#ff6b4a' },
  { id: 'emergency', name: '빠른 비상 냉각', note: '비상 냉각수 투입(가정)', dash: [10, 6], color: '#4fb3ff' },
  { id: 'quench', name: '반응 중지제', note: '반응 중지제(퀜치) 투입(가정)', dash: [3, 5], color: '#c792ff' },
  { id: 'semibatch', name: '설계부터 다르게', note: '세미배치 + 큰 비상 배출(가정)', dash: [16, 5, 3, 5], color: '#6fe39a' },
];

const LOSS = { t: 0, type: 'coolingLost' };

// 4개 시나리오 계산. actionSec = 비상 조치 시각(냉각 상실 뒤 몇 초)
export function runAll(actionSec = 120) {
  const opt = { sampleEvery: 1 };
  const runs = {
    actual: simulate({}, [LOSS], T_END, opt),
    emergency: simulate({}, [LOSS, { t: actionSec, type: 'emergencyCooling' }], T_END, opt),
    quench: simulate({}, [LOSS, { t: actionSec, type: 'quench' }], T_END, opt),
    semibatch: simulateSemiBatch({}, [LOSS], T_END, opt),
  };
  for (const [id, r] of Object.entries(runs)) {
    r.id = id;
    r.actionSec = id === 'emergency' || id === 'quench' ? actionSec : null;
  }
  return runs;
}

// ── 5단계: 휴대폰 운전원 체험 '내 반응기' ─────────────────────
// 휴대폰 화면은 반응기 시간을 30배 빠르게 보여 준다(가정: 체험을 20초 안에 끝내려고).
// 그래서 경보 뒤 1초 늦으면 반응기 시간으로 30초 늦은 셈이다. 이 배율은 화면에 그대로 밝힌다.
export const PHONE_SPEED = 30;
export const MINE = { id: 'mine', name: '내 반응기', dash: [], color: '#ffd23f' };
export const BUTTONS = {
  cool: { name: '긴급 냉각', ok: true },
  ignore: { name: '경보 끄기', ok: false },
  other: { name: '기록 저장', ok: false },
  none: { name: '누르지 않음', ok: false },
};

let actualCache = null;
/** 조치 없는 실제 경과(휴대폰 계기판과 경보 시각 계산용, 한 번만 계산) */
export function actualRun() {
  if (!actualCache) { actualCache = simulate({}, [LOSS], T_END, { sampleEvery: 1 }); actualCache.id = 'actual'; actualCache.actionSec = null; }
  return actualCache;
}
/** 실제 경과에서 온도 경보(180°C, 가정)가 울리는 시각(초) */
export function alarmSec(run = actualRun()) {
  const a = run.samples.find((x) => x.T >= ALARM_K);
  return a ? a.t : null;
}

/**
 * 체험 결과 → '내 반응기' 계산. 긴급 냉각을 골랐으면 (경보 시각 + 반응시간×30)에 비상 냉각, 아니면 조치 없음.
 * @param {{button:string, ms:number}} res
 */
export function mineRun(res) {
  const ok = res.button === 'cool';
  const actionSec = ok ? Math.round(alarmSec() + (res.ms / 1000) * PHONE_SPEED) : null;
  const events = ok ? [LOSS, { t: actionSec, type: 'emergencyCooling' }] : [LOSS];
  const r = simulate({}, events, T_END, { sampleEvery: 1 });
  r.id = 'mine';
  r.actionSec = actionSec;
  return r;
}

// '멈출 수 있는 마지막 순간'(비상 냉각 기준) — 계산이 1초쯤 걸리므로 한 번만
let lastChanceCache = null;
export function lastChanceSec() {
  if (lastChanceCache === null) lastChanceCache = lastChance({}, { tol: 1 });
  return lastChanceCache;
}

// t초의 상태(1초 간격 기록을 직선 보간). t<0이면 정상 운전 첫 상태.
export function sampleAt(run, t) {
  const s = run.samples;
  if (t <= 0) return { ...s[0], t };
  if (run.burst && t >= run.burstAt) return { ...s[s.length - 1], t: run.burstAt, burst: true };
  const i = Math.min(s.length - 2, Math.floor(t));
  const a = s[i];
  const b = s[i + 1];
  const u = Math.max(0, Math.min(1, (t - a.t) / Math.max(1e-6, b.t - a.t)));
  return {
    t,
    T: a.T + (b.T - a.T) * u,
    P: a.P + (b.P - a.P) * u,
    C1: a.C1 + (b.C1 - a.C1) * u,
    cooling: (run.id === 'emergency' || run.id === 'mine') && run.actionSec != null && t >= run.actionSec ? 'emergency' : 'lost',
    quenched: run.id === 'quench' && t >= run.actionSec,
    diskOpen: b.diskOpen,
    burst: false,
  };
}

// 폭주까지 남은 시간(추정). 폭주하지 않으면 null.
export function timeLeft(run, t) {
  if (!run.burst) return null;
  return Math.max(0, run.burstAt - Math.max(0, t));
}

export function clockText(t) {
  const s = Math.floor(CLOCK0 + t);
  const hh = String(Math.floor(s / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const fmtC = (k) => `${K2C(k).toFixed(1)}°C`;
export const fmtF = (k) => `${((K2C(k) * 9) / 5 + 32).toFixed(0)}°F`;
export const fmtBar = (pa) => `${PA2BAR(pa).toFixed(1)} bar`;
export const fmtMinSec = (sec) => `${Math.floor(sec / 60)}분 ${String(Math.floor(sec % 60)).padStart(2, '0')}초`;

// 자막 목록: [{t, text}] — 근거가 있는 것은 쪽수, 가정은 '가정'이라고 쓴다.
export function captionsFor(run) {
  const out = [
    { t: T_START, text: '정상 운전 중 — 냉각수가 반응기 재킷을 돌고 있습니다(파란 화살표).' },
    { t: 0, text: '13:23 운전원이 냉각 문제를 알렸습니다(CSB 보고서 9쪽). 이 모델은 이때 냉각이 멈춘다고 가정합니다.' },
  ];
  const s = run.samples;
  const alarm = s.find((x) => x.T >= ALARM_K);
  if (alarm) out.push({ t: alarm.t, text: `온도 경보 — ${fmtC(ALARM_K)}를 넘었습니다(경보 온도는 가정값). 제어실에 여러 경보가 울렸습니다(CSB 9쪽).` });
  if (run.id === 'emergency') out.push({ t: run.actionSec, text: `비상 냉각 시작(가정) — 냉각 상실 ${fmtMinSec(run.actionSec)} 뒤.` });
  if (run.id === 'mine') {
    out.push(run.actionSec != null
      ? { t: run.actionSec, text: `내 반응기: 긴급 냉각 시작 — 냉각 상실 ${fmtMinSec(run.actionSec)} 뒤(휴대폰 반응시간 × 30배, 가정).` }
      : { t: 1, text: '내 반응기: 긴급 냉각을 고르지 않아 조치가 없습니다 → 실제 경과와 같습니다.' });
  }
  if (run.id === 'quench') out.push({ t: run.actionSec, text: `반응 중지제 투입(가정) — 냉각 상실 ${fmtMinSec(run.actionSec)} 뒤.` });
  if (run.id === 'semibatch') out.push({ t: 1, text: '세미배치 설계(가정): 원료를 나눠 넣어 반응기에 쌓인 양이 적고, 낮은 압력에서 크게 배출합니다.' });
  if (run.burst) {
    out.push({ t: Math.max(1, run.burstAt - EVAC_BEFORE), text: '대표가 작업자들에게 떨어지라고 손짓했습니다(CSB 9쪽). 이 장면에서는 모두 대피한 것으로 연출합니다(시각은 가정).' });
    const near = s.find((x) => x.T >= T2ON_K - 10);
    if (near) out.push({ t: near.t, text: '약 199°C(390°F)에 다가가는 중 — 이 온도를 넘으면 원하지 않는 2차 반응이 시작됩니다(CSB 25쪽).' });
    out.push({ t: run.burstAt, text: '2차 반응 시작 → 13:33 반응기 파열 · 폭발 (CSB 보고서 요약 1쪽·25쪽)' });
  } else {
    out.push({ t: T_END - 60, text: '✓ 폭주 없이 온도가 내려가거나 안정됐습니다(가정 모델).' });
  }
  return out.sort((a, b) => a.t - b.t);
}

export function captionAt(caps, t) {
  let cur = caps[0];
  for (const c of caps) if (c.t <= t) cur = c;
  return cur;
}
