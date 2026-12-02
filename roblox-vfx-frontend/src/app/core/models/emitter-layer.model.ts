export type TexturePreset = 'glow' | 'spark' | 'smoke' | 'ring' | 'star' | 'slash';
export type EmissionShape = 'point' | 'sphere' | 'box' | 'disc' | 'cylinder';
export type EmitterMotionMode = 'static' | 'orbit' | 'line' | 'figure8';
export type SceneTheme = 'night' | 'dusk' | 'day' | 'neutral';
export type RigAnimationMode = 'none' | 'idle' | 'punch' | 'dash' | 'cast';
export type RigAttachBone = 'none' | 'HumanoidRootPart' | 'RightHand' | 'LeftHand' | 'Head';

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
}

export interface Particle3D {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; lifetime: number;
  rot: number;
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
  };
}
