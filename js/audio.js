// audio.js — 효과음(파일 없이 Web Audio로 직접 만든다). 사용자가 한 번 클릭·키를 누른 뒤에만 소리가 난다.
let ctx = null;
let enabled = true;
let alarmTimer = null;

export function unlock() {
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch { ctx = null; }
}
export const ready = () => Boolean(ctx && ctx.state === 'running' && enabled);
export function setEnabled(on) { enabled = on; if (!on) setAlarm(false); }

function beep(freq, dur, gain = 0.06) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'square';
  o.frequency.value = freq;
  g.gain.setValueAtTime(gain, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
  o.connect(g).connect(ctx.destination);
  o.start();
  o.stop(ctx.currentTime + dur);
}

// 경보음: 두 음을 번갈아(작게)
export function setAlarm(on) {
  if (on && !alarmTimer) {
    let k = 0;
    alarmTimer = setInterval(() => { if (ready()) beep(k++ % 2 ? 660 : 880, 0.22); }, 450);
  } else if (!on && alarmTimer) {
    clearInterval(alarmTimer);
    alarmTimer = null;
  }
}

// 폭발음: 잡음 터짐 + 낮은 울림
export function boom() {
  if (!ready()) return;
  const len = ctx.sampleRate * 3.5;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let seed = 12345;
  for (let i = 0; i < len; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff; // 고정 시드 잡음
    d[i] = ((seed / 0x7fffffff) * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.6));
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(1800, ctx.currentTime);
  lp.frequency.exponentialRampToValueAtTime(120, ctx.currentTime + 2.5);
  const g = ctx.createGain();
  g.gain.value = 0.9;
  src.connect(lp).connect(g).connect(ctx.destination);
  src.start();
  const o = ctx.createOscillator();
  const og = ctx.createGain();
  o.frequency.setValueAtTime(70, ctx.currentTime);
  o.frequency.exponentialRampToValueAtTime(28, ctx.currentTime + 2);
  og.gain.setValueAtTime(0.7, ctx.currentTime);
  og.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 2.5);
  o.connect(og).connect(ctx.destination);
  o.start();
  o.stop(ctx.currentTime + 2.6);
}
