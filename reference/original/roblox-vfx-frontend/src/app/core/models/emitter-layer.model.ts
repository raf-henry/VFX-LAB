export interface SizeCurve {
  start: number;
  mid: number;
  end: number;
}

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
  speed: number;
  spreadAngle: number;
  drag: number;
  accelY: number;
  lifetime: number;
  squash: number;
  color: ColorSequenceConfig;
  size: SizeCurve;
  additive: boolean;
  lockedToPart: boolean;
}

export interface Particle3D {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; lifetime: number;
}
