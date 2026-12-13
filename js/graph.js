// graph.js — 온도·압력 그래프(캔버스 2D). 선은 색과 함께 '점선 모양'으로도 구분한다(색만으로 구분하지 않음).
import { K2C, PA2BAR } from './reactor.js';
import { SCENARIOS, MINE, T_START, T_END, clockText } from './sim.js';

const FONT = '"Malgun Gothic", "Apple SD Gothic Neo", system-ui, sans-serif';

function setup(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w, h };
}

/**
 * 그래프 하나 그리기
 * opts: { kind: 'T'|'P', runs, show: [ids], selected, t, lastChance, refLine: {v, label} }
 */
export function drawGraph(canvas, opts) {
  const { g, w, h } = setup(canvas);
  const pad = { l: 52, r: 10, t: 26, b: 24 };
  const kind = opts.kind;
  const yMin = kind === 'T' ? 150 : 0;
  const yMax = kind === 'T' ? 230 : 35;
  const val = (s) => (kind === 'T' ? K2C(s.T) : PA2BAR(s.P));
  const X = (t) => pad.l + ((t - T_START) / (T_END - T_START)) * (w - pad.l - pad.r);
  const Y = (v) => pad.t + (1 - (Math.min(yMax, Math.max(yMin, v)) - yMin) / (yMax - yMin)) * (h - pad.t - pad.b);

  g.clearRect(0, 0, w, h);
  g.fillStyle = 'rgba(10,14,18,0.6)';
  g.fillRect(0, 0, w, h);
  // 제목
  g.fillStyle = '#e8eef4';
  g.font = `bold 18px ${FONT}`;
  g.textBaseline = 'top';
  g.fillText(kind === 'T' ? '반응기 온도 (°C)' : '반응기 압력 (bar)', pad.l, 4);
  // 눈금
  g.font = `14px ${FONT}`;
  g.fillStyle = '#9fb0c0';
  g.strokeStyle = 'rgba(255,255,255,0.1)';
  g.lineWidth = 1;
  const stepY = kind === 'T' ? 20 : 10;
  for (let v = yMin; v <= yMax; v += stepY) {
    g.beginPath(); g.moveTo(pad.l, Y(v)); g.lineTo(w - pad.r, Y(v)); g.stroke();
    g.textBaseline = 'middle';
    g.fillText(String(v), 8, Y(v));
  }
  g.textBaseline = 'bottom';
  for (let t = 0; t <= T_END; t += 240) {
    g.beginPath(); g.moveTo(X(t), pad.t); g.lineTo(X(t), h - pad.b); g.stroke();
    g.fillText(clockText(t).slice(0, 5), X(t) - 18, h - 2);
  }
  // 기준선(2차 반응 온도 / 파열판 압력)
  if (opts.refLine) {
    g.save();
    g.setLineDash([6, 4]);
    g.strokeStyle = '#ffcf66';
    g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(pad.l, Y(opts.refLine.v)); g.lineTo(w - pad.r, Y(opts.refLine.v)); g.stroke();
    g.restore();
    g.fillStyle = '#ffcf66';
    g.font = `14px ${FONT}`;
    g.textBaseline = 'bottom';
    g.fillText(opts.refLine.label, pad.l + 4, Y(opts.refLine.v) - 2);
  }
  // '멈출 수 있는 마지막 순간' 세로선
  if (opts.lastChance != null) {
    const x = X(opts.lastChance);
    g.save();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2;
    g.setLineDash([2, 3]);
    g.beginPath(); g.moveTo(x, pad.t); g.lineTo(x, h - pad.b); g.stroke();
    g.restore();
    if (kind === 'T') {
      g.fillStyle = '#ffffff';
      g.font = `bold 14px ${FONT}`;
      g.textBaseline = 'top';
      g.textAlign = 'right';
      g.fillText('마지막 순간 ▶', x - 3, pad.t + 2);
      g.textAlign = 'left';
    }
  }
  // 선(시나리오별). 현재 시각까지만 그리고, 나머지는 흐리게(비교 켜짐일 때)
  for (const sc of [...SCENARIOS, MINE]) {
    if (!opts.show.includes(sc.id)) continue;
    const run = opts.runs[sc.id];
    if (!run) continue;
    const sel = sc.id === opts.selected;
    const draw = (from, to, alpha) => {
      g.save();
      g.globalAlpha = alpha;
      g.strokeStyle = sc.color;
      g.lineWidth = sel ? 3.5 : 2;
      g.setLineDash(sc.dash);
      g.beginPath();
      let started = false;
      // 0초 이전(정상 운전)은 평평한 선
      if (from < 0) { g.moveTo(X(Math.max(T_START, from)), Y(val(run.samples[0]))); g.lineTo(X(0), Y(val(run.samples[0]))); started = true; }
      for (const s of run.samples) {
        if (s.t < Math.max(0, from) || s.t > to) continue;
        if (!started) { g.moveTo(X(s.t), Y(val(s))); started = true; } else g.lineTo(X(s.t), Y(val(s)));
      }
      g.stroke();
      g.restore();
    };
    draw(T_START, opts.t, 1);
    if (opts.preview) draw(opts.t, T_END, 0.28);
    // 끝 표시: ✕ 파열 / ✓ 멈춤 (현재 시각이 지나갔을 때만)
    g.font = `bold 15px ${FONT}`;
    g.textBaseline = 'middle';
    g.fillStyle = sc.color;
    if (run.burst && opts.t >= run.burstAt) {
      g.fillText('✕', X(run.burstAt) + 3, Y(yMax) + 8);
    } else if (!run.burst && opts.t >= T_END - 1) {
      g.fillText('✓', w - pad.r - 14, Y(val(run.samples[run.samples.length - 1])) - 10);
    }
  }
  // 현재 시각 세로선
  const xn = X(Math.min(T_END, Math.max(T_START, opts.t)));
  g.strokeStyle = 'rgba(255,255,255,0.7)';
  g.lineWidth = 1;
  g.setLineDash([]);
  g.beginPath(); g.moveTo(xn, pad.t); g.lineTo(xn, h - pad.b); g.stroke();
}

// 제어실 3D 모니터용 작은 그래프(선택된 시나리오의 온도만)
export function drawMonitor(canvas, run, t, alarm) {
  const g = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  g.fillStyle = alarm ? '#2a0b08' : '#0b1a14';
  g.fillRect(0, 0, w, h);
  g.fillStyle = alarm ? '#ff8a70' : '#5dff9a';
  g.font = `bold 30px ${FONT}`;
  g.textBaseline = 'top';
  g.fillText(alarm ? '⚠ 온도 경보' : '반응기 온도', 18, 12);
  const cur = run.samples[Math.max(0, Math.min(run.samples.length - 1, Math.floor(Math.max(0, t))))];
  g.font = `bold 44px ${FONT}`;
  g.textAlign = 'right';
  g.fillText(`${K2C(cur.T).toFixed(1)}°C`, w - 18, 8);
  g.textAlign = 'left';
  const X = (tt) => 18 + ((tt - T_START) / (T_END - T_START)) * (w - 36);
  const Y = (k) => h - 16 - ((Math.min(230, Math.max(150, K2C(k))) - 150) / 80) * (h - 90);
  g.strokeStyle = g.fillStyle;
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(X(T_START), Y(run.samples[0].T));
  for (const s of run.samples) { if (s.t > t) break; g.lineTo(X(s.t), Y(s.T)); }
  g.stroke();
}
