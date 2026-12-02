import { EmitterLayer3D, Particle3D } from '../models/emitter-layer.model';
import { ThreeInstancedRenderer } from './three-instanced-renderer';

export const MAX_PARTICLES_PER_LAYER = 1000;
interface LayerPool { particles: Particle3D[]; activeCount: number; accumulator: number; }
export interface EngineStats { totalParticles: number; fps: number; }

export class ParticleEngine3D {
  private readonly pools = new Map<string, LayerPool>();
  private readonly activeIdsBuffer = new Set<string>();
  private layers: EmitterLayer3D[] = [];
  private origin = { x: 0, y: 1, z: 0 };
  private prevOrigin = { x: 0, y: 1, z: 0 };
  private rafId: number | null = null;
  private lastTime = 0;
  private statsTimer = 0;
  private frameCounter = 0;

  constructor(private readonly renderer: ThreeInstancedRenderer, private readonly onStats?: (stats: EngineStats) => void) {}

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
    for (let i = 0; i < this.layers.length; i++) {
      const layer = this.layers[i]; if (!layer.visible) continue;
      const pool = this.pools.get(layer.id); if (!pool) continue;
      for (let b = 0; b < layer.burst; b++) this.spawn(layer, pool);
    }
  }

  start(): void {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - this.lastTime) / 1000, 0.05);
      this.lastTime = now; this.update(dt);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop(): void { if (this.rafId !== null) { cancelAnimationFrame(this.rafId); this.rafId = null; } }
  dispose(): void { this.stop(); this.pools.clear(); this.renderer.dispose(); }

  private createPreallocatedPool(): LayerPool {
    const particles: Particle3D[] = new Array(MAX_PARTICLES_PER_LAYER);
    for (let i = 0; i < MAX_PARTICLES_PER_LAYER; i++) {
      particles[i] = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, lifetime: 1 };
    }
    return { particles, activeCount: 0, accumulator: 0 };
  }

  private spawn(layer: EmitterLayer3D, pool: LayerPool): void {
    if (pool.activeCount >= MAX_PARTICLES_PER_LAYER) return;
    const p = pool.particles[pool.activeCount++];
    const spreadRad = (layer.spreadAngle * Math.PI) / 180;
    const cosTheta = 1 - Math.random() * (1 - Math.cos(spreadRad));
    const sinTheta = Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta));
    const phi = Math.random() * Math.PI * 2;
    const speed = layer.speed * (0.8 + Math.random() * 0.4);
    p.x = this.origin.x; p.y = this.origin.y; p.z = this.origin.z;
    p.vx = sinTheta * Math.cos(phi) * speed; p.vy = cosTheta * speed; p.vz = sinTheta * Math.sin(phi) * speed;
    p.age = 0; p.lifetime = layer.lifetime * (0.85 + Math.random() * 0.3);
  }

  private update(dt: number): void {
    const dx = this.origin.x - this.prevOrigin.x, dy = this.origin.y - this.prevOrigin.y, dz = this.origin.z - this.prevOrigin.z;
    this.prevOrigin.x = this.origin.x; this.prevOrigin.y = this.origin.y; this.prevOrigin.z = this.origin.z;
    let totalParticles = 0;
    for (let l = 0; l < this.layers.length; l++) {
      const layer = this.layers[l]; const pool = this.pools.get(layer.id); if (!pool) continue;
      if (!layer.visible) { this.renderer.updateLayerInstances(layer, pool.particles, 0); continue; }
      if (layer.rate > 0) {
        pool.accumulator += layer.rate * dt;
        const toSpawn = Math.floor(pool.accumulator);
        if (toSpawn > 0) {
          pool.accumulator -= toSpawn;
          const limit = Math.min(toSpawn, MAX_PARTICLES_PER_LAYER - pool.activeCount);
          for (let s = 0; s < limit; s++) this.spawn(layer, pool);
        }
      }
      const dragFactor = Math.pow(0.5, layer.drag * dt), list = pool.particles, accelDelta = layer.accelY * dt, locked = layer.lockedToPart;
      let i = 0;
      while (i < pool.activeCount) {
        const p = list[i]; p.age += dt;
        if (p.age >= p.lifetime) {
          pool.activeCount--;
          if (i < pool.activeCount) { const last = list[pool.activeCount]; list[pool.activeCount] = p; list[i] = last; }
          continue;
        }
        if (locked) { p.x += dx; p.y += dy; p.z += dz; }
        p.vx *= dragFactor; p.vy *= dragFactor; p.vz *= dragFactor; p.vy += accelDelta;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        i++;
      }
      this.renderer.updateLayerInstances(layer, list, pool.activeCount);
      totalParticles += pool.activeCount;
    }
    this.renderer.render();
    if (this.onStats) {
      this.frameCounter++; this.statsTimer += dt;
      if (this.statsTimer >= 0.25) {
        this.onStats({ totalParticles, fps: Math.round(this.frameCounter / this.statsTimer) });
        this.frameCounter = 0; this.statsTimer = 0;
      }
    }
  }
}
