import { EmitterLayer3D, EmitterMotionMode, Particle3D, RigAttachBone } from '../models/emitter-layer.model';
import { ThreeInstancedRenderer } from './three-instanced-renderer';

export const MAX_PARTICLES_PER_LAYER = 1000;
interface LayerPool { particles: Particle3D[]; activeCount: number; accumulator: number; }
interface PendingBurst { layerId: string; remaining: number; }
export interface EngineStats { totalParticles: number; fps: number; }
export interface EngineTelemetry {
  fps: number;
  simTime: number;
  totalParticles: number;
  layerCounts: Record<string, number>;
  bboxStuds: { width: number; height: number; depth: number };
}

const DEG_TO_RAD = Math.PI / 180;

export class ParticleEngine3D {
  private readonly pools = new Map<string, LayerPool>();
  private readonly activeIdsBuffer = new Set<string>();
  private layers: EmitterLayer3D[] = [];
  private origin = { x: 0, y: 2.5, z: 0 };
  private prevOrigin = { x: 0, y: 2.5, z: 0 };
  private rafId: number | null = null;
  private lastTime = 0;
  private statsTimer = 0;
  private frameCounter = 0;

  private motionMode: EmitterMotionMode = 'static';
  private attachBone: RigAttachBone = 'none';
  private motionTime = 0;
  private simTime = 0;
  private paused = false;
  private timeScale = 1;
  private lastFps = 60;
  private lastTotalParticles = 0;
  private lastBbox = { width: 0, height: 0, depth: 0 };
  private pendingBursts: PendingBurst[] = [];

  constructor(private readonly renderer: ThreeInstancedRenderer, private readonly onStats?: (stats: EngineStats) => void) {}

  getSimTime(): number {
    return Number(this.simTime.toFixed(2));
  }

  getTelemetry(): EngineTelemetry {
    const layerCounts: Record<string, number> = {};
    let totalParticles = 0;
    for (let i = 0; i < this.layers.length; i++) {
      const layer = this.layers[i];
      const count = this.pools.get(layer.id)?.activeCount ?? 0;
      layerCounts[layer.name] = count;
      totalParticles += count;
    }
    return {
      fps: this.lastFps,
      simTime: this.getSimTime(),
      totalParticles,
      layerCounts,
      bboxStuds: { ...this.lastBbox },
    };
  }

  setAttachBone(bone: RigAttachBone): void {
    this.attachBone = bone;
    if (bone !== 'none') {
      const pos = this.renderer.getBoneWorldPosition(bone);
      if (pos) {
        this.origin.x = pos.x; this.origin.y = pos.y; this.origin.z = pos.z;
        this.prevOrigin.x = pos.x; this.prevOrigin.y = pos.y; this.prevOrigin.z = pos.z;
        this.renderer.setEmitterMarker(pos.x, pos.y, pos.z, true);
      }
    } else if (this.motionMode === 'static') {
      this.origin.x = 0; this.origin.y = 2.5; this.origin.z = 0;
      this.prevOrigin.x = 0; this.prevOrigin.y = 2.5; this.prevOrigin.z = 0;
      this.renderer.setEmitterMarker(0, 2.5, 0, false);
    }
  }

  setMotionMode(mode: EmitterMotionMode): void {
    this.motionMode = mode;
    if (mode === 'static' && this.attachBone === 'none') {
      this.motionTime = 0;
      this.origin.x = 0;
      this.origin.y = 2.5;
      this.origin.z = 0;
      this.prevOrigin.x = this.origin.x;
      this.prevOrigin.y = this.origin.y;
      this.prevOrigin.z = this.origin.z;
      this.renderer.setEmitterMarker(this.origin.x, this.origin.y, this.origin.z, false);
    } else {
      this.renderer.setEmitterMarker(this.origin.x, this.origin.y, this.origin.z, true);
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  setTimeScale(scale: number): void {
    this.timeScale = Math.max(0.05, Math.min(4, scale));
  }

  stepFrame(): void {
    this.updateSimulation(1 / 60);
    this.renderer.render();
  }

  /**
   * Avança a simulação de forma síncrona e determinística, em passos fixos.
   * Não depende do requestAnimationFrame, então funciona mesmo com a aba
   * em segundo plano ou a janela coberta (usado pelas capturas da MCP).
   */
  advance(seconds: number, step = 1 / 60): void {
    let remaining = Math.max(0, seconds);
    if (remaining <= 1e-6) {
      // Avanço zero ainda precisa enviar as partículas recém-criadas ao renderer (quadro t = 0).
      this.updateSimulation(0);
      return;
    }
    while (remaining > 1e-6) {
      const dt = Math.min(step, remaining);
      this.updateSimulation(dt * this.timeScale);
      remaining -= dt;
    }
  }

  syncLayers(layers: EmitterLayer3D[]): void {
    this.layers = layers;
    this.activeIdsBuffer.clear();
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i]; this.activeIdsBuffer.add(layer.id);
      let pool = this.pools.get(layer.id);
      if (!pool) { pool = this.createPreallocatedPool(); this.pools.set(layer.id, pool); }
      if (!layer.visible) { pool.activeCount = 0; pool.accumulator = 0; }
    }
    for (const id of this.pools.keys()) { if (!this.activeIdsBuffer.has(id)) this.pools.delete(id); }
    this.renderer.syncRemovedLayers(this.activeIdsBuffer);
  }

  emitAll(): void {
    this.pendingBursts = [];
    this.simTime = 0;
    for (let i = 0; i < this.layers.length; i++) {
      const layer = this.layers[i]; if (!layer.visible) continue;
      const pool = this.pools.get(layer.id); if (!pool) continue;
      const delay = layer.emitDelay ?? 0;
      if (delay > 0) {
        this.pendingBursts.push({ layerId: layer.id, remaining: delay });
      } else {
        for (let b = 0; b < layer.burst; b++) this.spawn(layer, pool);
      }
    }
    if (this.paused) {
      this.updateSimulation(0.001);
      this.renderer.render();
    }
  }

  start(): void {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    const tick = (now: number) => {
      const rawDt = Math.min((now - this.lastTime) / 1000, 0.05);
      this.lastTime = now;
      if (!this.paused) {
        this.updateSimulation(rawDt * this.timeScale);
      }
      this.renderer.render();
      this.trackStats(rawDt);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop(): void { if (this.rafId !== null) { cancelAnimationFrame(this.rafId); this.rafId = null; } }
  dispose(): void { this.stop(); this.pools.clear(); this.renderer.dispose(); }

  private createPreallocatedPool(): LayerPool {
    const particles: Particle3D[] = new Array(MAX_PARTICLES_PER_LAYER);
    for (let i = 0; i < MAX_PARTICLES_PER_LAYER; i++) {
      particles[i] = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, lifetime: 1, rot: 0, seed: 0 };
    }
    return { particles, activeCount: 0, accumulator: 0 };
  }

  private updateEmitterMotion(dt: number): void {
    this.renderer.updateRigAnimation(dt);

    if (this.attachBone !== 'none') {
      const bonePos = this.renderer.getBoneWorldPosition(this.attachBone);
      if (bonePos) {
        this.origin.x = bonePos.x;
        this.origin.y = bonePos.y;
        this.origin.z = bonePos.z;
        this.renderer.setEmitterMarker(this.origin.x, this.origin.y, this.origin.z, true);
        return;
      }
    }

    if (this.motionMode === 'static') return;
    this.motionTime += dt;
    const t = this.motionTime;
    if (this.motionMode === 'orbit') {
      const radius = 4.5;
      this.origin.x = Math.cos(t * 2.2) * radius;
      this.origin.y = 2.5 + Math.sin(t * 1.1) * 0.6;
      this.origin.z = Math.sin(t * 2.2) * radius;
    } else if (this.motionMode === 'line') {
      this.origin.x = Math.sin(t * 2.4) * 5.5;
      this.origin.y = 2.5;
      this.origin.z = 0;
    } else if (this.motionMode === 'figure8') {
      this.origin.x = Math.sin(t * 1.8) * 5.0;
      this.origin.y = 2.5 + Math.sin(t * 3.6) * 0.7;
      this.origin.z = Math.sin(t * 3.6) * 2.8;
    }
    this.renderer.setEmitterMarker(this.origin.x, this.origin.y, this.origin.z, true);
  }

  private spawn(layer: EmitterLayer3D, pool: LayerPool): void {
    if (pool.activeCount >= MAX_PARTICLES_PER_LAYER) return;
    const p = pool.particles[pool.activeCount++];
    const spreadRad = layer.spreadAngle * DEG_TO_RAD;
    const cosTheta = 1 - Math.random() * (1 - Math.cos(spreadRad));
    const sinTheta = Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta));
    const phi = Math.random() * Math.PI * 2;
    const speed = layer.speed * (0.8 + Math.random() * 0.4);

    let ox = 0, oy = 0, oz = 0;
    const r = layer.shapeRadius || 1.5;
    if (layer.shape === 'sphere') {
      const u = Math.random() * 2 - 1;
      const sPhi = Math.random() * Math.PI * 2;
      const rad = r * Math.cbrt(Math.random());
      const f = Math.sqrt(Math.max(0, 1 - u * u)) * rad;
      ox = f * Math.cos(sPhi);
      oy = u * rad;
      oz = f * Math.sin(sPhi);
    } else if (layer.shape === 'box') {
      ox = (Math.random() * 2 - 1) * r;
      oy = (Math.random() * 2 - 1) * r;
      oz = (Math.random() * 2 - 1) * r;
    } else if (layer.shape === 'disc') {
      const a = Math.random() * Math.PI * 2;
      const rad = r * Math.sqrt(Math.random());
      ox = Math.cos(a) * rad;
      oz = Math.sin(a) * rad;
    } else if (layer.shape === 'cylinder') {
      const a = Math.random() * Math.PI * 2;
      const rad = r * Math.sqrt(Math.random());
      ox = Math.cos(a) * rad;
      oy = (Math.random() * 2 - 1) * r;
      oz = Math.sin(a) * rad;
    }

    p.x = this.origin.x + ox;
    p.y = this.origin.y + oy;
    p.z = this.origin.z + oz;
    p.vx = sinTheta * Math.cos(phi) * speed;
    p.vy = cosTheta * speed;
    p.vz = sinTheta * Math.sin(phi) * speed;
    p.age = 0;
    p.lifetime = layer.lifetime * (0.85 + Math.random() * 0.3);
    p.rot = layer.rotation > 0 ? Math.random() * layer.rotation * DEG_TO_RAD : 0;
    p.seed = Math.random();
  }

  private updateSimulation(dt: number): void {
    this.simTime += dt;
    this.updateEmitterMotion(dt);
    const dx = this.origin.x - this.prevOrigin.x;
    const dy = this.origin.y - this.prevOrigin.y;
    const dz = this.origin.z - this.prevOrigin.z;
    this.prevOrigin.x = this.origin.x;
    this.prevOrigin.y = this.origin.y;
    this.prevOrigin.z = this.origin.z;

    if (this.pendingBursts.length > 0 && dt > 0) {
      for (let bIdx = this.pendingBursts.length - 1; bIdx >= 0; bIdx--) {
        const pb = this.pendingBursts[bIdx];
        pb.remaining -= dt;
        if (pb.remaining <= 0) {
          this.pendingBursts.splice(bIdx, 1);
          const layer = this.layers.find((l) => l.id === pb.layerId);
          const pool = layer ? this.pools.get(layer.id) : undefined;
          if (layer && layer.visible && pool) {
            for (let b = 0; b < layer.burst; b++) this.spawn(layer, pool);
          }
        }
      }
    }

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let totalParticles = 0;

    for (let l = 0; l < this.layers.length; l++) {
      const layer = this.layers[l];
      const pool = this.pools.get(layer.id);
      if (!pool) continue;
      if (!layer.visible) {
        this.renderer.updateLayerInstances(layer, pool.particles, 0);
        continue;
      }
      if (layer.rate > 0 && dt > 0) {
        pool.accumulator += layer.rate * dt;
        const toSpawn = Math.floor(pool.accumulator);
        if (toSpawn > 0) {
          pool.accumulator -= toSpawn;
          const limit = Math.min(toSpawn, MAX_PARTICLES_PER_LAYER - pool.activeCount);
          for (let s = 0; s < limit; s++) this.spawn(layer, pool);
        }
      }
      const dragFactor = Math.pow(0.5, layer.drag * dt);
      const list = pool.particles;
      const accelDelta = layer.accelY * dt;
      const locked = layer.lockedToPart;
      const rotDelta = (layer.rotSpeed || 0) * DEG_TO_RAD * dt;

      let i = 0;
      while (i < pool.activeCount) {
        const p = list[i];
        p.age += dt;
        if (p.age >= p.lifetime) {
          pool.activeCount--;
          if (i < pool.activeCount) {
            const last = list[pool.activeCount];
            list[pool.activeCount] = p;
            list[i] = last;
          }
          continue;
        }
        if (locked) { p.x += dx; p.y += dy; p.z += dz; }
        p.vx *= dragFactor; p.vy *= dragFactor; p.vz *= dragFactor;
        p.vy += accelDelta;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.rot += rotDelta;

        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.z < minZ) minZ = p.z;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
        if (p.z > maxZ) maxZ = p.z;

        i++;
      }
      this.renderer.updateLayerInstances(layer, list, pool.activeCount);
      totalParticles += pool.activeCount;
    }

    this.lastTotalParticles = totalParticles;
    const primaryLayer = this.layers.find((l) => l.visible) ?? this.layers[0];
    if (totalParticles > 0 && Number.isFinite(minX)) {
      this.lastBbox = {
        width: Number((maxX - minX).toFixed(2)),
        height: Number((maxY - minY).toFixed(2)),
        depth: Number((maxZ - minZ).toFixed(2)),
      };
      this.renderer.updateDebugOverlay(
        this.origin,
        { x: minX, y: minY, z: minZ },
        { x: maxX, y: maxY, z: maxZ },
        primaryLayer?.shape ?? 'point',
        primaryLayer?.shapeRadius ?? 1.5
      );
    } else {
      this.lastBbox = { width: 0, height: 0, depth: 0 };
      this.renderer.updateDebugOverlay(
        this.origin,
        { x: this.origin.x - 0.5, y: this.origin.y - 0.5, z: this.origin.z - 0.5 },
        { x: this.origin.x + 0.5, y: this.origin.y + 0.5, z: this.origin.z + 0.5 },
        primaryLayer?.shape ?? 'point',
        primaryLayer?.shapeRadius ?? 1.5
      );
    }
  }

  private trackStats(rawDt: number): void {
    if (!this.onStats) return;
    this.frameCounter++;
    this.statsTimer += rawDt;
    if (this.statsTimer >= 0.25) {
      this.lastFps = Math.round(this.frameCounter / this.statsTimer);
      this.onStats({
        totalParticles: this.lastTotalParticles,
        fps: this.lastFps,
      });
      this.frameCounter = 0;
      this.statsTimer = 0;
    }
  }
}
