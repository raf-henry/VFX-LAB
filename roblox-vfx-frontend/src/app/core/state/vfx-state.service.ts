import { Injectable, computed, effect, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { EmitterLayer3D, UserAnnotation, normalizeLayer } from '../models/emitter-layer.model';

const STORAGE_KEY = 'roblox-vfx-lab:state:v1';
const MAX_HISTORY = 30;
const EDIT_HISTORY_DEBOUNCE_MS = 450;

@Injectable({ providedIn: 'root' })
export class VfxStateService {
  readonly layers = signal<EmitterLayer3D[]>(this.loadInitialLayers());
  readonly activeLayerId = signal<string | null>(null);
  readonly annotations = signal<UserAnnotation[]>([]);
  readonly customTextures = signal<string[]>([]);

  private readonly undoStack = signal<EmitterLayer3D[][]>([]);
  private readonly redoStack = signal<EmitterLayer3D[][]>([]);
  private lastEditSnapshotAt = 0;

  readonly canUndo = computed(() => this.undoStack().length > 0);
  readonly canRedo = computed(() => this.redoStack().length > 0);

  readonly burst$ = new Subject<string | 'ALL'>();

  readonly activeLayer = computed(() => {
    const id = this.activeLayerId();
    return this.layers().find((l) => l.id === id) ?? this.layers()[0] ?? null;
  });

  constructor() {
    this.activeLayerId.set(this.layers()[0]?.id ?? null);

    effect(() => {
      const current = this.layers();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
      } catch {
        // Ignore storage quota or private mode failures
      }
    });
  }

  private loadInitialLayers(): EmitterLayer3D[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0 && parsed[0]?.id && parsed[0]?.color && parsed[0]?.size) {
          return parsed.map((item) => normalizeLayer(item));
        }
      }
    } catch {
      // Fallback to default preset
    }
    return this.getSpeedsterPreset();
  }

  private pushHistory(): void {
    const snapshot = structuredClone(this.layers());
    this.undoStack.update((stack) => {
      const next = [...stack, snapshot];
      return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
    });
    this.redoStack.set([]);
  }

  undo(): void {
    const stack = this.undoStack();
    if (stack.length === 0) return;
    const prev = stack[stack.length - 1];
    this.undoStack.set(stack.slice(0, -1));
    this.redoStack.update((r) => [...r, structuredClone(this.layers())]);
    this.layers.set(prev);
    this.ensureActiveLayer(prev);
    this.lastEditSnapshotAt = 0;
  }

  redo(): void {
    const stack = this.redoStack();
    if (stack.length === 0) return;
    const next = stack[stack.length - 1];
    this.redoStack.set(stack.slice(0, -1));
    this.undoStack.update((u) => [...u, structuredClone(this.layers())]);
    this.layers.set(next);
    this.ensureActiveLayer(next);
    this.lastEditSnapshotAt = 0;
  }

  private ensureActiveLayer(list: EmitterLayer3D[]): void {
    const currentId = this.activeLayerId();
    if (!currentId || !list.some((l) => l.id === currentId)) {
      this.activeLayerId.set(list[0]?.id ?? null);
    }
  }

  setAllLayers(newLayers: Partial<EmitterLayer3D>[]): void {
    this.pushHistory();
    const normalized = newLayers.map((l, idx) =>
      normalizeLayer({ ...l, id: l.id || crypto.randomUUID(), name: l.name || `Emissor_${idx + 1}` })
    );
    this.layers.set(normalized);
    this.activeLayerId.set(normalized[0]?.id ?? null);
    this.lastEditSnapshotAt = 0;
  }

  updateActiveLayer(patch: Partial<EmitterLayer3D>): void {
    const id = this.activeLayer()?.id;
    if (!id) return;
    const now = Date.now();
    if (now - this.lastEditSnapshotAt > EDIT_HISTORY_DEBOUNCE_MS) {
      this.pushHistory();
    }
    this.lastEditSnapshotAt = now;
    this.layers.update((list) => list.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  toggleLayerVisibility(id: string): void {
    this.pushHistory();
    this.layers.update((list) =>
      list.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l))
    );
    this.lastEditSnapshotAt = 0;
  }

  updateLayerByIdentifier(identifier: string, patch: Partial<EmitterLayer3D>): void {
    this.pushHistory();
    this.layers.update((list) =>
      list.map((l) => (l.id === identifier || l.name === identifier ? { ...l, ...patch } : l))
    );
    this.lastEditSnapshotAt = 0;
  }

  addLayer(): void {
    this.pushHistory();
    const newLayer = normalizeLayer({
      id: crypto.randomUUID(),
      name: `Emissor_${this.layers().length + 1}`,
      rate: 30,
      burst: 25,
      speed: 14,
      spreadAngle: 35,
      drag: 2.0,
      accelY: 4,
      lifetime: 1.0,
      squash: 0.8,
      texturePreset: 'glow',
      color: { start: '#38bdf8', end: '#a855f7' },
      size: { start: 0.5, mid: 1.2, end: 0 },
      transparency: { start: 0, mid: 0.25, end: 1 },
    });
    this.layers.update((list) => [...list, newLayer]);
    this.activeLayerId.set(newLayer.id);
    this.lastEditSnapshotAt = 0;
  }

  removeLayer(id: string): void {
    if (this.layers().length <= 1) return;
    this.pushHistory();
    this.layers.update((list) => list.filter((l) => l.id !== id));
    if (this.activeLayerId() === id) this.activeLayerId.set(this.layers()[0]?.id ?? null);
    this.lastEditSnapshotAt = 0;
  }

  duplicateLayer(id: string): void {
    const src = this.layers().find((l) => l.id === id);
    if (!src) return;
    this.pushHistory();
    const copy: EmitterLayer3D = {
      ...structuredClone(src),
      id: crypto.randomUUID(),
      name: `${src.name}_Copy`,
    };
    this.layers.update((list) => [...list, copy]);
    this.activeLayerId.set(copy.id);
    this.lastEditSnapshotAt = 0;
  }

  addAnnotation(xPct: number, yPct: number, note: string, simTime: number): void {
    const pin: UserAnnotation = {
      id: crypto.randomUUID(),
      xPct: Number(xPct.toFixed(1)),
      yPct: Number(yPct.toFixed(1)),
      note: note.trim(),
      simTime,
      createdAt: new Date().toISOString(),
    };
    this.annotations.update((list) => [...list, pin]);
  }

  removeAnnotation(id: string): void {
    this.annotations.update((list) => list.filter((a) => a.id !== id));
  }

  clearAnnotations(): void {
    this.annotations.set([]);
  }

  registerCustomTextureName(key: string): void {
    this.customTextures.update((list) => (list.includes(key) ? list : [...list, key]));
  }

  requestBurst(layerId: string | 'ALL' = 'ALL'): void {
    this.burst$.next(layerId);
  }

  loadPreset(name: 'speedster' | 'explosion' | 'treadmill'): void {
    if (name === 'speedster') this.setAllLayers(this.getSpeedsterPreset());
    else if (name === 'explosion') {
      this.setAllLayers([
        normalizeLayer({ id: crypto.randomUUID(), name: 'OndaChoque', rate: 0, burst: 3, emitDelay: 0.04, speed: 0.5, spreadAngle: 180, drag: 4, accelY: 0, lifetime: 0.45, squash: 0, texturePreset: 'ring', textureId: 'lib:sypho_rings_ring_cel_00', color: { start: '#ffffff', end: '#f97316' }, size: { start: 0.5, mid: 4.8, end: 6.5 }, transparency: { start: 0, mid: 0.4, end: 1 }, additive: true }),
        normalizeLayer({ id: crypto.randomUUID(), name: 'FaiscasDrag', rate: 0, burst: 55, emitDelay: 0, speed: 32, spreadAngle: 180, drag: 5.5, accelY: -12, lifetime: 0.9, squash: 1.6, texturePreset: 'spark', textureId: 'lib:kenney_spark_01', color: { start: '#fef08a', end: '#ef4444' }, size: { start: 0.8, mid: 0.5, end: 0 }, transparency: { start: 0, mid: 0.15, end: 1 }, additive: true }),
        normalizeLayer({ id: crypto.randomUUID(), name: 'FumacaImpacto', rate: 0, burst: 18, emitDelay: 0.12, speed: 8, spreadAngle: 180, drag: 3.5, accelY: 3, lifetime: 1.5, squash: 0, rotation: 360, rotSpeed: 45, texturePreset: 'smoke', textureId: 'lib:kenney_smoke_04', shape: 'sphere', shapeRadius: 0.8, color: { start: '#475569', end: '#0f172a' }, size: { start: 1.2, mid: 3.2, end: 4.5 }, transparency: { start: 0.25, mid: 0.55, end: 1 }, additive: false }),
      ]);
      this.requestBurst('ALL');
    } else {
      this.setAllLayers([
        normalizeLayer({ id: crypto.randomUUID(), name: 'FaiscasAtrito', rate: 60, burst: 30, speed: 18, spreadAngle: 35, drag: 1.8, accelY: -14, lifetime: 0.7, squash: 1.4, texturePreset: 'spark', textureId: 'lib:kenney_spark_04', shape: 'disc', shapeRadius: 1.2, color: { start: '#ffffff', end: '#06b6d4' }, size: { start: 0.6, mid: 0.4, end: 0 }, transparency: { start: 0, mid: 0.2, end: 1 }, additive: true }),
      ]);
    }
  }

  private getSpeedsterPreset(): EmitterLayer3D[] {
    return [
      normalizeLayer({ id: crypto.randomUUID(), name: 'NucleoEnergia', rate: 28, burst: 15, speed: 3, spreadAngle: 180, drag: 3.0, accelY: 2, lifetime: 0.9, squash: 0, rotation: 360, rotSpeed: 60, texturePreset: 'glow', textureId: 'lib:kenney_light_01', shape: 'sphere', shapeRadius: 0.8, color: { start: '#e0f2fe', end: '#0284c7' }, size: { start: 0.5, mid: 2.0, end: 0 }, transparency: { start: 0, mid: 0.25, end: 1 }, additive: true, lockedToPart: true }),
      normalizeLayer({ id: crypto.randomUUID(), name: 'RaiosVelocidade', rate: 55, burst: 30, speed: 16, spreadAngle: 30, drag: 1.4, accelY: 12, lifetime: 0.8, squash: 1.6, texturePreset: 'spark', textureId: 'lib:sypho_elements_bolt_cel_00', color: { start: '#38bdf8', end: '#a855f7' }, size: { start: 0.7, mid: 0.5, end: 0 }, transparency: { start: 0, mid: 0.2, end: 1 }, additive: true, lockedToPart: false }),
    ];
  }
}
