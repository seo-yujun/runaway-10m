// main.js — 3D 장면 + 시뮬레이션 연결(3단계)
// 반응기 계산은 reactor.js, 시나리오·시각은 sim.js, 그래프는 graph.js, 폭발은 explosion.js.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { buildPlant, SPOTS, rng } from './plant.js';
import { createWorkers, loadWorkerModels } from './workers.js';
import { createPerf } from './perf.js';
import { createExplosion } from './explosion.js';
import { drawGraph, drawMonitor } from './graph.js';
import * as audio from './audio.js';
import { ask, REASON_TEXT } from './ai.js';
import { alarmInput, causeInput } from './ai-inputs.js';
import { createRelay, newTopic } from './relay.js';
import { createStory, SCENES, TOTAL, mmss, lateText, lateLevel } from './story.js';
import { createOperatorGame } from './operator-game.js';
import { PA2BAR, K2C, DEFAULTS } from './reactor.js';
import {
  SCENARIOS, T_START, T_END, ALARM_K, T2ON_K, EVAC_BEFORE, runAll, sampleAt, timeLeft, lastChanceSec,
  clockText, captionsFor, captionAt, fmtC, fmtF, fmtBar, fmtMinSec,
  MINE, BUTTONS, mineRun, alarmSec,
} from './sim.js';

const $ = (s) => document.querySelector(s);

// ── 렌더러·장면·카메라 ─────────────────────────────────────
const canvas = $('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.85;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoft보다 가볍다
renderer.shadowMap.autoUpdate = false; // 그림자는 움직이지 않는 구조물만 → 필요할 때만 다시 계산

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xc9d6e2, 140, 420);
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 1200);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.495;
controls.minDistance = 2;
controls.maxDistance = 260;

const sun = new THREE.DirectionalLight(0xfff3e0, 2.6);
sun.position.set(-40, 55, 35); // 12월 한낮, 남쪽 하늘(가상)
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 10, far: 160 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun);
scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x5a5348, 0.35));

const pmrem = new THREE.PMREMGenerator(renderer);
new RGBELoader().load('vendor/hdri/kloofendal_48d_partly_cloudy_puresky_1k.hdr', (hdr) => {
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = hdr;
  scene.environment = pmrem.fromEquirectangular(hdr).texture;
  scene.backgroundIntensity = 0.9;
  renderer.shadowMap.needsUpdate = true;
}, undefined, () => { scene.background = new THREE.Color(0xa9c6e6); });

// ── 시점 4개(+ 폭발 장면용) ────────────────────────────────
const C = SPOTS.controlRoom;
const VIEWS = {
  overview: { pos: new THREE.Vector3(30, 21, 36), target: new THREE.Vector3(-2, 3, 0) },
  reactor: { pos: new THREE.Vector3(6.5, 6.5, 9.5), target: new THREE.Vector3(0, 3.8, 0) },
  control: { pos: new THREE.Vector3(C.x - 1.6, C.y + 1.7, C.z - 1.2), target: new THREE.Vector3(C.x + 6, 2.2, C.z - 0.6) },
  neighbor: { pos: new THREE.Vector3(36, 7, 96), target: new THREE.Vector3(8, 4, 14) },
  sky: { pos: new THREE.Vector3(80, 150, 190), target: new THREE.Vector3(0, 0, 0) }, // 타이틀: 하늘에서 내려오기
  blast: { pos: new THREE.Vector3(70, 28, 110), target: new THREE.Vector3(0, 14, 0) }, // 연기 기둥까지 보이게
};
let tween = null;
function goView(key, instant = false, dur = 1.4) {
  const v = VIEWS[key];
  if (!v) return;
  document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === key)));
  if (instant) {
    camera.position.copy(v.pos);
    controls.target.copy(v.target);
    controls.update();
    tween = null;
    return;
  }
  tween = { t: 0, dur, fromP: camera.position.clone(), fromT: controls.target.clone(), toP: v.pos, toT: v.target };
}
function updateTween(dt) {
  if (!tween) return;
  tween.t += dt;
  const u = Math.min(1, tween.t / tween.dur);
  const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
  camera.position.lerpVectors(tween.fromP, tween.toP, e);
  controls.target.lerpVectors(tween.fromT, tween.toT, e);
  if (u >= 1) tween = null;
}

// ── 장면 만들기 ───────────────────────────────────────────
const plant = await buildPlant(scene);
const workers = createWorkers(scene, await loadWorkerModels());
const explosion = createExplosion(scene, new THREE.Vector3(0, 4, 0));
goView('overview', true);
// 폭발·잔해 재질을 미리 컴파일(폭발 순간 멈춤 방지)
plant.destroy();
explosion.prewarm(renderer, camera);
plant.restore();
renderer.shadowMap.needsUpdate = true;

const perf = createPerf({ renderer, decor: plant.decor, lights: [sun], onChange: (lv, L) => { $('#quality').textContent = L.name; } });

// 근거 자료(facts.json) — verified=true 항목만 화면에 쓴다
let facts = [];
fetch('data/facts.json').then((r) => r.json()).then((d) => { facts = (d.facts || []).filter((f) => f.verified); }).catch(() => {});

// ── 시뮬레이션 상태 ───────────────────────────────────────
const sim = {
  t: T_START,
  playing: false,
  speed: 1,
  scenario: 'actual',
  actionSec: 120,
  compare: true,
  runs: runAll(120),
  caps: null,
  lastChance: null,
  evacuated: false,
  exploded: false,
  afterTimer: 0,
};
sim.caps = captionsFor(sim.runs.actual);
const run = () => sim.runs[sim.scenario];

// 마지막 순간 계산(1초쯤 걸려서 첫 화면 뒤에)
setTimeout(() => {
  sim.lastChance = lastChanceSec();
  $('#lc-text').textContent = `마지막 순간: ${clockText(sim.lastChance)} (비상 냉각 기준, 가정)`;
  redrawGraphs(true);
}, 300);

function resetSim() {
  sim.t = T_START;
  sim.evacuated = false;
  sim.exploded = false;
  sim.afterTimer = 0;
  explosion.reset(perf.level);
  plant.restore();
  workers.reset();
  renderer.shadowMap.needsUpdate = true;
  $('#after').hidden = true;
  applyState(true);
}
function setPlaying(on) {
  sim.playing = on;
  $('#btn-play').textContent = on ? '⏸ 일시정지' : '▶ 시작';
}
function recompute() {
  sim.runs = { ...runAll(sim.actionSec), ...(sim.runs.mine ? { mine: sim.runs.mine } : {}) };
  sim.caps = captionsFor(run());
  resetSim();
}

// ── 화면 조작 ─────────────────────────────────────────────
$('#btn-play').addEventListener('click', () => {
  if (!sim.playing && (sim.exploded || sim.t >= T_END)) resetSim();
  setPlaying(!sim.playing);
});
$('#btn-reset').addEventListener('click', () => { setPlaying(false); resetSim(); goView('overview'); });
document.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => {
  sim.speed = Number(b.dataset.speed);
  document.querySelectorAll('[data-speed]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
}));
document.querySelectorAll('[data-scn]').forEach((b) => b.addEventListener('click', () => {
  revealMine(); // 다시 돌리기 도중에 바꾸면 결과를 바로 보여 준다
  sim.scenario = b.dataset.scn;
  document.querySelectorAll('[data-scn]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  sim.caps = captionsFor(run());
  setPlaying(false);
  resetSim();
}));
$('#action').addEventListener('input', (e) => { $('#action-val').textContent = fmtMinSec(Number(e.target.value)); });
$('#action').addEventListener('change', (e) => { sim.actionSec = Number(e.target.value); setPlaying(false); recompute(); });
$('#compare').addEventListener('change', (e) => { sim.compare = e.target.checked; redrawGraphs(true); });
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => goView(b.dataset.view)));
$('#sound').addEventListener('change', (e) => audio.setEnabled(e.target.checked));
$('#after-close').addEventListener('click', () => { $('#after').hidden = true; });

// ── Claude 도우미(4단계) ─────────────────────────────────────
// 답은 Claude가 쓴 글이라 HTML로 넣기 전에 반드시 글자로 바꾼다(태그가 실행되지 않게).
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const AI_TITLE = { alarm_message: '운전원 경보문', cause_analysis: '원인 후보와 확인 순서', material_info: '물질 위험성 요약' };
let aiBusy = false;
function renderAi(task, d) {
  if (!d) return '<p>예비 답변을 불러오지 못했습니다.</p>';
  if (task === 'alarm_message') {
    return `<p class="big-title"><b>${esc(d.title)}</b></p><p>${esc(d.body)}</p>`
      + `<h3>지금 할 일</h3><ol>${d.actions.map((a) => `<li>${esc(a)}</li>`).join('')}</ol>`;
  }
  if (task === 'cause_analysis') {
    return `<p>${esc(d.summary)}</p><h3>원인 후보</h3><ul>${d.candidates.map((c) => `<li>${esc(c.cause)}<span class="ev">근거: ${esc(c.evidence)}</span></li>`).join('')}</ul>`
      + `<h3>확인 순서</h3><ol>${d.checkOrder.map((a) => `<li>${esc(a)}</li>`).join('')}</ol><p><b>${esc(d.note)}</b></p>`;
  }
  return `<p><b>${esc(d.name)}</b></p><h3>위험 표시</h3><ul>${d.hazards.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>`
    + `<h3>물과의 반응</h3><p>${esc(d.water)}</p><h3>보호구</h3><ul>${d.ppe.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>`
    + `<h3>주의</h3><p>${esc(d.caution)}</p>`;
}
async function runAi(task) {
  if (aiBusy) return;
  aiBusy = true;
  const input = task === 'alarm_message' ? alarmInput(run(), sim.t)
    : task === 'cause_analysis' ? causeInput(run(), sim.t)
      : { material: $('#ai-material').value };
  const badge = $('#ai-badge');
  badge.className = 'ai-badge wait';
  badge.textContent = '… Claude에게 묻는 중';
  $('#ai-title').textContent = AI_TITLE[task];
  $('#ai-body').innerHTML = '<p>잠시만 기다려 주세요(최대 15초).</p>';
  $('#ai-foot').textContent = '';
  $('#ai-card').hidden = false;
  document.querySelectorAll('[data-ai]').forEach((b) => { b.disabled = true; });
  const out = await ask(task, input);
  badge.className = `ai-badge ${out.live ? 'live' : 'offline'}`;
  badge.textContent = out.live ? '✓ Claude 실시간' : '예비 답변(오프라인)';
  $('#ai-body').innerHTML = renderAi(task, out.data);
  const when = task === 'material_info' ? '' : `${clockText(sim.t)} 기준 · 교육용 가정 모델 데이터로 만든 답 · `;
  $('#ai-foot').textContent = out.live
    ? `${when}AI가 쓴 글이라 틀릴 수 있습니다.`
    : `${when}미리 써 둔 답입니다(이유: ${REASON_TEXT[out.reason] || out.reason}).`;
  document.querySelectorAll('[data-ai]').forEach((b) => { b.disabled = false; });
  aiBusy = false;
}
document.querySelectorAll('[data-ai]').forEach((b) => b.addEventListener('click', () => runAi(b.dataset.ai)));
$('#ai-close').addEventListener('click', () => { $('#ai-card').hidden = true; });

// ── 휴대폰 운전원 체험(5단계) ────────────────────────────────
// 중계는 ntfy.sh(공개 알림 서비스). 세션마다 새 주제 이름을 만들어 QR에 넣는다.
const topic = newTopic();
const PHONE_URL_KEY = 'runaway.phoneUrl';
function drawQr(box, text) {
  box.textContent = '';
  if (typeof window.qrcode !== 'function') { box.textContent = 'QR 라이브러리 없음'; return; }
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 2;
  const scale = 6;
  const c = document.createElement('canvas');
  c.width = c.height = (n + quiet * 2) * scale;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) g.fillRect((k + quiet) * scale, (r + quiet) * scale, scale, scale);
  box.appendChild(c);
  box.dataset.url = text;
}
function setPhoneUrl(url, save) {
  let base = url || new URL('phone.html', location.href).toString();
  let full;
  try {
    const u = new URL(base, location.href);
    u.search = '';
    base = u.toString();
    u.searchParams.set('ch', topic);
    full = u.toString();
  } catch {
    $('#phone-url-note').textContent = '✕ 주소 형식이 올바르지 않아요';
    return;
  }
  if (save) { try { localStorage.setItem(PHONE_URL_KEY, base); } catch { /* 저장 못 해도 계속 */ } }
  $('#phone-url').value = base;
  const local = /\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(base);
  const note = $('#phone-url-note');
  note.textContent = local ? '✕ 이 주소는 휴대폰에서 열리지 않아요 → GitHub Pages 주소를 넣어 주세요' : '✓ QR에 이 주소가 들어 있어요';
  note.className = local ? 'small warn' : 'small';
  drawQr($('#qr-box'), full);
  drawQr($('#qr-big-box'), full);
}
let savedUrl = '';
try { savedUrl = localStorage.getItem(PHONE_URL_KEY) || ''; } catch { /* 무시 */ }
setPhoneUrl(savedUrl, false);
$('#phone-url-save').addEventListener('click', () => setPhoneUrl($('#phone-url').value.trim(), true));
const openQrBig = () => { $('#qr-big').hidden = false; };
$('#qr-box').addEventListener('click', openQrBig);
$('#qr-box').addEventListener('keydown', (e) => { if (e.key === 'Enter') openQrBig(); });
$('#qr-big').addEventListener('click', () => { $('#qr-big').hidden = true; });

const RELAY_TEXT = {
  connecting: '중계: 연결 중…',
  live: '✓ 중계 연결됨(실시간)',
  poll: '✓ 중계 연결됨(3초마다 확인)',
  off: '✕ 중계 끊김 → R 키 체험을 쓰세요',
};
const recent = [];
let mineReveal = false; // 다시 돌리기가 끝나면 결과(✓/✕)를 보여 준다
function mineResultText(r) { return r.burst ? '✕ 폭주 — 반응기 파열' : '✓ 멈춤 — 폭주 없음'; }
function onPersonalResult(res) {
  // 자동 시연 중에는 '관객 체험' 장면에서만 다시 돌린다(다른 장면을 끊지 않게). 그 밖에는 기록만.
  if (story.running && story.scene.id !== 'audience') {
    recent.unshift({ ...res, burst: mineRun(res).burst });
    recent.length = Math.min(recent.length, 5);
    return;
  }
  const r = mineRun(res);
  sim.runs.mine = r;
  const b = BUTTONS[res.button];
  recent.unshift({ ...res, burst: r.burst });
  recent.length = Math.min(recent.length, 5);
  $('#mine-big').textContent = `${res.nick} · ${b.ok ? '✓' : '✕'} ${b.name}`;
  $('#mine-text').textContent = (res.button === 'none' ? '경보 뒤 아무 버튼도 누르지 않았습니다' : `경보 뒤 ${(res.ms / 1000).toFixed(2)}초 만에 눌렀습니다`)
    + (r.actionSec != null ? ` → 반응기 시간 ${clockText(r.actionSec)}에 긴급 냉각.` : ' → 조치 없음(실제 경과와 같음).')
    + ' 결과: 다시 돌려 보는 중…';
  $('#mine-recent').innerHTML = recent.slice(1).map((x) => `<li>${esc(x.nick)} — ${BUTTONS[x.button].name} · ${(x.ms / 1000).toFixed(2)}초 · ${x.burst ? '✕ 폭주' : '✓ 멈춤'}</li>`).join('');
  $('#mine-card').hidden = false;
  $('#qr-big').hidden = true;
  if (!$('#kbd').hidden) setTimeout(closeKbd, 1200);
  // 금색 '내 반응기'를 경보 1분 전부터 20배속으로 다시 돌린다
  sim.scenario = 'mine';
  document.querySelectorAll('[data-scn]').forEach((x) => x.setAttribute('aria-pressed', 'false'));
  sim.caps = captionsFor(r);
  setPlaying(false);
  resetSim();
  sim.t = Math.max(T_START, alarmSec() - 60);
  sim.speed = 20;
  document.querySelectorAll('[data-speed]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.speed === '20')));
  applyState(true);
  goView('overview');
  mineReveal = true;
  setPlaying(true);
}
function revealMine() {
  if (!mineReveal) return;
  mineReveal = false;
  const r = sim.runs.mine;
  $('#mine-text').textContent = $('#mine-text').textContent.replace('결과: 다시 돌려 보는 중…', `결과: ${mineResultText(r)}`);
  $('#mine-big').textContent += `  →  ${r.burst ? '✕ 폭주' : '✓ 멈춤'}`;
}
$('#mine-close').addEventListener('click', () => { $('#mine-card').hidden = true; });

const relay = createRelay({
  topic,
  onResult: onPersonalResult,
  onStatus: (st) => {
    $('#relay-status').textContent = RELAY_TEXT[st] || st;
    $('#relay-status').className = st === 'off' ? 'small warn' : 'small';
  },
  log: (m) => console.debug('[relay]', m),
});
relay.start();

// R 키: 노트북 키보드 체험(휴대폰·인터넷이 없을 때)
const kbdGame = createOperatorGame($('#kbd-game'), {
  keys: true,
  onDone: (r) => onPersonalResult({ nick: '키보드', ...r }),
});
function openKbd() { document.activeElement?.blur?.(); $('#kbd').hidden = false; kbdGame.start(); }
function closeKbd() { kbdGame.stop(); $('#kbd').hidden = true; }
$('#btn-kbd').addEventListener('click', openKbd);
$('#kbd-close').addEventListener('click', closeKbd);

const fpsBox = $('#fps');
const fpsToggle = $('#fps-toggle');
function setFpsVisible(on) {
  fpsBox.hidden = !on;
  fpsToggle.checked = on;
  try { localStorage.setItem('runaway.fps', on ? '1' : '0'); } catch { /* 저장 못 해도 괜찮음 */ }
}
let fpsOn = false;
try { fpsOn = localStorage.getItem('runaway.fps') === '1'; } catch { /* 무시 */ }
setFpsVisible(fpsOn);
fpsToggle.addEventListener('change', () => setFpsVisible(fpsToggle.checked));
$('#auto-quality').addEventListener('change', (e) => perf.setAuto(e.target.checked));
$('#panel-toggle').addEventListener('click', () => {
  const p = $('#panel');
  p.classList.toggle('closed');
  $('#panel-toggle').setAttribute('aria-expanded', String(!p.classList.contains('closed')));
});

// 소리는 사용자가 처음 클릭하거나 키를 누른 뒤에만
window.addEventListener('pointerdown', audio.unlock);
window.addEventListener('keydown', audio.unlock);

// ── 5분 자동·수동 시연(6단계) ───────────────────────────────
const hud = document.querySelector('.hud');
function setSpeed(n) {
  sim.speed = n;
  document.querySelectorAll('[data-speed]').forEach((x) => x.setAttribute('aria-pressed', String(Number(x.dataset.speed) === n)));
}
function playScenario(id, t, speed, play) {
  sim.scenario = id;
  document.querySelectorAll('[data-scn]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.scn === id)));
  sim.caps = captionsFor(run());
  setPlaying(false);
  resetSim();
  sim.t = t;
  setSpeed(speed);
  applyState(true);
  if (play) setPlaying(true);
}
function clearStage() {
  for (const id of ['#title-card', '#conclude', '#memorial', '#after', '#ai-card', '#qr-big', '#mine-card', '#help']) $(id).hidden = true;
  if (!$('#kbd').hidden) closeKbd();
  hud.hidden = false;
  sim.captionOverride = null;
  sim.afterTimer = 0; // 앞 장면의 '폭발 뒤 안내문' 예약은 취소
  $('#caption').hidden = false;
}
const factHtml = (ids) => ids.map((id) => facts.find((f) => f.id === id)).filter(Boolean)
  .map((f) => `<p class="fact">${f.text}<span class="src">출처: ${f.source}</span></p>`).join('');
function onScene(scene, idx, later) {
  const a = alarmSec();
  clearStage();
  switch (scene.id) {
    case 'title':
      playScenario('actual', T_START, 1, false);
      goView('sky', true);
      goView('overview', false, 9);
      $('#title-card').hidden = false;
      hud.hidden = true;
      // 발표 중에는 왼쪽 메뉴를 접어 화면을 넓게(☰ 메뉴로 다시 열 수 있음)
      $('#panel').classList.add('closed');
      $('#panel-toggle').setAttribute('aria-expanded', 'false');
      break;
    case 'normal':
      playScenario('actual', -60, 1, true);
      goView('reactor');
      break;
    case 'alarm': // 경보 1분 전부터 5배속 → 경보가 울리면 1배속 + Claude 경보문
      playScenario('actual', a - 60, 5, true);
      goView('reactor');
      later(6, () => goView('control'));
      later(12, () => { setSpeed(1); runAi('alarm_message'); });
      break;
    case 'compare':
      sim.compare = true;
      $('#compare').checked = true;
      playScenario('emergency', a - 60, 20, true);
      goView('overview');
      sim.captionOverride = "'만약에' 4가지를 함께 봅니다 — 흰 점선은 비상 냉각으로 멈출 수 있는 마지막 순간입니다(가정 모델). 조치가 없으면 ✕ 폭주.";
      break;
    case 'audience':
      setPlaying(false);
      $('#qr-big').hidden = false;
      sim.captionOverride = '📱 QR을 찍고 운전원이 되어 보세요 · 휴대폰이 없으면 R 키 · 금색 선 = 내 반응기';
      applyState(true);
      break;
    case 'actual': // 파열 330초 전부터 20배속: 대피 → 폭발 → 연기
      playScenario('actual', sim.runs.actual.burstAt - 330, 20, true);
      goView('overview');
      break;
    case 'cause':
      hud.hidden = true;
      $('#conclude-facts').innerHTML = factHtml(['F5', 'F5c']) || '<p>근거 자료(facts.json)를 불러오지 못했습니다.</p>';
      $('#conclude').hidden = false;
      sim.captionOverride = '원인 분석: 냉각 장치 고장 가능성 — 최종 판단은 공식 조사와 전문가가 합니다.';
      applyState(true);
      runAi('cause_analysis');
      break;
    case 'memorial':
      hud.hidden = true;
      setPlaying(false);
      $('#memorial-facts').innerHTML = factHtml(['F1', 'F2']);
      $('#memorial-src').textContent = '출처: 미국 화학안전조사위원회(CSB) 최종 보고서 2008-3-I-FL(2009) · CSB 보도자료(2009-09-15) · www.csb.gov';
      $('#memorial').hidden = false;
      $('#caption').hidden = true;
      break;
    default:
  }
  updateStoryBar(true);
}
let storyWasPlaying = false;
const story = createStory({
  onScene,
  onPause: (paused) => {
    if (paused) { storyWasPlaying = sim.playing; setPlaying(false); } else if (storyWasPlaying) setPlaying(true);
    updateStoryBar(true);
  },
});
let lastBar = 0;
function updateStoryBar(force = false) {
  document.body.classList.toggle('story-on', story.running);
  if (!story.running) { $('#story-bar').hidden = true; return; }
  const now = performance.now();
  if (!force && now - lastBar < 250) return;
  lastBar = now;
  $('#story-bar').hidden = false;
  $('#story-scene').textContent = `대본 ${story.idx + 1}/${SCENES.length} ${story.scene.name}`;
  $('#story-time').textContent = `${mmss(story.elapsed)} / ${mmss(TOTAL)}`;
  $('#story-mode').textContent = story.paused ? '⏸ 일시정지' : story.auto ? '▶ 자동' : '✋ 수동';
  const late = story.late;
  $('#story-late').textContent = lateText(late);
  $('#story-late').className = `late${lateLevel(late)}`;
}
const toggleHelp = () => { $('#help').hidden = !$('#help').hidden; };
$('#btn-story').addEventListener('click', () => story.start());
$('#btn-help').addEventListener('click', toggleHelp);
$('#help-close').addEventListener('click', toggleHelp);

window.addEventListener('keydown', (e) => {
  if (!$('#kbd').hidden) { // 키보드 체험 중에는 1·2·3과 Esc만(입력칸에 커서가 있어도)
    e.preventDefault();
    if (e.key === 'Escape') closeKbd(); else kbdGame.key(e.key);
    return;
  }
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.key === 'Escape') { $('#qr-big').hidden = true; $('#help').hidden = true; return; }
  if (e.key === ' ' || e.key.startsWith('Arrow')) {
    e.preventDefault(); // 스페이스가 눌린 버튼을 다시 누르거나 화면을 굴리지 않게
    document.activeElement?.blur?.();
    if (e.key === ' ' || e.key === 'ArrowRight') { if (story.running) story.next(); else story.start(); }
    if (e.key === 'ArrowLeft') story.prev();
    return;
  }
  const map = { 1: 'overview', 2: 'reactor', 3: 'control', 4: 'neighbor' };
  if (map[e.key]) goView(map[e.key]);
  const k = e.key.toLowerCase();
  if (k === 'r') openKbd();
  if (k === 'h') toggleHelp();
  if (k === 's') story.start();
  if (k === 'm') { if (story.running) story.toggleAuto(); else story.start(false); updateStoryBar(true); }
  if (k === 'p') {
    if (story.running) story.togglePause();
    else $('#btn-play').click();
  }
  if (k === 'f') { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.(); else document.exitFullscreen?.(); }
  if (k === 'g') setFpsVisible(fpsBox.hidden);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  redrawGraphs(true);
});

// 범례: 선 모양(점선 종류) + 이름 + 결과(✓/✕)
function drawLegend() {
  $('#legend').innerHTML = [...SCENARIOS, ...(sim.runs.mine ? [MINE] : [])].map((sc) => {
    const r = sim.runs[sc.id];
    const res = sim.compare ? (r.burst ? ' ✕' : ' ✓') : '';
    return `<li><svg width="34" height="10" aria-hidden="true"><line x1="0" y1="5" x2="34" y2="5" stroke="${sc.color}" stroke-width="3" stroke-dasharray="${sc.dash.join(' ')}"/></svg>${sc.name}${res}</li>`;
  }).join('');
}

// ── 상태를 화면에 반영 ─────────────────────────────────────
let lastGraph = -1e9;
let lastMonitor = -1e9;
const DISK_BAR = PA2BAR(DEFAULTS.Pdisk);
// 그래프는 실제 시간으로 1초에 10번까지만 다시 그린다(20× 배속에서도 가볍게)
function redrawGraphs(force = false) {
  const now = performance.now();
  if (!force && now - lastGraph < 100) return;
  lastGraph = now;
  const show = sim.compare ? SCENARIOS.map((s) => s.id) : [sim.scenario];
  if (sim.runs.mine && !show.includes('mine')) show.push('mine');
  const common = { runs: sim.runs, show, selected: sim.scenario, t: sim.t, lastChance: sim.lastChance };
  drawGraph($('#g-temp'), { ...common, kind: 'T', refLine: { v: K2C(T2ON_K), label: '2차 반응 약 199°C(390°F) · CSB' } });
  drawGraph($('#g-pres'), { ...common, kind: 'P', refLine: { v: DISK_BAR, label: '파열판 400 psig · CSB' } });
  if (force) drawLegend();
}

let alarmOn = false;
function applyState(force = false) {
  const r = run();
  const s = sampleAt(r, sim.t);
  $('#clock').textContent = clockText(sim.t);
  if (!sim.exploded) {
    plant.setHeat(s.T);
    plant.setPressureNeedle(PA2BAR(s.P) / 40);
    // 냉각수 흐름: 정상·비상 냉각이면 흐르고, 냉각 상실이면 멈춘다
    plant.cooling.setFlow(sim.t <= 0 || s.cooling === 'emergency' ? 1 : 0);
  }
  const alarm = !sim.exploded && s.T >= ALARM_K;
  if (alarm !== alarmOn) { alarmOn = alarm; plant.setAlarm(alarm); audio.setAlarm(alarm); }
  // 파열 뒤에는 모델 온도를 크게 보여 주지 않는다(실측값으로 오해할 수 있어서)
  $('#v-temp').textContent = s.burst ? '—' : fmtC(s.T);
  $('#v-tempf').textContent = s.burst ? '(반응기 파열)' : `(${fmtF(s.T)})`;
  $('#v-pres').textContent = s.burst ? '파열' : fmtBar(s.P);
  const cool = sim.t <= 0 ? '✓ 냉각 정상'
    : s.quenched ? '✓ 반응 중지제 투입(가정)'
      : s.cooling === 'emergency' ? '✓ 비상 냉각 중(가정)' : '✕ 냉각 상실';
  $('#v-cool').textContent = `${cool}${alarm ? ' · ⚠ 경보' : ''}`;
  $('#v-cool').className = cool.startsWith('✕') || alarm ? 'warn' : '';
  const left = timeLeft(r, sim.t);
  $('#v-left').textContent = s.burst ? '✕ 반응기 파열'
    : left === null ? '✓ 폭주 없음(가정 모델)' : `폭주까지(추정): ${fmtMinSec(left)}`;
  $('#v-left').className = left !== null || s.burst ? 'warn' : '';
  $('#caption').textContent = sim.captionOverride || captionAt(sim.caps, sim.t).text;
  redrawGraphs(force);
  if (force || performance.now() - lastMonitor >= 500) { // 3D 모니터는 1초에 2번
    lastMonitor = performance.now();
    drawMonitor(plant.controlRoom.screenCanvas, r, sim.t, alarm);
    plant.controlRoom.screenTex.needsUpdate = true;
  }
}

function explode() {
  sim.exploded = true;
  workers.finishEvacuation(); // 폭발 장면에는 사람이 없다
  plant.destroy();
  renderer.shadowMap.needsUpdate = true;
  explosion.trigger(perf.level);
  audio.boom();
  const fl = $('#flash');
  fl.style.transition = 'none';
  fl.style.opacity = '0.95';
  requestAnimationFrame(() => { fl.style.transition = 'opacity 0.9s ease-out'; fl.style.opacity = '0'; });
  goView('blast');
  sim.afterTimer = 7; // 7초 뒤 안내문
}

function showAfter() {
  const pick = (id) => facts.find((f) => f.id === id);
  const items = ['F1', 'F1b'].map(pick).filter(Boolean);
  $('#after-facts').innerHTML = items.map((f) => `<p class="fact">${f.text}<span class="src">출처: ${f.source}</span></p>`).join('')
    || '<p class="fact">피해 규모 자료(facts.json)를 불러오지 못했습니다.</p>';
  $('#after').hidden = false;
}

// ── 반복 그리기 ──────────────────────────────────────────
const clock = new THREE.Clock();
const shakeRand = rng(33);
let fpsText = 0;
const shakeOff = new THREE.Vector3();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (sim.playing && !sim.exploded) {
    sim.t = Math.min(T_END, sim.t + dt * sim.speed);
    const r = run();
    if (r.burst && !sim.evacuated && sim.t >= r.burstAt - EVAC_BEFORE) {
      sim.evacuated = true;
      workers.evacuateAll();
      goView('overview');
    }
    if (r.burst && sim.t >= r.burstAt) { sim.t = r.burstAt; applyState(true); explode(); revealMine(); }
    if (sim.t >= T_END) { setPlaying(false); revealMine(); }
    applyState();
  }
  story.tick(dt);
  updateStoryBar();
  if (sim.afterTimer > 0) {
    sim.afterTimer -= dt;
    if (sim.afterTimer <= 0) { showAfter(); setPlaying(false); }
  }
  updateTween(dt);
  controls.update();
  plant.update(dt, clock.elapsedTime);
  workers.update(dt);
  explosion.update(dt, camera);
  // 화면 흔들림(폭발 직후)
  const k = explosion.shake();
  camera.position.sub(shakeOff);
  shakeOff.set((shakeRand() - 0.5) * k * 1.6, (shakeRand() - 0.5) * k * 1.2, 0);
  camera.position.add(shakeOff);
  perf.tick(dt);
  fpsText += dt;
  if (!fpsBox.hidden && fpsText > 0.5) {
    fpsText = 0;
    fpsBox.textContent = `${perf.fps.toFixed(0)} fps · 화질 ${perf.levelName} · 그리기 ${renderer.info.render.calls}회 · 삼각형 ${(renderer.info.render.triangles / 1000).toFixed(0)}천`;
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
applyState(true);
$('#loading').hidden = true;
requestAnimationFrame(frame);

// 개발 확인용(콘솔에서 상태 보기). 키·비밀값은 없다.
window.__runaway = { story, onPersonalResult, relay, scene, renderer, camera, controls, plant, perf, sim, explosion, workers, goView, setPlaying, resetSim, applyState };
