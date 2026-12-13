// operator-game.js — 운전원 계기판 체험(휴대폰 phone.html과 큰 화면 R 키 체험이 같이 쓴다).
// 계기판 숫자는 reactor.js의 '조치 없는 실제 경과'를 30배 빠르게 보여 준다(교육용 가정 모델).
// 경보가 울린 뒤 처음 누른 버튼과 그때까지 걸린 시간(ms)만 결과로 돌려준다.
import {
  actualRun, alarmSec, sampleAt, clockText, fmtC, fmtBar, PHONE_SPEED, BUTTONS, ALARM_K,
} from './sim.js';

// 버튼 순서: 정답을 가운데에 둔다(맨 위만 누르는 습관을 피하려고)
const ORDER = ['ignore', 'cool', 'other'];

const CSS = `
.og { display: flex; flex-direction: column; gap: 10px; color: #f4f6fa; font-family: "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; }
.og-top { display: flex; justify-content: space-between; align-items: baseline; font-size: 18px; color: #aab4c3; }
.og-clock { font-size: 28px; font-weight: 800; color: #fff; font-variant-numeric: tabular-nums; }
.og-gauge { background: #101722; border: 2px solid #2b3648; border-radius: 14px; padding: 10px 14px; }
.og-gauge .lbl { font-size: 18px; color: #aab4c3; }
.og-gauge .val { font-size: 48px; font-weight: 900; font-variant-numeric: tabular-nums; line-height: 1.1; }
.og-row { display: flex; gap: 10px; }
.og-row .og-gauge { flex: 1; }
.og-row .val { font-size: 30px; }
.og-lamp { text-align: center; font-size: 24px; font-weight: 900; padding: 12px; border-radius: 14px; background: #1c2b22; color: #9ff0b8; border: 2px solid #2f5a3d; }
.og-lamp.on { background: #5a0f0a; color: #fff; border-color: #ff5a3c; animation: og-blink 0.5s steps(2) infinite; }
@keyframes og-blink { 50% { background: #a3180e; } }
.og-btns { display: grid; gap: 10px; }
.og-btns button { font-size: 24px; font-weight: 800; padding: 18px 10px; border-radius: 14px; border: 2px solid #4a5870; background: #243046; color: #fff; touch-action: manipulation; }
.og-btns button .k { font-size: 16px; color: #aab4c3; margin-left: 6px; font-weight: 600; }
.og-btns button[data-b="cool"] { background: #0f3a66; border-color: #4fb3ff; }
.og-msg { min-height: 28px; text-align: center; font-size: 20px; font-weight: 700; }
.og-note { font-size: 15px; color: #8c96a6; text-align: center; margin: 0; }
`;

/**
 * @param {HTMLElement} root
 * @param {{onDone:(r:{button:string, ms:number})=>void, keys?:boolean}} opts
 */
export function createOperatorGame(root, { onDone, keys = false }) {
  if (!document.getElementById('og-style')) {
    const st = document.createElement('style');
    st.id = 'og-style';
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  root.innerHTML = `
    <div class="og">
      <div class="og-top"><span>반응기 운전 계기판</span><span class="og-clock" data-o="clock">13:22:00</span></div>
      <div class="og-gauge"><div class="lbl">반응기 온도</div><div class="val" data-o="temp">—</div></div>
      <div class="og-row">
        <div class="og-gauge"><div class="lbl">압력</div><div class="val" data-o="pres">—</div></div>
        <div class="og-gauge"><div class="lbl">냉각수</div><div class="val" data-o="cool">—</div></div>
      </div>
      <div class="og-lamp" data-o="lamp">경보 없음</div>
      <div class="og-msg" data-o="msg">경보가 울리면 알맞은 버튼을 누르세요</div>
      <div class="og-btns">${ORDER.map((b, i) => `<button data-b="${b}">${BUTTONS[b].name}${keys ? `<span class="k">(${i + 1})</span>` : ''}</button>`).join('')}</div>
      <p class="og-note">시간은 실제보다 ${PHONE_SPEED}배 빠르게 흐릅니다 · 교육용 가정 모델</p>
    </div>`;
  const q = (k) => root.querySelector(`[data-o="${k}"]`);
  const run = actualRun();
  const tAlarm = alarmSec(run);
  const tEnd = run.burstAt; // 이때까지 아무것도 누르지 않으면 '누르지 않음'
  // 시간은 프레임 수가 아니라 실제 시계(performance.now)로 센다.
  // 화면이 잠깐 멈췄다 다시 그려져도 계기판 시각과 반응시간이 서로 어긋나지 않게.
  const st = { phase: 'idle', t: 0, t0: 0, startAt: 0, alarmAt: 0, raf: 0 };
  const ALARM_WINDOW_MS = ((tEnd - tAlarm) / PHONE_SPEED) * 1000; // 경보 뒤 이 시간 안에 안 누르면 '누르지 않음'

  // 진동은 사용자가 화면을 한 번 누른 뒤에만(브라우저 규칙)
  function vibrate(p) { try { if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(p); } catch { /* 없음 */ } }

  function draw() {
    const s = sampleAt(run, st.t);
    q('clock').textContent = clockText(st.t);
    q('temp').textContent = fmtC(s.T);
    q('temp').style.color = s.T >= ALARM_K ? '#ff8a70' : '#fff';
    q('pres').textContent = fmtBar(s.P);
    q('cool').textContent = st.t <= 0 ? '✓ 흐름' : '✕ 멈춤';
  }

  function finish(button) {
    if (st.phase !== 'alarm' && button !== 'none') return;
    const ms = Math.max(0, Math.round(performance.now() - st.alarmAt));
    st.phase = 'done';
    cancelAnimationFrame(st.raf);
    q('lamp').classList.remove('on');
    q('msg').textContent = button === 'none' ? '시간이 다 됐어요' : `${BUTTONS[button].name} — 경보 뒤 ${(ms / 1000).toFixed(2)}초`;
    onDone({ button, ms });
  }

  function loop() {
    if (st.phase !== 'wait' && st.phase !== 'alarm') return;
    const now = performance.now();
    if (st.phase === 'wait') {
      st.t = st.t0 + ((now - st.startAt) / 1000) * PHONE_SPEED;
      if (st.t >= tAlarm) {
        st.t = tAlarm;
        draw();
        q('lamp').textContent = '⚠ 온도 경보 · 냉각수 멈춤';
        q('lamp').classList.add('on');
        q('msg').textContent = '지금!';
        vibrate([80, 60, 80]);
        st.phase = 'alarm';
        st.alarmAt = now; // 경보가 화면에 그려진 때부터 잰다(이 프레임에 그려짐)
        st.raf = requestAnimationFrame(loop);
        return;
      }
    } else {
      const since = now - st.alarmAt;
      if (since >= ALARM_WINDOW_MS) { st.t = tEnd; draw(); finish('none'); return; }
      st.t = tAlarm + (since / 1000) * PHONE_SPEED;
    }
    draw();
    st.raf = requestAnimationFrame(loop);
  }

  function press(b) {
    if (st.phase === 'wait') { q('msg').textContent = '아직 경보 전이에요. 계기판을 지켜보세요'; return; }
    if (st.phase === 'alarm') finish(b);
  }
  root.querySelectorAll('[data-b]').forEach((el) => el.addEventListener('pointerdown', (e) => { e.preventDefault(); press(el.dataset.b); }));

  return {
    /** 체험 시작: 시작 시각을 조금씩 바꿔 경보 시점을 외우지 못하게 한다 */
    start() {
      cancelAnimationFrame(st.raf);
      st.t0 = -30 + Math.random() * 90;
      st.t = st.t0;
      st.startAt = performance.now();
      st.phase = 'wait';
      q('lamp').textContent = '경보 없음';
      q('lamp').classList.remove('on');
      q('msg').textContent = '경보가 울리면 알맞은 버튼을 누르세요';
      draw();
      st.raf = requestAnimationFrame(loop);
    },
    stop() { st.phase = 'idle'; cancelAnimationFrame(st.raf); },
    /** 키보드 1·2·3 (R 키 체험용) */
    key(k) { const b = ORDER[Number(k) - 1]; if (b) press(b); },
    get phase() { return st.phase; },
  };
}
