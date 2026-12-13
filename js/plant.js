// plant.js — 3D 공장 무대 (가상 재구성)
// 배치는 CSB 보고서의 설명(제어실은 반응기에서 약 15m(50피트), 냉각 재킷은 반응기 아래쪽 3/4)을 참고한 '가상 재구성'이다.
// 실제 도면·치수가 아니다. 단위는 m, 반응기 중심 바닥이 원점.
// 건물·반응기·배관은 코드로 만들고, 화면·레버·상자 같은 소품은 Kenney Factory Kit(CC0) 모델을 쓴다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 고정 시드 난수(같은 장면이 매번 똑같이 나오도록)
export function rng(seed = 20071219) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 주요 위치(다른 파일에서도 씀)
export const SPOTS = {
  reactor: new THREE.Vector3(0, 0, 0),
  controlRoom: new THREE.Vector3(-15, 0, 3),     // 보고서: 제어실은 반응기에서 약 50피트(15m)
  valve: new THREE.Vector3(3.2, 0.9, 2.2),        // 냉각수 공급 밸브(가상 위치)
  gate: new THREE.Vector3(0, 0, 34),
  neighbor: new THREE.Vector3(55, 0, 60),
};

// ── 재질(공유해서 그리기 호출을 줄인다) ──────────────────────────
function makeMaterials() {
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa3ab, metalness: 0.85, roughness: 0.35 });
  return {
    steel,
    vessel: new THREE.MeshStandardMaterial({ color: 0xc9ced3, metalness: 0.9, roughness: 0.22 }),
    jacket: new THREE.MeshStandardMaterial({ color: 0x8b98a3, metalness: 0.8, roughness: 0.4 }),
    paintYellow: new THREE.MeshStandardMaterial({ color: 0xd9a21b, metalness: 0.4, roughness: 0.55 }),
    paintGray: new THREE.MeshStandardMaterial({ color: 0x5d666e, metalness: 0.5, roughness: 0.6 }),
    grating: new THREE.MeshStandardMaterial({ color: 0x6f777e, metalness: 0.7, roughness: 0.5, transparent: true, opacity: 0.92 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0x84827c, metalness: 0, roughness: 0.95 }),
    pipeBlue: new THREE.MeshStandardMaterial({ color: 0x2f6fb3, metalness: 0.6, roughness: 0.4 }),
    pipeGreen: new THREE.MeshStandardMaterial({ color: 0x3d8a5a, metalness: 0.6, roughness: 0.4 }),
    pipeSteel: new THREE.MeshStandardMaterial({ color: 0xb3bac0, metalness: 0.9, roughness: 0.3 }),
    wallWhite: new THREE.MeshStandardMaterial({ color: 0xd8d6cf, metalness: 0.1, roughness: 0.8 }),
    wallBeige: new THREE.MeshStandardMaterial({ color: 0xc2b59b, metalness: 0.15, roughness: 0.8 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x8e9499, metalness: 0.7, roughness: 0.45 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x2b3b48, metalness: 0.9, roughness: 0.08 }),
    black: new THREE.MeshStandardMaterial({ color: 0x1b1e21, metalness: 0.3, roughness: 0.6 }),
  };
}

// 아스팔트·자갈 느낌의 바닥 텍스처(캔버스로 직접 그림, 시드 고정)
function groundTexture(rand) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#55554f';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5000; i++) {
    const v = 70 + Math.floor(rand() * 45);
    g.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
    g.fillRect(rand() * 256, rand() * 256, 1 + rand() * 2, 1 + rand() * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(60, 60);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// 글자 표지판(스프라이트). 3D 장면 안 이름표.
// 화면에서 늘 같은 크기로 보인다(sizeAttenuation: false). size는 화면 높이에 대한 비율(0.04 ≈ 29px @720p).
export function makeLabel(text, { color = '#ffffff', bg = 'rgba(15,20,26,0.82)', size = 0.04 } = {}) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  const font = 'bold 44px "Malgun Gothic", "Apple SD Gothic Neo", system-ui, sans-serif';
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 40;
  c.width = w;
  c.height = 72;
  g.font = font;
  g.fillStyle = bg;
  g.beginPath();
  g.roundRect(0, 0, w, 72, 14);
  g.fill();
  g.fillStyle = color;
  g.textBaseline = 'middle';
  g.fillText(text, 20, 38);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
  sp.scale.set(size * (w / 72), size, 1);
  sp.renderOrder = 10;
  return sp;
}

// 같은 모양 여러 개 → InstancedMesh 한 번에 그리기
function instanced(geo, mat, matrices, { cast = true, receive = true } = {}) {
  const m = new THREE.InstancedMesh(geo, mat, matrices.length);
  matrices.forEach((mx, i) => m.setMatrixAt(i, mx));
  m.instanceMatrix.needsUpdate = true;
  m.castShadow = cast;
  m.receiveShadow = receive;
  m.computeBoundingSphere();
  return m;
}
const M = (x, y, z, sx = 1, sy = 1, sz = 1, ry = 0) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z),
  new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry),
  new THREE.Vector3(sx, sy, sz),
);

// 파이프(관): 점들을 잇는 꺾인 관. 모서리는 작은 반경으로 둥글게.
function pipePath(points, radius, mat, segs = 10) {
  const curve = new THREE.CurvePath();
  for (let i = 0; i < points.length - 1; i++) curve.add(new THREE.LineCurve3(points[i], points[i + 1]));
  const geos = [];
  for (const c of curve.curves) {
    const len = c.getLength();
    geos.push(new THREE.TubeGeometry(c, Math.max(1, Math.round(len)), radius, segs, false));
  }
  // 꺾이는 곳마다 구(엘보) 하나
  for (let i = 1; i < points.length - 1; i++) {
    const s = new THREE.SphereGeometry(radius * 1.15, segs, 6);
    s.translate(points[i].x, points[i].y, points[i].z);
    geos.push(s);
  }
  const mesh = new THREE.Mesh(mergeGeometries(geos.map((g) => g.toNonIndexed())), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, curve };
}

// ── 반응기 ──────────────────────────────────────────────
function buildReactor(mat) {
  const g = new THREE.Group();
  g.name = 'reactor';
  const R = 1.25; // 반지름(가정)
  const H = 3.2;  // 원통부 높이(가정)
  const base = 1.6; // 받침 위 높이
  // 몸체: 위아래가 둥근(타원 경판) 원통 — LatheGeometry로 한 번에
  const prof = [];
  const head = 0.45;
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; prof.push(new THREE.Vector2(Math.sin(a) * R, -Math.cos(a) * head)); }
  for (let i = 0; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; prof.push(new THREE.Vector2(Math.cos(a) * R, H + Math.sin(a) * head)); }
  const vesselMat = mat.vessel.clone(); // 3단계에서 온도에 따라 색을 바꿀 재질
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), vesselMat);
  body.position.y = base + head;
  body.castShadow = body.receiveShadow = true;
  g.add(body);
  // 냉각 재킷: 아래쪽 3/4을 감싼다(보고서 19쪽 설명)
  const jacketH = H * 0.75;
  const jacket = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.12, R + 0.12, jacketH, 40, 1, true), mat.jacket);
  jacket.position.y = base + head + jacketH / 2;
  jacket.castShadow = jacket.receiveShadow = true;
  g.add(jacket);
  for (const y of [0, jacketH]) { // 재킷 위아래 테두리
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R + 0.12, 0.05, 6, 40), mat.steel);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = base + head + y;
    g.add(ring);
  }
  // 다리 4개
  const legGeo = new THREE.CylinderGeometry(0.09, 0.09, base + head, 8);
  const legs = [];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2;
    legs.push(M(Math.cos(a) * (R - 0.1), (base + head) / 2, Math.sin(a) * (R - 0.1)));
  }
  g.add(instanced(legGeo, mat.paintGray, legs));
  // 교반기 모터(위)
  const topY = base + head + H + head;
  const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.7, 20), mat.paintGray);
  motor.position.y = topY + 0.45;
  motor.castShadow = true;
  g.add(motor);
  const gearbox = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.35, 0.6), mat.paintYellow);
  gearbox.position.y = topY + 0.05;
  g.add(gearbox);
  // 배출관 + 파열판(위로 뻗은 관 끝)
  const vent = pipePath([
    new THREE.Vector3(0.6, topY - 0.1, 0), new THREE.Vector3(0.6, topY + 1.2, 0),
    new THREE.Vector3(1.5, topY + 1.2, 0), new THREE.Vector3(1.5, topY + 3.2, 0),
  ], 0.06, mat.pipeSteel, 8).mesh;
  g.add(vent);
  const disk = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.12, 16), mat.paintYellow);
  disk.position.set(1.5, topY + 3.25, 0);
  disk.name = 'ruptureDisk';
  g.add(disk);
  // 압력계(앞쪽): 원판 + 바늘
  const gauge = new THREE.Group();
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.22, 24), new THREE.MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.6 }));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 6, 24), mat.steel);
  const needle = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.17, 0.01), new THREE.MeshBasicMaterial({ color: 0xc0392b }));
  needle.geometry.translate(0, 0.07, 0.01);
  gauge.add(face, rim, needle);
  gauge.position.set(0, base + head + H + 0.1, R + 0.35);
  g.add(gauge);
  const gaugeStem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.35, 6), mat.steel);
  gaugeStem.rotation.x = Math.PI / 2;
  gaugeStem.position.set(0, base + head + H + 0.1, R + 0.17);
  g.add(gaugeStem);

  return {
    group: g, vesselMat, needle, disk,
    top: topY, jacketBottom: base + head, jacketTop: base + head + jacketH, radius: R,
  };
}

// ── 철골 구조(3층, 계단, 바닥 그레이팅) ─────────────────────────
function buildStructure(mat) {
  const g = new THREE.Group();
  const W = 9; const D = 9; const levels = [0, 4.2, 8.4]; const top = 11.5;
  const col = new THREE.BoxGeometry(0.3, top, 0.3);
  const cols = [];
  for (const x of [-W / 2, 0, W / 2]) for (const z of [-D / 2, D / 2]) cols.push(M(x, top / 2, z));
  for (const z of [0]) for (const x of [-W / 2, W / 2]) cols.push(M(x, top / 2, z));
  g.add(instanced(col, mat.paintYellow, cols));
  // 보(가로대)
  const beamX = new THREE.BoxGeometry(W, 0.28, 0.22);
  const beamZ = new THREE.BoxGeometry(0.22, 0.28, D);
  const bx = []; const bz = [];
  for (const y of [...levels.slice(1), top]) {
    for (const z of [-D / 2, 0, D / 2]) bx.push(M(0, y, z));
    for (const x of [-W / 2, 0, W / 2]) bz.push(M(x, y, 0));
  }
  g.add(instanced(beamX, mat.paintYellow, bx));
  g.add(instanced(beamZ, mat.paintYellow, bz));
  // 대각 브레이스(뒤쪽 면)
  const br = new THREE.BoxGeometry(0.12, Math.hypot(W / 2, 4.2), 0.12);
  const braces = [];
  for (const [x0, y0] of [[-W / 4, 2.1], [W / 4, 6.3]]) {
    const m = new THREE.Matrix4().makeRotationZ(Math.atan2(W / 2, 4.2) * (x0 < 0 ? 1 : -1));
    m.setPosition(x0, y0, -D / 2);
    braces.push(m);
  }
  g.add(instanced(br, mat.paintYellow, braces));
  // 2·3층 바닥(그레이팅) — 반응기가 지나가는 구멍은 바닥을 4조각으로 나눠 비운다
  const hole = 1.6;
  const plateGeo = new THREE.BoxGeometry(1, 0.06, 1);
  const plates = [];
  for (const y of levels.slice(1)) {
    const side = (W / 2 - hole);
    plates.push(M(-(hole + side / 2), y + 0.17, 0, side, 1, D));
    plates.push(M(hole + side / 2, y + 0.17, 0, side, 1, D));
    plates.push(M(0, y + 0.17, -(hole + (D / 2 - hole) / 2), hole * 2, 1, D / 2 - hole));
    plates.push(M(0, y + 0.17, hole + (D / 2 - hole) / 2, hole * 2, 1, D / 2 - hole));
  }
  g.add(instanced(plateGeo, mat.grating, plates, { cast: true }));
  // 난간
  const railGeo = new THREE.BoxGeometry(1, 0.05, 0.05);
  const postGeo = new THREE.BoxGeometry(0.05, 1.05, 0.05);
  const rails = []; const posts = [];
  for (const y of levels.slice(1)) {
    for (const h of [0.55, 1.1]) {
      rails.push(M(0, y + h, D / 2, W, 1, 1));
      rails.push(M(0, y + h, -D / 2, W, 1, 1));
      rails.push(M(W / 2, y + h, 0, D, 1, 1, Math.PI / 2));
    }
    for (let i = 0; i <= 9; i++) {
      posts.push(M(-W / 2 + i, y + 0.6, D / 2));
      posts.push(M(-W / 2 + i, y + 0.6, -D / 2));
      posts.push(M(W / 2, y + 0.6, -D / 2 + i));
    }
  }
  g.add(instanced(railGeo, mat.paintYellow, rails, { cast: false }));
  g.add(instanced(postGeo, mat.paintYellow, posts, { cast: false }));
  // 계단(왼쪽 바깥) — 디딤판 InstancedMesh
  const stepGeo = new THREE.BoxGeometry(1.1, 0.06, 0.32);
  const steps = [];
  const n = 15;
  for (let i = 0; i < n; i++) steps.push(M(-W / 2 - 0.8, 0.28 * (i + 1), D / 2 - 0.6 - i * 0.28 * 1.0));
  g.add(instanced(stepGeo, mat.grating, steps));
  const stringer = new THREE.BoxGeometry(0.08, 0.25, Math.hypot(4.2, n * 0.28));
  const sm = [];
  for (const dx of [-0.55, 0.55]) {
    const m = new THREE.Matrix4().makeRotationX(Math.atan2(4.2, n * 0.28));
    m.setPosition(-W / 2 - 0.8 + dx, 2.1, D / 2 - 0.6 - (n * 0.28) / 2 + 0.14);
    sm.push(m);
  }
  g.add(instanced(stringer, mat.paintYellow, sm));
  // 콘크리트 기초 패드
  const pad = new THREE.Mesh(new THREE.BoxGeometry(W + 3, 0.2, D + 2), mat.concrete);
  pad.position.y = 0.1 - 0.1;
  pad.receiveShadow = true;
  g.add(pad);
  return { group: g, levels, width: W, depth: D, top };
}

// ── 냉각수 계통: 공급관(파랑)·배수관(초록), 밸브, 흐름 화살표 ──────────
function buildCooling(mat, reactor) {
  const g = new THREE.Group();
  const R = reactor.radius + 0.12;
  const yIn = reactor.jacketBottom + 0.2;
  const yOut = reactor.jacketTop - 0.2;
  const supplyPts = [
    new THREE.Vector3(14, 0.9, 6), new THREE.Vector3(6, 0.9, 6), new THREE.Vector3(6, 0.9, 2.2),
    new THREE.Vector3(SPOTS.valve.x, 0.9, 2.2), new THREE.Vector3(1.9, 0.9, 2.2),
    new THREE.Vector3(1.9, yIn, 2.2), new THREE.Vector3(R * 0.72, yIn, R * 0.72),
  ];
  const drainPts = [
    new THREE.Vector3(-R * 0.72, yOut, R * 0.72), new THREE.Vector3(-2.2, yOut, 2.2),
    new THREE.Vector3(-2.2, 0.6, 2.2), new THREE.Vector3(-2.2, 0.6, 7), new THREE.Vector3(-9, 0.6, 7),
  ];
  const supply = pipePath(supplyPts, 0.09, mat.pipeBlue);
  const drain = pipePath(drainPts, 0.09, mat.pipeGreen);
  g.add(supply.mesh, drain.mesh);
  // 밸브 몸통 + 핸들(밸브 위치는 가상)
  const valve = new THREE.Group();
  const vb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), mat.paintGray);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.45, 8), mat.steel);
  stem.position.y = 0.25;
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.03, 6, 18), new THREE.MeshStandardMaterial({ color: 0xb02a2a, metalness: 0.4, roughness: 0.5 }));
  wheel.rotation.x = Math.PI / 2;
  wheel.position.y = 0.48;
  valve.add(vb, stem, wheel);
  valve.position.copy(SPOTS.valve);
  g.add(valve);
  // 강조 링: "이상이 생길 수 있는 지점"
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.55, 0.045, 8, 40),
    new THREE.MeshBasicMaterial({ color: 0xffb020, transparent: true, opacity: 0.9, depthTest: false }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.copy(SPOTS.valve).add(new THREE.Vector3(0, 0.05, 0));
  ring.renderOrder = 9;
  g.add(ring);
  const ringLabel = makeLabel('⚠ 냉각수 밸브·배관', { color: '#ffcf66' });
  ringLabel.position.copy(SPOTS.valve).add(new THREE.Vector3(0, 1.35, 0));
  g.add(ringLabel);
  // 흐름 화살표(InstancedMesh, 관을 따라 움직임)
  const arrowGeo = new THREE.ConeGeometry(0.11, 0.3, 10);
  arrowGeo.rotateX(Math.PI / 2); // +Z 방향을 가리키게
  const mkFlow = (curve, color, count) => {
    const im = new THREE.InstancedMesh(arrowGeo, new THREE.MeshBasicMaterial({ color }), count);
    im.frustumCulled = false;
    return { im, curve, count, len: curve.getLength() };
  };
  const flows = [mkFlow(supply.curve, 0x4fb3ff, 34), mkFlow(drain.curve, 0x6fe39a, 26)];
  flows.forEach((f) => g.add(f.im));
  const tmp = new THREE.Object3D();
  let phase = 0;
  let flow = 1; // 0~1 (1 = 정상 유량)
  function update(dt) {
    phase += dt * 1.2 * flow;
    for (const f of flows) {
      for (let i = 0; i < f.count; i++) {
        const u = ((i / f.count) + (phase * 1.0) / f.len) % 1;
        const p = f.curve.getPointAt(u);
        const t = f.curve.getTangentAt(u);
        tmp.position.copy(p);
        tmp.lookAt(p.clone().add(t));
        const s = flow > 0.02 ? 1 : 0.0001;
        tmp.scale.set(s, s, s);
        tmp.updateMatrix();
        f.im.setMatrixAt(i, tmp.matrix);
      }
      f.im.instanceMatrix.needsUpdate = true;
    }
    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 260);
    ring.material.opacity = ring.visible ? 0.45 + 0.5 * pulse : 0;
    ring.scale.setScalar(1 + 0.12 * pulse);
  }
  return {
    group: g, valve, wheel, ring, ringLabel, update,
    setFlow(v) { flow = Math.max(0, Math.min(1, v)); },
    setHighlight(on) { ring.visible = on; ringLabel.visible = on; },
  };
}

// ── 제어실(반응기에서 약 15m) ─────────────────────────────────
function buildControlRoom(mat) {
  const g = new THREE.Group();
  const W = 6; const D = 4.5; const H = 3.2;
  const p = SPOTS.controlRoom;
  g.position.copy(p);
  // 벽: 반응기 쪽(+x) 벽에 큰 창. 내부가 보이도록 지붕은 따로.
  const wall = (w, h, x, y, z, ry = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.2), mat.wallWhite);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  };
  wall(W, H, 0, H / 2, -D / 2);             // 뒤
  wall(W, H, 0, H / 2, D / 2);              // 앞
  wall(D, H, -W / 2, H / 2, 0, Math.PI / 2); // 왼쪽
  // 오른쪽(반응기 쪽) 벽: 창 아래·위 + 창틀
  wall(D, 1.0, W / 2, 0.5, 0, Math.PI / 2);
  wall(D, 0.7, W / 2, H - 0.35, 0, Math.PI / 2);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(D - 0.4, H - 1.7), mat.glass.clone());
  glass.material.transparent = true;
  glass.material.opacity = 0.35;
  glass.position.set(W / 2 + 0.01, 1.0 + (H - 1.7) / 2, 0);
  glass.rotation.y = Math.PI / 2;
  g.add(glass);
  g.userData.glass = glass;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(W + 0.4, 0.18, D + 0.4), mat.roof);
  roof.position.y = H + 0.09;
  roof.castShadow = true;
  roof.name = 'controlRoof';
  g.add(roof);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(W, 0.1, D), mat.concrete);
  floor.position.y = 0.05;
  floor.receiveShadow = true;
  g.add(floor);
  // 책상(계기판이 놓일 곳)
  const desk = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.8, 3.2), mat.paintGray);
  desk.position.set(W / 2 - 1.0, 0.4, 0);
  desk.castShadow = desk.receiveShadow = true;
  g.add(desk);
  // 실시간 그래프용 모니터 화면(캔버스 텍스처) — 3단계에서 그래프를 그린다
  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = 512;
  screenCanvas.height = 288;
  const sg = screenCanvas.getContext('2d');
  sg.fillStyle = '#0b1a14';
  sg.fillRect(0, 0, 512, 288);
  sg.fillStyle = '#5dff9a';
  sg.font = 'bold 34px "Malgun Gothic", system-ui, sans-serif';
  sg.fillText('반응기 온도·압력', 24, 56);
  sg.font = '26px "Malgun Gothic", system-ui, sans-serif';
  sg.fillText('정상 운전 중', 24, 110);
  const screenTex = new THREE.CanvasTexture(screenCanvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  // 화면은 방 안쪽(운전원 쪽, -x)을 본다. 창 아래에 두어 창밖 반응기가 같이 보이게.
  const monitor = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.68), new THREE.MeshBasicMaterial({ map: screenTex }));
  monitor.position.set(W / 2 - 1.36, 1.22, 0);
  monitor.rotation.y = -Math.PI / 2;
  g.add(monitor);
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.76, 1.28), mat.black);
  bezel.position.set(W / 2 - 1.31, 1.22, 0);
  g.add(bezel);
  // 경보등(지붕 위, 회전 경광등)
  const beaconMat = new THREE.MeshStandardMaterial({ color: 0x5a1a10, emissive: 0x000000, roughness: 0.3 });
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.32, 16), beaconMat);
  beacon.position.set(1.5, H + 0.35, 0);
  g.add(beacon);
  const beaconLight = new THREE.PointLight(0xff3a1a, 0, 18, 2);
  beaconLight.position.set(1.5, H + 0.6, 0);
  g.add(beaconLight);
  const label = makeLabel('제어실');
  label.position.set(0, H + 1.1, 0);
  g.add(label);
  return { group: g, screenCanvas, screenTex, beaconMat, beaconLight, width: W, height: H, roof, glass };
}

// ── 이웃 사업장(공장 밖) ───────────────────────────────────────
function buildNeighbors(mat, rand) {
  const g = new THREE.Group();
  const specs = [
    { x: 55, z: 60, w: 30, d: 18, h: 8, m: mat.wallBeige, name: '이웃 사업장 A' },
    { x: -48, z: 70, w: 26, d: 16, h: 7, m: mat.wallWhite, name: '이웃 사업장 B' },
    { x: 85, z: -30, w: 22, d: 28, h: 9, m: mat.wallWhite, name: '이웃 사업장 C' },
    { x: -70, z: -45, w: 24, d: 20, h: 6, m: mat.wallBeige, name: '이웃 사업장 D' },
  ];
  const winGeo = new THREE.PlaneGeometry(1.6, 1.1);
  const wins = [];
  for (const s of specs) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.h, s.d), s.m);
    b.position.set(s.x, s.h / 2, s.z);
    b.castShadow = b.receiveShadow = true;
    g.add(b);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(s.w + 0.6, 0.4, s.d + 0.6), mat.roof);
    roof.position.set(s.x, s.h + 0.2, s.z);
    g.add(roof);
    // 공장 쪽을 바라보는 면에 창문 줄
    const toPlant = new THREE.Vector3(-s.x, 0, -s.z).normalize();
    const faceZ = Math.abs(toPlant.z) > Math.abs(toPlant.x);
    const n = Math.floor((faceZ ? s.w : s.d) / 3.2);
    for (let i = 0; i < n; i++) {
      for (const y of [2, s.h - 2.2]) {
        if (y < 1.5 || rand() < 0.1) continue;
        const off = -((n - 1) * 3.2) / 2 + i * 3.2;
        const mx = new THREE.Matrix4();
        if (faceZ) {
          const z = s.z + Math.sign(toPlant.z) * (s.d / 2 + 0.02);
          mx.makeRotationY(toPlant.z > 0 ? 0 : Math.PI).setPosition(s.x + off, y, z);
        } else {
          const x = s.x + Math.sign(toPlant.x) * (s.w / 2 + 0.02);
          mx.makeRotationY(toPlant.x > 0 ? Math.PI / 2 : -Math.PI / 2).setPosition(x, y, s.z + off);
        }
        wins.push(mx);
      }
    }
    const lb = makeLabel(s.name, { size: 0.034 });
    lb.position.set(s.x, s.h + 2.2, s.z);
    g.add(lb);
  }
  g.add(instanced(winGeo, mat.glass, wins, { cast: false }));
  return { group: g, specs };
}

// ── 부지 경계 울타리 ─────────────────────────────────────────
function buildFence(mat) {
  const half = 34; // 가상 부지(실제 부지 크기가 아님)
  const postGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6);
  const posts = [];
  const rails = [];
  for (let i = -half; i <= half; i += 3) {
    for (const [x, z] of [[i, -half], [i, half], [-half, i], [half, i]]) {
      if (z === half && Math.abs(x) < 4) continue; // 정문
      posts.push(M(x, 1.1, z));
    }
  }
  const railGeo = new THREE.BoxGeometry(1, 0.05, 0.05);
  for (const y of [0.4, 2.1]) {
    rails.push(M(0, y, -half, half * 2, 1, 1));
    rails.push(M(-half, y, 0, half * 2, 1, 1, Math.PI / 2));
    rails.push(M(half, y, 0, half * 2, 1, 1, Math.PI / 2));
    rails.push(M(-(half + 4) / 2, y, half, half - 4, 1, 1));
    rails.push(M((half + 4) / 2, y, half, half - 4, 1, 1));
  }
  const g = new THREE.Group();
  g.add(instanced(postGeo, mat.steel, posts, { cast: false }));
  g.add(instanced(railGeo, mat.steel, rails, { cast: false }));
  // 철망 느낌: 반투명 면
  const meshMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.6, roughness: 0.5, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false });
  const plane = new THREE.PlaneGeometry(1, 1.7);
  const panels = [];
  panels.push(M(0, 1.25, -half, half * 2, 1, 1));
  panels.push(M(-half, 1.25, 0, half * 2, 1, 1, Math.PI / 2));
  panels.push(M(half, 1.25, 0, half * 2, 1, 1, Math.PI / 2));
  panels.push(M(-(half + 4) / 2, 1.25, half, half - 4, 1, 1));
  panels.push(M((half + 4) / 2, 1.25, half, half - 4, 1, 1));
  g.add(instanced(plane, meshMat, panels, { cast: false, receive: false }));
  g.userData.decor = true;
  return { group: g, half };
}

// ── 보조 건물·탱크(분위기) ────────────────────────────────────
function buildYard(mat) {
  const g = new THREE.Group();
  // 창고 건물(원료 보관, 가상)
  const shed = new THREE.Mesh(new THREE.BoxGeometry(12, 6, 8), mat.wallBeige);
  shed.position.set(-18, 3, -16);
  shed.castShadow = shed.receiveShadow = true;
  const shedRoof = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.3, 8.6), mat.roof);
  shedRoof.position.set(-18, 6.15, -16);
  g.add(shed, shedRoof);
  // 저장 탱크 2기(가상)
  const tankGeo = new THREE.CylinderGeometry(1.6, 1.6, 5, 28);
  g.add(instanced(tankGeo, mat.vessel, [M(16, 2.5, -14), M(20, 2.5, -14)]));
  const tankLabel = makeLabel('저장 탱크(가상)', { size: 0.034 });
  tankLabel.position.set(18, 6.2, -14);
  g.add(tankLabel);
  // 배관 랙(반응기 → 탱크 쪽, 높이 4.5m)
  const rackCol = new THREE.BoxGeometry(0.25, 4.6, 0.25);
  const cols = [];
  for (let x = 6.5; x <= 15; x += 4.2) for (const z of [-5.5, -3.5]) cols.push(M(x, 2.3, z));
  g.add(instanced(rackCol, mat.paintYellow, cols));
  const rackBeam = new THREE.BoxGeometry(0.2, 0.2, 2.3);
  const beams = [];
  for (let x = 6.5; x <= 15; x += 4.2) beams.push(M(x, 4.5, -4.5));
  g.add(instanced(rackBeam, mat.paintYellow, beams));
  for (const [z, m] of [[-5.0, mat.pipeSteel], [-4.5, mat.pipeGreen], [-4.0, mat.pipeSteel]]) {
    const p = pipePath([new THREE.Vector3(4.5, 4.7, z), new THREE.Vector3(16, 4.7, z), new THREE.Vector3(16 + (z + 4.5) * 4, 4.7, -11)], 0.1, m).mesh;
    g.add(p);
  }
  return { group: g };
}

// ── Kenney 소품 배치 ─────────────────────────────────────────
const KENNEY = 'vendor/models/kenney-factory/';
async function placeKenney(scene, controlRoom) {
  const loader = new GLTFLoader();
  const load = (name) => new Promise((res) => loader.load(`${KENNEY}${name}.glb`, (gl) => res(gl.scene), undefined, () => res(null)));
  const names = ['screen-panel-wide', 'screen-small', 'lever-double', 'lever-single', 'box-large', 'box-small', 'warning-traffic', 'machine'];
  const loaded = Object.fromEntries(await Promise.all(names.map(async (n) => [n, await load(n)])));
  const put = (name, pos, rotY = 0, scale = 1, parent = scene) => {
    const src = loaded[name];
    if (!src) return null;
    const o = src.clone();
    o.position.copy(pos);
    o.rotation.y = rotY;
    o.scale.setScalar(scale);
    o.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });
    parent.add(o);
    return o;
  };
  const cr = controlRoom.group;
  const W = controlRoom.width;
  // 제어실 책상 위 계기판·레버
  put('screen-panel-wide', new THREE.Vector3(W / 2 - 1.1, 0.8, -1.1), -Math.PI / 2, 0.55, cr);
  put('screen-small', new THREE.Vector3(W / 2 - 1.1, 0.8, 1.1), -Math.PI / 2, 0.55, cr);
  put('lever-double', new THREE.Vector3(W / 2 - 0.8, 0.8, 0.6), -Math.PI / 2, 0.35, cr);
  put('lever-single', new THREE.Vector3(W / 2 - 0.8, 0.8, -0.6), -Math.PI / 2, 0.35, cr);
  // 마당: 상자·경고 표지·기계(분위기)
  const r = rng(7);
  for (let i = 0; i < 8; i++) put(i % 2 ? 'box-small' : 'box-large', new THREE.Vector3(-14 + r() * 6, 0, -9 + r() * 4), r() * Math.PI, 0.9);
  put('warning-traffic', new THREE.Vector3(3.5, 0, 6.2), 0, 1.2);
  put('warning-traffic', new THREE.Vector3(-3.5, 0, 6.2), 0, 1.2);
  put('machine', new THREE.Vector3(8, 0, 4), -Math.PI / 2, 1.6);
  return loaded;
}

// ── 전체 조립 ────────────────────────────────────────────────
export async function buildPlant(scene) {
  const rand = rng();
  const mat = makeMaterials();
  // 바닥
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400),
    new THREE.MeshStandardMaterial({ map: groundTexture(rand), roughness: 0.95, metalness: 0 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  // 부지 안 콘크리트 바닥
  const yard = new THREE.Mesh(new THREE.PlaneGeometry(68, 68), mat.concrete);
  yard.rotation.x = -Math.PI / 2;
  yard.position.y = 0.01;
  yard.receiveShadow = true;
  scene.add(yard);

  const reactor = buildReactor(mat);
  const structure = buildStructure(mat);
  const cooling = buildCooling(mat, reactor);
  const controlRoom = buildControlRoom(mat);
  const neighbors = buildNeighbors(mat, rand);
  const fence = buildFence(mat);
  const yardStuff = buildYard(mat);
  scene.add(reactor.group, structure.group, cooling.group, controlRoom.group, neighbors.group, fence.group, yardStuff.group);

  const reactorLabel = makeLabel('배치 반응기');
  reactorLabel.position.set(0, reactor.top + 4.2, 0);
  scene.add(reactorLabel);
  const siteLabel = makeLabel('T2 Laboratories 부지(가상 재구성)', { size: 0.034 });
  siteLabel.position.set(0, 3.2, 35);
  scene.add(siteLabel);

  await placeKenney(scene, controlRoom);


  let alarm = false;
  const coolColor = new THREE.Color(0xc9ced3);
  const hotColor = new THREE.Color(0xff7a3a);
  const hotGlow = new THREE.Color(0x7a1800);
  const glassColor = mat.glass.color.clone();
  let wreck = null;
  // 잔해: 부러진 기둥, 쓰러진 보, 그을린 바닥(사람은 없다)
  function buildWreck() {
    const g = new THREE.Group();
    const r = rng(1219);
    const stub = new THREE.BoxGeometry(0.3, 1, 0.3);
    const stubs = [];
    for (const x of [-4.5, 0, 4.5]) for (const z of [-4.5, 0, 4.5]) {
      if (x === 0 && z === 0) continue;
      const hgt = 0.4 + r() * 2.6;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, hgt / 2, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.5, 0, (r() - 0.5) * 0.5)), new THREE.Vector3(1, hgt, 1));
      stubs.push(m);
    }
    g.add(instanced(stub, mat.paintYellow, stubs));
    const beam = new THREE.BoxGeometry(1, 0.25, 0.22);
    const beams = [];
    for (let i = 0; i < 18; i++) {
      const a = r() * Math.PI * 2;
      const d = 3 + r() * 14;
      beams.push(new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * d, 0.15 + r() * 0.3, Math.sin(a) * d),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 0.4, r() * Math.PI, r() * 0.4)), new THREE.Vector3(2 + r() * 5, 1, 1)));
    }
    g.add(instanced(beam, mat.paintYellow, beams));
    const scorch = new THREE.Mesh(new THREE.CircleGeometry(16, 40),
      new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.75, depthWrite: false }));
    scorch.rotation.x = -Math.PI / 2;
    scorch.position.y = 0.03;
    g.add(scorch);
    return g;
  }
  return {
    reactor, structure, cooling, controlRoom, neighbors, fence, materials: mat,
    decor: [fence.group, yardStuff.group],
    setAlarm(on) { alarm = on; },
    // 온도(K)에 따라 반응기 색: 175°C 이하 금속색 → 220°C 쪽으로 갈수록 주황·붉은 빛(보여주기용)
    setHeat(T) {
      const f = Math.max(0, Math.min(1, (T - 448.15) / 45));
      reactor.vesselMat.color.copy(coolColor).lerp(hotColor, f);
      reactor.vesselMat.emissive.copy(hotGlow).multiplyScalar(f * f);
    },
    // 폭발 뒤: 반응기·철골·근처 배관을 숨기고 잔해를 보인다. 제어실 지붕·창, 이웃 창문도 깨진 모습.
    destroy() {
      if (!wreck) { wreck = buildWreck(); scene.add(wreck); }
      wreck.visible = true;
      for (const o of [reactor.group, structure.group, cooling.group, reactorLabel, controlRoom.roof, controlRoom.glass]) o.visible = false;
      mat.glass.color.setHex(0x0c0c0c);
      mat.glass.roughness = 0.9;
      alarm = false;
    },
    restore() {
      if (wreck) wreck.visible = false;
      for (const o of [reactor.group, structure.group, cooling.group, reactorLabel, controlRoom.roof, controlRoom.glass]) o.visible = true;
      mat.glass.color.copy(glassColor);
      mat.glass.roughness = 0.08;
    },
    setPressureNeedle(frac) { reactor.needle.rotation.z = (0.75 - 1.5 * Math.max(0, Math.min(1, frac))) * Math.PI; },
    update(dt, t) {
      cooling.update(dt);
      const on = alarm && Math.sin(t * 9) > 0;
      controlRoom.beaconMat.emissive.setHex(on ? 0xff2a10 : 0x000000);
      controlRoom.beaconLight.intensity = on ? 30 : 0;
    },
  };
}
