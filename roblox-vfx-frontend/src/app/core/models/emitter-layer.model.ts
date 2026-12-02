export type TexturePreset = 'glow' | 'spark' | 'smoke' | 'ring' | 'star' | 'slash';
export type EmissionShape = 'point' | 'sphere' | 'box' | 'disc' | 'cylinder';
export type EmitterMotionMode = 'static' | 'orbit' | 'line' | 'figure8';
export type SceneTheme = 'night' | 'dusk' | 'day' | 'neutral';
export type RigAnimationMode = 'none' | 'idle' | 'punch' | 'dash' | 'cast';
export type RigAttachBone = 'none' | 'HumanoidRootPart' | 'RightHand' | 'LeftHand' | 'Head';
/** Espelha Enum.ParticleFlipbookLayout do Roblox (só grades quadradas). */
export type FlipbookLayout = 'none' | '2x2' | '4x4' | '8x8';
/** Espelha Enum.ParticleFlipbookMode. OneShot toca a folha uma vez ao longo do Lifetime. */
export type FlipbookMode = 'loop' | 'oneshot' | 'pingpong' | 'random';

export const FLIPBOOK_GRID: Record<FlipbookLayout, number> = { none: 1, '2x2': 2, '4x4': 4, '8x8': 8 };

/** Nome do item do Enum no Luau e valor do token no .rbxmx. */
export const ROBLOX_FLIPBOOK_LAYOUT: Record<FlipbookLayout, { name: string; token: number }> = {
  none: { name: 'None', token: 0 },
  '2x2': { name: 'Grid2x2', token: 1 },
  '4x4': { name: 'Grid4x4', token: 2 },
  '8x8': { name: 'Grid8x8', token: 3 },
};
export const ROBLOX_FLIPBOOK_MODE: Record<FlipbookMode, { name: string; token: number }> = {
  loop: { name: 'Loop', token: 0 },
  oneshot: { name: 'OneShot', token: 1 },
  pingpong: { name: 'PingPong', token: 2 },
  random: { name: 'Random', token: 3 },
};

export interface UserAnnotation {
  id: string;
  xPct: number;
  yPct: number;
  note: string;
  simTime: number;
  createdAt: string;
}

export interface ProceduralTextureSpec {
  name: string;
  style: 'voronoi' | 'spiral' | 'burst_rays' | 'soft_cloud' | 'ring_energy';
  spikes?: number;
  twist?: number;
  falloff?: number;
  contrast?: number;
}

export const TEXTURE_PRESET_ASSETS: Record<TexturePreset, { label: string; tags: string[]; rbxAsset: string }> = {
  glow: { label: 'Glow', tags: ['soft', 'radial', 'core'], rbxAsset: 'rbxasset://textures/particles/sparkles_main.dds' },
  spark: { label: 'Spark', tags: ['sharp', 'directional', 'streak'], rbxAsset: 'rbxasset://textures/particles/sparkles_main.dds' },
  smoke: { label: 'Smoke', tags: ['soft', 'organic', 'cloud'], rbxAsset: 'rbxasset://textures/particles/smoke_main.dds' },
  ring: { label: 'Ring', tags: ['sharp', 'radial', 'shockwave'], rbxAsset: 'rbxasset://textures/particles/fire_sparks_main.dds' },
  star: { label: 'Star', tags: ['sharp', 'glint', 'impact'], rbxAsset: 'rbxasset://textures/particles/sparkles_main.dds' },
  slash: { label: 'Slash', tags: ['sharp', 'arc', 'melee'], rbxAsset: 'rbxasset://textures/particles/sparkles_main.dds' },
};

export interface Curve3Point {
  start: number;
  mid: number;
  end: number;
}

export type SizeCurve = Curve3Point;
export type TransparencyCurve = Curve3Point;

export interface ColorSequenceConfig {
  start: string;
  end: string;
}

export interface EmitterLayer3D {
  id: string;
  name: string;
  visible: boolean;
  rate: number;
  burst: number;
  emitDelay: number;
  speed: number;
  spreadAngle: number;
  drag: number;
  accelY: number;
  lifetime: number;
  squash: number;
  rotation: number;
  rotSpeed: number;
  texturePreset: TexturePreset;
  textureId: string;
  shape: EmissionShape;
  shapeRadius: number;
  color: ColorSequenceConfig;
  size: SizeCurve;
  transparency: TransparencyCurve;
  additive: boolean;
  lockedToPart: boolean;
  flipbookLayout: FlipbookLayout;
  flipbookMode: FlipbookMode;
  /** Quadros por segundo (ignorado em 'oneshot', que segue o Lifetime). */
  flipbookFps: number;
  flipbookStartRandom: boolean;
}

export interface Particle3D {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; lifetime: number;
  rot: number;
  /** Aleatório fixo por partícula (0..1): quadro inicial e modo 'random' do flipbook. */
  seed: number;
}

export function normalizeLayer(raw: Partial<EmitterLayer3D> & { id: string; name: string }): EmitterLayer3D {
  return {
    id: raw.id,
    name: raw.name,
    visible: raw.visible ?? true,
    rate: raw.rate ?? 30,
    burst: raw.burst ?? 20,
    emitDelay: raw.emitDelay ?? 0,
    speed: raw.speed ?? 12,
    spreadAngle: raw.spreadAngle ?? 35,
    drag: raw.drag ?? 1.5,
    accelY: raw.accelY ?? 0,
    lifetime: raw.lifetime ?? 1.0,
    squash: raw.squash ?? 0,
    rotation: raw.rotation ?? 0,
    rotSpeed: raw.rotSpeed ?? 0,
    texturePreset: raw.texturePreset ?? 'glow',
    textureId: raw.textureId ?? '',
    shape: raw.shape ?? 'point',
    shapeRadius: raw.shapeRadius ?? 1.5,
    color: raw.color ?? { start: '#38bdf8', end: '#a855f7' },
    size: raw.size ?? { start: 0.5, mid: 1.2, end: 0 },
    transparency: raw.transparency ?? { start: 0, mid: 0.25, end: 1 },
    additive: raw.additive ?? true,
    lockedToPart: raw.lockedToPart ?? false,
    flipbookLayout: raw.flipbookLayout ?? 'none',
    flipbookMode: raw.flipbookMode ?? 'loop',
    flipbookFps: raw.flipbookFps ?? 30,
    flipbookStartRandom: raw.flipbookStartRandom ?? false,
  };
}

/**
 * Quadro do flipbook (0..n-1) para uma partícula, seguindo as regras do Roblox:
 * loop/pingpong/random avançam em flipbookFps; oneshot distribui a folha pelo Lifetime.
 */
export function flipbookFrame(layer: EmitterLayer3D, age: number, lifetime: number, seed: number): number {
  const grid = FLIPBOOK_GRID[layer.flipbookLayout] ?? 1;
  const n = grid * grid;
  if (n <= 1) return 0;
  const offset = layer.flipbookStartRandom ? Math.floor(seed * n) : 0;
  const tick = Math.floor(Math.max(0, age) * Math.max(0.1, layer.flipbookFps));
  switch (layer.flipbookMode) {
    case 'oneshot':
      return Math.min(n - 1, Math.floor((age / Math.max(1e-3, lifetime)) * n));
    case 'pingpong': {
      const period = 2 * n - 2;
      const k = (tick + offset) % period;
      return k < n ? k : period - k;
    }
    case 'random': {
      // hash determinístico de (seed, tick): troca de quadro a cada tick, sem repetir sempre igual
      const h = Math.sin((seed * 1000 + tick) * 12.9898) * 43758.5453;
      return Math.floor((h - Math.floor(h)) * n);
    }
    default:
      return (tick + offset) % n;
  }
}
