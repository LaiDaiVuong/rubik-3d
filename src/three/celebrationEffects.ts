import * as THREE from 'three';
import { FACE_COLORS, FaceKey } from '../cube/types';

interface ConfettiParticle {
  active: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  scale: THREE.Vector3;
  drag: number;
  gravity: number;
}

interface SparkParticle {
  active: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  baseScale: number;
  drag: number;
  gravity: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  driftDir: THREE.Vector3;
  driftSpeed: number;
}

interface DelayedWave {
  delay: number;
  origin: THREE.Vector3;
  confettiCount: number;
  sparkCount: number;
  speed: number;
}

const MAX_CONFETTI = 240;
const MAX_SPARKS = 140;
const VICTORY_COLORS = [
  '#ffd54a', // luxury gold
  '#fff0a6', // champagne gold
  FACE_COLORS.red,
  FACE_COLORS.blue,
  FACE_COLORS.green,
  FACE_COLORS.orange,
  FACE_COLORS.yellow,
  '#ffffff',
];

const FACE_NORMALS: Record<FaceKey, THREE.Vector3> = {
  px: new THREE.Vector3(1, 0, 0),
  nx: new THREE.Vector3(-1, 0, 0),
  py: new THREE.Vector3(0, 1, 0),
  ny: new THREE.Vector3(0, -1, 0),
  pz: new THREE.Vector3(0, 0, 1),
  nz: new THREE.Vector3(0, 0, -1),
};

// Reusable zero-GC math scratch objects
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _tmpDir = new THREE.Vector3();
const _tangentA = new THREE.Vector3();
const _tangentB = new THREE.Vector3();
const _zAxis = new THREE.Vector3(0, 0, 1);

/**
 * High-performance InstancedMesh 3D celebration system for Rubik 3D:
 * - Single-face completion: glowing face halo shockwave + metallic confetti/spark burst.
 * - Full 6-face victory: multi-wave 3D fireworks, 220+ tumbling metallic ribbons,
 *   sparkle fountains, and triple expanding golden energy rings.
 */
export class CubeCelebrationSystem {
  public readonly group = new THREE.Group();

  private confettiGeo: THREE.BoxGeometry;
  private confettiMat: THREE.MeshStandardMaterial;
  private confettiMesh: THREE.InstancedMesh;
  private confettiPool: ConfettiParticle[] = [];

  private sparkGeo: THREE.OctahedronGeometry;
  private sparkMat: THREE.MeshBasicMaterial;
  private sparkMesh: THREE.InstancedMesh;
  private sparkPool: SparkParticle[] = [];

  private ringGeo: THREE.TorusGeometry;
  private activeRings: ShockwaveRing[] = [];
  private pendingWaves: DelayedWave[] = [];

  private qualityScale = 1;
  private isActive = false;

  constructor() {
    this.group.name = 'celebration-fx-root';

    // Metallic ribbon confetti plates (InstancedMesh = 1 draw call for up to 240 ribbons)
    this.confettiGeo = new THREE.BoxGeometry(0.14, 0.08, 0.014);
    this.confettiMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.24,
      metalness: 0.65,
      emissive: new THREE.Color(0x222222),
      emissiveIntensity: 0.35,
    });
    this.confettiMesh = new THREE.InstancedMesh(
      this.confettiGeo,
      this.confettiMat,
      MAX_CONFETTI,
    );
    this.confettiMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.confettiMesh.frustumCulled = false;

    for (let i = 0; i < MAX_CONFETTI; i++) {
      this.confettiPool.push({
        active: false,
        age: 0,
        life: 1,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scale: new THREE.Vector3(1, 1, 1),
        drag: 1.5,
        gravity: 4.5,
      });
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.confettiMesh.setMatrixAt(i, _dummy.matrix);
      this.confettiMesh.setColorAt(i, _color.setHex(0xffd54a));
    }
    this.confettiMesh.instanceMatrix.needsUpdate = true;
    if (this.confettiMesh.instanceColor) {
      this.confettiMesh.instanceColor.needsUpdate = true;
    }
    this.group.add(this.confettiMesh);

    // Luminous 3D diamond star sparks (InstancedMesh = 1 draw call for up to 140 sparks)
    this.sparkGeo = new THREE.OctahedronGeometry(0.068, 0);
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(this.sparkGeo, this.sparkMat, MAX_SPARKS);
    this.sparkMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkMesh.frustumCulled = false;

    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparkPool.push({
        active: false,
        age: 0,
        life: 1,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        baseScale: 1,
        drag: 2.2,
        gravity: 2.2,
      });
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, _dummy.matrix);
      this.sparkMesh.setColorAt(i, _color.setHex(0xffe066));
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkMesh.instanceColor) {
      this.sparkMesh.instanceColor.needsUpdate = true;
    }
    this.group.add(this.sparkMesh);

    // Shared ring geometry for face & victory shockwaves
    this.ringGeo = new THREE.TorusGeometry(1.58, 0.042, 12, 56);
    this.group.visible = false;
  }

  public setQualityScale(scale: number): void {
    this.qualityScale = THREE.MathUtils.clamp(scale, 0.3, 1);
  }

  public hasActiveEffects(): boolean {
    return this.isActive;
  }

  /**
   * 1-Face Solved Celebration: luminous shockwave ring over the completed face
   * + joyful burst of face-colored & golden 3D confetti and sparks.
   */
  public triggerFaceSolved(face: FaceKey, faceColorHex: string): void {
    const normal = FACE_NORMALS[face];
    this.isActive = true;
    this.group.visible = true;

    // 1. Expanding luminous shockwave ring hovering off the completed face
    this.spawnRing(
      normal.clone().multiplyScalar(1.56),
      normal,
      faceColorHex === FACE_COLORS.white ? '#60a5fa' : faceColorHex,
      0.85,
      1.55,
      0.92,
      normal.clone(),
      0.55,
    );

    // Build orthonormal tangent basis for the completed face
    if (Math.abs(normal.y) > 0.9) {
      _tangentA.set(1, 0, 0);
      _tangentB.set(0, 0, 1);
    } else {
      _tangentA.crossVectors(normal, new THREE.Vector3(0, 1, 0)).normalize();
      _tangentB.crossVectors(normal, _tangentA).normalize();
    }

    const palette = [faceColorHex, '#ffd54a', '#ffffff'];
    const faceConfettiCount = Math.max(10, Math.round(34 * this.qualityScale));
    const faceSparkCount = Math.max(8, Math.round(22 * this.qualityScale));

    // 2. Confetti spray bursting outward from the solved face
    for (let i = 0; i < faceConfettiCount; i++) {
      const slot = this.findFreeConfetti();
      if (slot < 0) break;
      const p = this.confettiPool[slot];
      const u = (Math.random() - 0.5) * 2.4;
      const v = (Math.random() - 0.5) * 2.4;

      p.active = true;
      p.age = 0;
      p.life = 1.05 + Math.random() * 0.55;
      p.pos
        .copy(normal)
        .multiplyScalar(1.58)
        .addScaledVector(_tangentA, u)
        .addScaledVector(_tangentB, v);

      const radialSpread = 1.4 + Math.random() * 2.2;
      p.vel
        .copy(normal)
        .multiplyScalar(2.4 + Math.random() * 2.6)
        .addScaledVector(_tangentA, u * radialSpread * 0.65 + (Math.random() - 0.5) * 1.4)
        .addScaledVector(_tangentB, v * radialSpread * 0.65 + (Math.random() - 0.5) * 1.4);
      p.vel.y += 1.2;

      p.rot.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      p.rotVel.set(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
      );
      const s = 0.72 + Math.random() * 0.65;
      p.scale.set(s, s * (0.65 + Math.random() * 0.5), 1);
      p.drag = 1.85;
      p.gravity = 4.6;

      this.confettiMesh.setColorAt(slot, _color.set(palette[i % palette.length]));
    }
    if (this.confettiMesh.instanceColor) {
      this.confettiMesh.instanceColor.needsUpdate = true;
    }

    // 3. Bright star sparks glinting outward from face perimeter
    for (let i = 0; i < faceSparkCount; i++) {
      const slot = this.findFreeSpark();
      if (slot < 0) break;
      const s = this.sparkPool[slot];
      const angle = (i / faceSparkCount) * Math.PI * 2 + Math.random() * 0.25;
      const radius = 0.9 + Math.random() * 0.7;

      s.active = true;
      s.age = 0;
      s.life = 0.65 + Math.random() * 0.45;
      s.pos
        .copy(normal)
        .multiplyScalar(1.62)
        .addScaledVector(_tangentA, Math.cos(angle) * radius)
        .addScaledVector(_tangentB, Math.sin(angle) * radius);

      s.vel
        .copy(normal)
        .multiplyScalar(2.0 + Math.random() * 2.0)
        .addScaledVector(_tangentA, Math.cos(angle) * (1.8 + Math.random() * 1.8))
        .addScaledVector(_tangentB, Math.sin(angle) * (1.8 + Math.random() * 1.8));
      s.baseScale = 0.7 + Math.random() * 0.75;
      s.drag = 2.4;
      s.gravity = 1.6;

      this.sparkMesh.setColorAt(
        slot,
        _color.set(i % 2 === 0 ? '#ffe066' : faceColorHex === FACE_COLORS.white ? '#93c5fd' : faceColorHex),
      );
    }
    if (this.sparkMesh.instanceColor) {
      this.sparkMesh.instanceColor.needsUpdate = true;
    }
  }

  /**
   * 6-Face Grand Victory Celebration: multi-wave 3D stadium fireworks,
   * golden & rainbow tumbling confetti fountain, and triple golden energy halos.
   */
  public triggerGrandVictory(): void {
    this.isActive = true;
    this.group.visible = true;

    // Triple orthogonal expanding golden/champagne shockwave rings
    this.spawnRing(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), '#ffd54a', 0.9, 2.85, 1.35, new THREE.Vector3(0, 0, 0), 0);
    this.spawnRing(new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 0, 0), '#60a5fa', 0.85, 2.55, 1.22, new THREE.Vector3(0, 0, 0), 0);
    this.spawnRing(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 1), '#fb7185', 0.85, 2.55, 1.22, new THREE.Vector3(0, 0, 0), 0);

    // Wave 1: Immediate grand central fountain explosion
    this.emitFireworkBurst(
      new THREE.Vector3(0, 0.35, 0),
      Math.max(36, Math.round(115 * this.qualityScale)),
      Math.max(18, Math.round(52 * this.qualityScale)),
      6.2,
    );

    // Wave 2 & 3: Staggered aerial left/right fireworks above the cube
    this.pendingWaves.push(
      {
        delay: 0.34,
        origin: new THREE.Vector3(-2.35, 1.9, 0.8),
        confettiCount: Math.max(18, Math.round(55 * this.qualityScale)),
        sparkCount: Math.max(12, Math.round(38 * this.qualityScale)),
        speed: 5.2,
      },
      {
        delay: 0.72,
        origin: new THREE.Vector3(2.35, 2.05, -0.4),
        confettiCount: Math.max(18, Math.round(55 * this.qualityScale)),
        sparkCount: Math.max(12, Math.round(38 * this.qualityScale)),
        speed: 5.4,
      },
    );
  }

  private emitFireworkBurst(
    origin: THREE.Vector3,
    confettiCount: number,
    sparkCount: number,
    maxSpeed: number,
  ): void {
    for (let i = 0; i < confettiCount; i++) {
      const slot = this.findFreeConfetti();
      if (slot < 0) break;
      const p = this.confettiPool[slot];

      // Spherical Fibonacci-like random direction with upward celebratory lift
      const u = Math.random() * 2 - 1;
      const theta = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.max(0, 1 - u * u));
      _tmpDir.set(r * Math.cos(theta), u * 0.8 + 0.45, r * Math.sin(theta)).normalize();

      const speed = (0.35 + Math.random() * 0.65) * maxSpeed;

      p.active = true;
      p.age = 0;
      p.life = 2.0 + Math.random() * 1.3;
      p.pos.copy(origin).addScaledVector(_tmpDir, 0.4 + Math.random() * 0.8);
      p.vel.copy(_tmpDir).multiplyScalar(speed);
      p.vel.y += 1.8 + Math.random() * 1.4;

      p.rot.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      p.rotVel.set(
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 16,
      );
      const scale = 0.85 + Math.random() * 0.9;
      p.scale.set(scale * 1.15, scale * 0.68, 1);
      p.drag = 1.45;
      p.gravity = 3.5;

      this.confettiMesh.setColorAt(
        slot,
        _color.set(VICTORY_COLORS[Math.floor(Math.random() * VICTORY_COLORS.length)]),
      );
    }
    if (this.confettiMesh.instanceColor) {
      this.confettiMesh.instanceColor.needsUpdate = true;
    }

    for (let i = 0; i < sparkCount; i++) {
      const slot = this.findFreeSpark();
      if (slot < 0) break;
      const s = this.sparkPool[slot];

      const u = Math.random() * 2 - 1;
      const theta = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.max(0, 1 - u * u));
      _tmpDir.set(r * Math.cos(theta), u, r * Math.sin(theta)).normalize();

      const speed = (0.45 + Math.random() * 0.65) * maxSpeed * 1.15;

      s.active = true;
      s.age = 0;
      s.life = 0.95 + Math.random() * 0.75;
      s.pos.copy(origin);
      s.vel.copy(_tmpDir).multiplyScalar(speed);
      s.baseScale = 0.85 + Math.random() * 1.05;
      s.drag = 2.0;
      s.gravity = 2.1;

      const sparkHex =
        i % 3 === 0
          ? '#ffd54a'
          : i % 3 === 1
            ? '#fff3b0'
            : VICTORY_COLORS[i % VICTORY_COLORS.length];
      this.sparkMesh.setColorAt(slot, _color.set(sparkHex));
    }
    if (this.sparkMesh.instanceColor) {
      this.sparkMesh.instanceColor.needsUpdate = true;
    }
  }

  private spawnRing(
    pos: THREE.Vector3,
    normal: THREE.Vector3,
    colorHex: string,
    startScale: number,
    endScale: number,
    life: number,
    driftDir: THREE.Vector3,
    driftSpeed: number,
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex),
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.copy(pos);
    mesh.quaternion.setFromUnitVectors(_zAxis, normal.clone().normalize());
    mesh.scale.setScalar(startScale);
    this.group.add(mesh);

    this.activeRings.push({
      mesh,
      mat,
      age: 0,
      life,
      startScale,
      endScale,
      driftDir,
      driftSpeed,
    });
  }

  private findFreeConfetti(): number {
    for (let i = 0; i < MAX_CONFETTI; i++) {
      if (!this.confettiPool[i].active) return i;
    }
    return Math.floor(Math.random() * MAX_CONFETTI);
  }

  private findFreeSpark(): number {
    for (let i = 0; i < MAX_SPARKS; i++) {
      if (!this.sparkPool[i].active) return i;
    }
    return Math.floor(Math.random() * MAX_SPARKS);
  }

  public clear(): void {
    this.pendingWaves = [];
    for (let i = 0; i < MAX_CONFETTI; i++) {
      this.confettiPool[i].active = false;
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.confettiMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.confettiMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparkPool[i].active = false;
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;

    for (const ring of this.activeRings) {
      this.group.remove(ring.mesh);
      ring.mat.dispose();
    }
    this.activeRings = [];
    this.isActive = false;
    this.group.visible = false;
  }

  /**
   * Advances all active celebration particles, rings, and firework waves.
   * Returns true while any effect is still alive.
   */
  public update(dt: number): boolean {
    if (!this.isActive) return false;
    const step = Math.min(dt, 0.05);

    // 1. Trigger delayed aerial firework waves
    if (this.pendingWaves.length > 0) {
      for (let i = this.pendingWaves.length - 1; i >= 0; i--) {
        const w = this.pendingWaves[i];
        w.delay -= step;
        if (w.delay <= 0) {
          this.emitFireworkBurst(w.origin, w.confettiCount, w.sparkCount, w.speed);
          this.spawnRing(
            w.origin,
            new THREE.Vector3(0, 0, 1),
            '#ffd54a',
            0.25,
            1.4,
            0.85,
            new THREE.Vector3(0, 0, 0),
            0,
          );
          this.pendingWaves.splice(i, 1);
        }
      }
    }

    let anyAlive = this.pendingWaves.length > 0;

    // 2. Update confetti plates
    let confettiDirty = false;
    for (let i = 0; i < MAX_CONFETTI; i++) {
      const p = this.confettiPool[i];
      if (!p.active) continue;
      confettiDirty = true;
      p.age += step;
      if (p.age >= p.life) {
        p.active = false;
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.confettiMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      anyAlive = true;

      const damp = Math.exp(-p.drag * step);
      p.vel.multiplyScalar(damp);
      p.vel.y -= p.gravity * step;
      // Gentle aerodynamic flutter sideways
      p.pos.x += p.vel.x * step + Math.sin(p.age * 9 + i) * 0.012;
      p.pos.y += p.vel.y * step;
      p.pos.z += p.vel.z * step + Math.cos(p.age * 8 + i) * 0.012;

      p.rot.x += p.rotVel.x * step;
      p.rot.y += p.rotVel.y * step;
      p.rot.z += p.rotVel.z * step;

      const t = p.age / p.life;
      const fade = t < 0.72 ? 1 : Math.max(0, 1 - (t - 0.72) / 0.28);

      _dummy.position.copy(p.pos);
      _dummy.rotation.copy(p.rot);
      _dummy.scale.set(p.scale.x * fade, p.scale.y * fade, p.scale.z * fade);
      _dummy.updateMatrix();
      this.confettiMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (confettiDirty) {
      this.confettiMesh.instanceMatrix.needsUpdate = true;
    }

    // 3. Update star sparks
    let sparkDirty = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = this.sparkPool[i];
      if (!s.active) continue;
      sparkDirty = true;
      s.age += step;
      if (s.age >= s.life) {
        s.active = false;
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.sparkMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      anyAlive = true;

      const damp = Math.exp(-s.drag * step);
      s.vel.multiplyScalar(damp);
      s.vel.y -= s.gravity * step;
      s.pos.addScaledVector(s.vel, step);

      const t = s.age / s.life;
      const pulse = (1 - t) * (0.75 + 0.35 * Math.sin(s.age * 28 + i));
      const sc = Math.max(0, s.baseScale * pulse);

      _dummy.position.copy(s.pos);
      _dummy.rotation.set(s.age * 5, s.age * 7, 0);
      _dummy.scale.setScalar(sc);
      _dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, _dummy.matrix);
    }
    if (sparkDirty) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
    }

    // 4. Update shockwave rings
    for (let i = this.activeRings.length - 1; i >= 0; i--) {
      const r = this.activeRings[i];
      r.age += step;
      if (r.age >= r.life) {
        this.group.remove(r.mesh);
        r.mat.dispose();
        this.activeRings.splice(i, 1);
        continue;
      }
      anyAlive = true;
      const t = r.age / r.life;
      const eased = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(THREE.MathUtils.lerp(r.startScale, r.endScale, eased));
      if (r.driftSpeed > 0) {
        r.mesh.position.addScaledVector(r.driftDir, r.driftSpeed * step);
      }
      r.mat.opacity = Math.max(0, (1 - t) * (1 - t) * 0.9);
    }

    if (!anyAlive) {
      this.isActive = false;
      this.group.visible = false;
    }

    return anyAlive;
  }

  public dispose(): void {
    this.clear();
    this.confettiGeo.dispose();
    this.confettiMat.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    this.ringGeo.dispose();
  }
}
