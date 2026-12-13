// explosion.js — 폭발 연출: 섬광 → 불덩이 → 충격파 → 연기 기둥 → 구조물 파편
// 사람은 그리지 않는다(작업자는 이미 대피한 상태로 연출). 무작위 값은 고정 시드.
// 입자 수는 화질 단계(perf.js)에 따라 줄인다: 폭발 장면에서도 50fps를 지키기 위해.
import * as THREE from 'three';
import { rng } from './plant.js';

// 화질 단계별 입자 수. 무거운 건 입자 수보다 '화면을 덮는 넓이'(겹쳐 그리기)라서
// 연기 입자의 화면 크기도 함께 제한한다(3단계 측정: 연기가 커질수록 fps가 떨어졌음).
export const COUNTS = [
  { fire: 360, smoke: 140, debris: 90 },
  { fire: 300, smoke: 115, debris: 80 },
  { fire: 220, smoke: 90, debris: 60 },
  { fire: 140, smoke: 60, debris: 40 },
];

// 점 입자용 셰이더: 점마다 크기·투명도·색이 다르다
function particleMaterial(additive) {
  return new THREE.ShaderMaterial({
    uniforms: { scale: { value: 600 }, maxPx: { value: additive ? 480 : 360 } },
    vertexShader: `
      attribute float size; attribute float alpha; attribute vec3 tint;
      varying float vAlpha; varying vec3 vTint;
      uniform float scale; uniform float maxPx;
      void main() {
        vAlpha = alpha; vTint = tint;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = min(maxPx, size * scale / max(1.0, -mv.z));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying float vAlpha; varying vec3 vTint;
      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float d = length(p) * 2.0;
        if (d > 1.0) discard;
        float soft = pow(1.0 - d, ${additive ? '1.6' : '0.9'});
        gl_FragColor = vec4(vTint, vAlpha * soft);
      }`,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

class ParticleSet {
  constructor(n, additive) {
    this.n = n;
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3);
    this.size = new Float32Array(n);
    this.alpha = new Float32Array(n);
    this.tint = new Float32Array(n * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    geo.setAttribute('tint', new THREE.BufferAttribute(this.tint, 3));
    this.points = new THREE.Points(geo, particleMaterial(additive));
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 5;
    this.vel = new Float32Array(n * 3);
    this.age = new Float32Array(n);
    this.life = new Float32Array(n);
    this.delay = new Float32Array(n);
    this.base = new Float32Array(n);
  }

  flush() {
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = true;
    a.size.needsUpdate = true;
    a.alpha.needsUpdate = true;
    a.tint.needsUpdate = true;
  }
}

export function createExplosion(scene, origin = new THREE.Vector3(0, 4, 0)) {
  const root = new THREE.Group();
  root.visible = false;
  scene.add(root);
  let counts = COUNTS[0];
  let fire = null;
  let smoke = null;
  let debris = null;
  let debrisVel = [];
  let debrisSpin = [];
  const tmp = new THREE.Object3D();

  // 섬광 조명: 처음부터 장면에 넣어 둔다(밝기 0). 폭발 때 조명 수가 바뀌면 모든 재질 셰이더를
  // 다시 컴파일해서 4초 넘게 멈췄기 때문(3단계 측정).
  const flash = new THREE.PointLight(0xffd29a, 0, 400, 1.6);
  flash.position.copy(origin).add(new THREE.Vector3(0, 4, 0));
  scene.add(flash);
  // 충격파: 공기 중 구형 막 + 땅 위 먼지 고리
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 16),
    new THREE.MeshBasicMaterial({ color: 0xfff0d0, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
  );
  shell.position.copy(origin);
  root.add(shell);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.85, 1, 64),
    new THREE.MeshBasicMaterial({ color: 0xc8b9a0, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(origin.x, 0.3, origin.z);
  root.add(ring);

  let t = -1; // 폭발 뒤 경과(초), -1 = 아직
  const fireColor = (u, out, i) => {
    // 흰노랑 → 주황 → 검붉은색
    const c = u < 0.2 ? [1, 0.95, 0.75] : u < 0.55 ? [1, 0.55, 0.15] : [0.45, 0.12, 0.05];
    out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2];
  };

  function build(level) {
    counts = COUNTS[Math.max(0, Math.min(COUNTS.length - 1, level))];
    for (const o of [fire?.points, smoke?.points, debris]) if (o) { root.remove(o); o.geometry?.dispose(); }
    const r = rng(19);
    fire = new ParticleSet(counts.fire, true);
    for (let i = 0; i < fire.n; i++) {
      const dir = new THREE.Vector3(r() * 2 - 1, r() * 1.3 - 0.15, r() * 2 - 1).normalize();
      const sp = 8 + r() * 22;
      fire.vel.set([dir.x * sp, dir.y * sp + 6, dir.z * sp], i * 3);
      fire.life[i] = 1.4 + r() * 2.4;
      fire.delay[i] = r() * 0.25;
      fire.base[i] = 4 + r() * 6;
    }
    smoke = new ParticleSet(counts.smoke, false);
    for (let i = 0; i < smoke.n; i++) {
      const a = r() * Math.PI * 2;
      const sp = 0.5 + r() * 2.5;
      smoke.vel.set([Math.cos(a) * sp, 5 + r() * 7, Math.sin(a) * sp], i * 3);
      smoke.life[i] = 14 + r() * 14;
      smoke.delay[i] = 0.3 + (i / smoke.n) * 22; // 22초 동안 계속 피어오름
      smoke.base[i] = 7 + r() * 6;
    }
    // 파편: 철골 조각(노랑)·회색 조각
    const geo = new THREE.BoxGeometry(0.5, 0.18, 1.4);
    debris = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xb9861a, metalness: 0.6, roughness: 0.5 }), counts.debris);
    debris.frustumCulled = false;
    debris.castShadow = false;
    debrisVel = [];
    debrisSpin = [];
    for (let i = 0; i < counts.debris; i++) {
      const a = r() * Math.PI * 2;
      const up = 8 + r() * 26;
      const out = 10 + r() * 32;
      debrisVel.push(new THREE.Vector3(Math.cos(a) * out, up, Math.sin(a) * out));
      debrisSpin.push(new THREE.Vector3(r() * 8, r() * 8, r() * 8));
      if (i % 3 === 0) debris.setColorAt(i, new THREE.Color(0x7d858c));
    }
    if (debris.instanceColor) debris.instanceColor.needsUpdate = true;
    root.add(fire.points, smoke.points, debris);
  }

  function reset(level = 0) {
    build(level);
    t = -1;
    root.visible = false;
    flash.intensity = 0;
    shell.material.opacity = 0;
    ring.material.opacity = 0;
    for (let i = 0; i < counts.debris; i++) {
      tmp.position.copy(origin);
      tmp.rotation.set(0, 0, 0);
      tmp.scale.setScalar(0.0001);
      tmp.updateMatrix();
      debris.setMatrixAt(i, tmp.matrix);
    }
    debris.instanceMatrix.needsUpdate = true;
  }
  reset(0);

  // 파편 위치 기록(땅에 떨어지면 멈춤)
  let dPos = [];
  let dRot = [];

  return {
    // 로딩 때 한 번: 폭발용 재질을 미리 컴파일해 둔다(폭발 순간 멈춤 방지)
    prewarm(renderer, camera) {
      root.visible = true;
      renderer.compile(scene, camera);
      root.visible = false;
    },
    get active() { return t >= 0; },
    get time() { return t; },
    reset,
    trigger(level = 0) {
      reset(level);
      t = 0;
      root.visible = true;
      dPos = debrisVel.map(() => origin.clone().add(new THREE.Vector3(0, 2, 0)));
      dRot = debrisVel.map(() => new THREE.Euler());
    },
    // 매 프레임: dt = 실제 경과 초(시뮬레이션 배속과 무관)
    update(dt, camera) {
      if (t < 0) return;
      t += dt;
      fire.points.material.uniforms.scale.value = smoke.points.material.uniforms.scale.value = (window.innerHeight / 2) / Math.tan((camera.fov * Math.PI) / 360);
      // 섬광
      flash.intensity = t < 0.08 ? 6e4 * (t / 0.08) : 6e4 * Math.exp(-(t - 0.08) * 5);
      // 충격파
      const st = Math.min(1, t / 0.9);
      shell.scale.setScalar(2 + st * 110);
      shell.material.opacity = t < 0.9 ? 0.35 * (1 - st) : 0;
      const rt = Math.min(1, t / 2.2);
      ring.scale.setScalar(3 + rt * 150);
      ring.material.opacity = t < 2.2 ? 0.55 * (1 - rt) : 0;
      // 불덩이
      for (let i = 0; i < fire.n; i++) {
        const age = t - fire.delay[i];
        const u = age / fire.life[i];
        if (age < 0 || u >= 1) { fire.alpha[i] = 0; continue; }
        const drag = Math.exp(-age * 1.6);
        const k = (1 - drag) / 1.6;
        fire.pos[i * 3] = origin.x + fire.vel[i * 3] * k;
        fire.pos[i * 3 + 1] = Math.max(0.5, origin.y + fire.vel[i * 3 + 1] * k + age * age * 1.2);
        fire.pos[i * 3 + 2] = origin.z + fire.vel[i * 3 + 2] * k;
        fire.size[i] = fire.base[i] * (1 + u * 2.2);
        fire.alpha[i] = (u < 0.1 ? u / 0.1 : 1 - (u - 0.1) / 0.9) * 0.85;
        fireColor(u, fire.tint, i);
      }
      fire.flush();
      // 연기 기둥(오래 남음)
      for (let i = 0; i < smoke.n; i++) {
        const age = t - smoke.delay[i];
        const u = age / smoke.life[i];
        if (age < 0 || u >= 1) { smoke.alpha[i] = 0; continue; }
        smoke.pos[i * 3] = origin.x + smoke.vel[i * 3] * age + age * 0.6; // 바람에 조금 밀림(가상)
        smoke.pos[i * 3 + 1] = origin.y + 2 + smoke.vel[i * 3 + 1] * age * (1 - u * 0.45);
        smoke.pos[i * 3 + 2] = origin.z + smoke.vel[i * 3 + 2] * age;
        smoke.size[i] = smoke.base[i] * (1 + u * 2.6);
        smoke.alpha[i] = (u < 0.08 ? u / 0.08 : 1 - u) * 0.62;
        const g = 0.12 + u * 0.35;
        smoke.tint[i * 3] = g; smoke.tint[i * 3 + 1] = g * 0.97; smoke.tint[i * 3 + 2] = g * 0.94;
      }
      smoke.flush();
      // 파편
      for (let i = 0; i < counts.debris; i++) {
        const p = dPos[i];
        const v = debrisVel[i];
        if (p.y > 0.12) {
          v.y -= 9.8 * dt;
          p.addScaledVector(v, dt);
          dRot[i].x += debrisSpin[i].x * dt;
          dRot[i].y += debrisSpin[i].y * dt;
          dRot[i].z += debrisSpin[i].z * dt;
          if (p.y < 0.12) p.y = 0.12;
        }
        tmp.position.copy(p);
        tmp.rotation.copy(dRot[i]);
        tmp.scale.setScalar(1);
        tmp.updateMatrix();
        debris.setMatrixAt(i, tmp.matrix);
      }
      debris.instanceMatrix.needsUpdate = true;
    },
    // 화면 흔들림 세기(0~1)
    shake() { return t >= 0 && t < 1.6 ? (1 - t / 1.6) ** 2 : 0; },
  };
}
