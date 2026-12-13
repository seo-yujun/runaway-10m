// workers.js — 작업자 5명 + 대기·걷기·뛰기 애니메이션
// 모양: Quaternius 캐릭터(CC0, public/vendor/models/quaternius). 못 불러오면 코드로 만든 단순한 사람 모양.
// 사람이 다치거나 쓰러지는 장면은 만들지 않는다(CLAUDE.md). 모델 파일에 Death·HitRecieve·Punch·Gun 같은
// 동작도 들어 있지만, 아래 CLIPS에 적은 대기(Idle)·걷기(Walk)·뛰기(Run)만 꺼내 쓴다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { SPOTS } from './plant.js';

const MODEL_DIR = 'vendor/models/quaternius/';
const MODEL_FILES = ['Worker', 'Casual_2', 'Farmer'];
const CLIPS = { idle: 'Idle', walk: 'Walk', run: 'Run' }; // 이 세 가지만 쓴다
const HEIGHT = 1.75; // 사람 키(m)
// 애니메이션 한 번에 실제로 나아가는 속도에 맞춰 재생 속도를 조절(발이 미끄러지지 않게, 눈으로 맞춘 값)
const CLIP_SPEED = { idle: 1, walk: 1.0, run: 1.05 };

// 캐릭터 파일 3개를 불러온다. 하나라도 실패하면 null(코드로 만든 모양을 쓴다).
export async function loadWorkerModels() {
  const loader = new GLTFLoader();
  const out = {};
  try {
    for (const name of MODEL_FILES) {
      const g = await loader.loadAsync(MODEL_DIR + name + '.gltf');
      const clips = {};
      for (const [mode, clipName] of Object.entries(CLIPS)) {
        const c = g.animations.find((a) => a.name === clipName);
        if (!c) throw new Error(name + ': ' + clipName + ' 없음');
        clips[mode] = c;
      }
      // 키 맞추기
      g.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(g.scene);
      const h = box.max.y - box.min.y;
      out[name] = { scene: g.scene, clips, scale: h > 0 ? HEIGHT / h : 1, footY: box.min.y };
    }
    return out;
  } catch (e) {
    console.warn('작업자 모델을 불러오지 못해 단순한 모양을 씁니다:', e.message);
    return null;
  }
}

function makeModelBody(model) {
  const root = new THREE.Group();
  const body = SkeletonUtils.clone(model.scene);
  body.scale.setScalar(model.scale);
  body.position.y = -model.footY * model.scale;
  // 한 사람이 13조각으로 나뉘어 있고 조각마다 뼈대를 따로 계산해서 느렸다(3단계 뒤 측정: 약 15fps 손해).
  // 뼈 목록이 같으면 뼈대 하나를 같이 쓰게 묶는다.
  let shared = null;
  body.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = false;
    o.receiveShadow = false;
    o.frustumCulled = false;
    if (!o.isSkinnedMesh) return;
    if (!shared) { shared = o.skeleton; return; }
    const same = o.skeleton.bones.length === shared.bones.length && o.skeleton.bones.every((bn, k) => bn === shared.bones[k]);
    if (same) o.bind(shared, o.bindMatrix);
  });
  root.add(body);
  if (!SHADOW_MAT) SHADOW_MAT = new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false });
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), SHADOW_MAT);
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.025;
  root.add(blob);
  const mixer = new THREE.AnimationMixer(body);
  const actions = {};
  for (const [mode, clip] of Object.entries(model.clips)) actions[mode] = mixer.clipAction(clip);
  return { root, mixer, actions };
}

const SPEED = { idle: 0, walk: 1.4, run: 4.2 }; // m/s

// 공유 도형·재질(작업자 여러 명이 같이 써서 가볍게)
const GEO = {
  torso: new THREE.CapsuleGeometry(0.2, 0.45, 4, 10),
  head: new THREE.SphereGeometry(0.13, 14, 10),
  hat: new THREE.SphereGeometry(0.155, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
  brim: new THREE.CylinderGeometry(0.2, 0.2, 0.02, 16),
  limb: new THREE.CapsuleGeometry(0.065, 0.42, 3, 8),
  vest: new THREE.CylinderGeometry(0.215, 0.215, 0.32, 12, 1, true),
};
GEO.limb.translate(0, -0.27, 0); // 어깨·엉덩이를 축으로 돌도록 위쪽 끝을 원점에

function shadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
let SHADOW_MAT = null;

function makeBody(colors) {
  const skin = new THREE.MeshStandardMaterial({ color: colors.skin, roughness: 0.8 });
  const suit = new THREE.MeshStandardMaterial({ color: colors.suit, roughness: 0.85 });
  const hatM = new THREE.MeshStandardMaterial({ color: colors.hat, roughness: 0.4 });
  const vestM = new THREE.MeshStandardMaterial({ color: 0xd8ff2a, emissive: 0x2a3300, roughness: 0.7 });
  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 0.92;
  root.add(hips);
  const torso = new THREE.Mesh(GEO.torso, suit);
  torso.position.y = 0.38;
  hips.add(torso);
  const vest = new THREE.Mesh(GEO.vest, vestM);
  vest.position.y = 0.42;
  hips.add(vest);
  const head = new THREE.Mesh(GEO.head, skin);
  head.position.y = 0.88;
  hips.add(head);
  const hat = new THREE.Mesh(GEO.hat, hatM);
  hat.position.y = 0.92;
  const brim = new THREE.Mesh(GEO.brim, hatM);
  brim.position.y = 0.925;
  hips.add(hat, brim);
  const limb = (x, y, mat) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    const m = new THREE.Mesh(GEO.limb, mat);
    pivot.add(m);
    hips.add(pivot);
    return pivot;
  };
  const parts = {
    armL: limb(-0.27, 0.62, suit), armR: limb(0.27, 0.62, suit),
    legL: limb(-0.1, 0.02, suit), legR: limb(0.1, 0.02, suit),
    hips,
  };
  root.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  // 발밑 그림자(그림자 계산 없이 가볍게)
  if (!SHADOW_MAT) SHADOW_MAT = new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false });
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), SHADOW_MAT);
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.025;
  root.add(blob);
  return { root, parts };
}

class Worker {
  constructor(name, colors, path, { mode = 'walk', start = 0, model = null } = {}) {
    this.name = name;
    if (model) {
      const { root, mixer, actions } = makeModelBody(model);
      this.root = root;
      this.mixer = mixer;
      this.actions = actions;
      this.playing = null;
    } else {
      const { root, parts } = makeBody(colors);
      this.root = root;
      this.parts = parts;
    }
    this.path = path.map((p) => p.clone());
    this.i = start % this.path.length;
    this.root.position.copy(this.path[this.i]);
    this.mode = mode;          // 'idle' | 'walk' | 'run'
    this.baseMode = mode;
    this.phase = name.length * 1.3 + start * 2.1; // 애니메이션 위상(고정값, 사람마다 조금씩 다르게)
    this.target = null;        // 대피 목적지
    this.done = false;
  }

  setMode(m) { this.mode = m; }

  // 대피: 경로를 따라 정문 밖으로 뛰어나간다(사람은 다치지 않는다)
  evacuate(route) {
    this.path = route.map((p) => p.clone());
    this.i = 0;
    this.mode = 'run';
    this.evacuating = true;
  }

  update(dt) {
    const speed = SPEED[this.mode];
    if (speed > 0 && this.path.length > 1 && !this.done) {
      const nextI = (this.i + 1) % this.path.length;
      const tgt = this.path[nextI];
      const pos = this.root.position;
      const d = tgt.clone().sub(pos);
      d.y = 0;
      const dist = d.length();
      if (dist < 0.05) {
        this.i = nextI;
        if (this.evacuating && nextI === this.path.length - 1) { this.done = true; this.mode = 'idle'; }
      } else {
        const step = Math.min(dist, speed * dt);
        pos.addScaledVector(d.normalize(), step);
        const yaw = Math.atan2(d.x, d.z);
        let dy = yaw - this.root.rotation.y;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.root.rotation.y += dy * Math.min(1, dt * 8);
      }
    }
    // 모델 캐릭터: 상태가 바뀌면 동작을 부드럽게 바꾼다(0.3초)
    if (this.mixer) {
      if (this.playing !== this.mode) {
        const next = this.actions[this.mode];
        next.reset();
        next.timeScale = CLIP_SPEED[this.mode];
        next.play();
        if (this.playing) this.actions[this.playing].crossFadeTo(next, this.playing ? 0.3 : 0, false);
        else next.time = (this.phase * 0.37) % next.getClip().duration; // 사람마다 동작 시작점을 조금씩 다르게(고정값)
        this.playing = this.mode;
      }
      this.mixer.update(dt);
      return;
    }
    // 코드로 만든 모양: 팔다리 흔들기
    const p = this.parts;
    const amp = this.mode === 'run' ? 0.9 : this.mode === 'walk' ? 0.45 : 0.04;
    const freq = this.mode === 'run' ? 11 : this.mode === 'walk' ? 6.5 : 1.6;
    this.phase += dt * freq;
    const s = Math.sin(this.phase);
    p.legL.rotation.x = s * amp;
    p.legR.rotation.x = -s * amp;
    p.armL.rotation.x = -s * amp * (this.mode === 'run' ? 1.1 : 0.8);
    p.armR.rotation.x = s * amp * (this.mode === 'run' ? 1.1 : 0.8);
    p.hips.position.y = 0.92 + (this.mode === 'idle' ? Math.sin(this.phase) * 0.005 : Math.abs(Math.cos(this.phase)) * (this.mode === 'run' ? 0.06 : 0.025));
    p.hips.rotation.x = this.mode === 'run' ? 0.18 : 0;
  }
}

const V = (x, z) => new THREE.Vector3(x, 0, z);
const C = SPOTS.controlRoom;

export function createWorkers(scene, models = null) {
  // 누가 어떤 캐릭터인지(모델이 있을 때): 작업복(Worker) 3명, 멜빵 작업복(Farmer) 1명, 평상복(Casual_2) 1명
  const pick = (name) => (models ? models[name] : null);
  const colors = [
    { suit: 0x2c4f7c, hat: 0xffffff, skin: 0xc99a76 },
    { suit: 0x3d4a3a, hat: 0xf2c400, skin: 0x8d5a3b },
    { suit: 0x6b3b23, hat: 0xf2c400, skin: 0xe0b48f },
    { suit: 0x2c4f7c, hat: 0xff8a00, skin: 0xb07a55 },
    { suit: 0x444b52, hat: 0xffffff, skin: 0xd5a882 },
  ];
  // 처음 자리에 작업자들을 만든다(처음으로 되돌릴 때도 이 함수로 다시 만든다)
  const list = [];
  function spawn() {
    for (const w of list) scene.remove(w.root);
    list.length = 0;
    list.push(
      // 운전원: 제어실 안 계기판 앞(대기)
      new Worker('운전원', colors[0], [V(C.x + 1.6, C.z + 0.6)], { mode: 'idle', model: pick('Casual_2') }),
      // 현장 작업자: 반응기 주변 순찰(걷기)
      new Worker('현장 작업자 1', colors[1], [V(6, 6.5), V(6, -6), V(-6.5, -6), V(-6.5, 6.5)], { mode: 'walk', model: pick('Worker') }),
      new Worker('현장 작업자 2', colors[2], [V(-9, 3), V(-3, 6.5), V(3, 6.8), V(-9, 3)], { mode: 'walk', start: 1, model: pick('Worker') }),
      // 마당 작업자: 창고 앞(걷기)
      new Worker('작업자 3', colors[3], [V(-14, -10), V(-10, -10), V(-10, -6), V(-14, -6)], { mode: 'walk', start: 2, model: pick('Farmer') }),
      // 정비원: 기계 옆(대기)
      new Worker('정비원', colors[4], [V(9.5, 5.5)], { mode: 'idle', model: pick('Worker') }),
    );
    for (const w of list) scene.add(w.root);
    list[0].root.rotation.y = Math.PI / 2;
    list[4].root.rotation.y = -Math.PI / 2;
  }
  spawn();

  // 대피 경로: 각자 자리에서 정문(z=+34) 밖 집결지로
  const assembly = V(0, 70);
  function evacuateAll() {
    list.forEach((w, k) => {
      const p = w.root.position.clone();
      const side = (k - 2) * 1.2;
      const route = [p];
      if (w === list[0]) route.push(V(C.x, C.z + 3)); // 제어실 문 쪽으로 나와서
      route.push(V(side, 30), V(side, 34), assembly.clone().add(V(side, (k % 2) * 1.2)));
      w.evacuate(route);
    });
  }
  const api = {
    list,
    update(dt) { for (const w of list) w.update(dt); },
    evacuateAll,
    reset: spawn,
    allEvacuated: () => list.every((w) => w.done),
    // 폭발 순간까지 집결지에 못 갔으면 바로 집결지로 옮긴다(폭발 장면에 사람이 없도록)
    finishEvacuation() {
      if (list.some((w) => !w.evacuating)) evacuateAll();
      for (const w of list) {
        if (w.done) continue;
        w.root.position.copy(w.path[w.path.length - 1]);
        w.done = true;
        w.mode = 'idle';
      }
    },
  };
  return api;
}
