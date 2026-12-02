import { Injectable, computed, effect, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { EmitterLayer3D } from '../models/emitter-layer.model';

const STORAGE_KEY = 'roblox-vfx-lab:state:v1';
const MAX_HISTORY = 30;
const EDIT_HISTORY_DEBOUNCE_MS = 450;

@Injectable({ providedIn: 'root' })
export class VfxStateService {
  readonly layers = signal<EmitterLayer3D[]>(this.loadInitialLayers());
  readonly activeLayerId = signal<string | null>(null);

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
          return parsed as EmitterLayer3D[];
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

  setAllLayers(newLayers: EmitterLayer3D[]): void {
    this.pushHistory();
    this.layers.set(newLayers);
    this.activeLayerId.set(newLayers[0]?.id ?? null);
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
    const newLayer: EmitterLayer3D = {
      id: crypto.randomUUID(),
      name: `Emissor_${this.layers().length + 1}`,
      visible: true,
      rate: 30,
      burst: 25,
      speed: 14,
      spreadAngle: 35,
      drag: 2.0,
      accelY: 4,
      lifetime: 1.0,
      squash: 0.8,
      color: { start: '#38bdf8', end: '#a855f7' },
      size: { start: 0.5, mid: 1.2, end: 0 },
      additive: true,
      lockedToPart: false,
    };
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

  requestBurst(layerId: string | 'ALL' = 'ALL'): void {
    this.burst$.next(layerId);
  }

  loadPreset(name: 'speedster' | 'explosion' | 'treadmill'): void {
    if (name === 'speedster') this.setAllLayers(this.getSpeedsterPreset());
    else if (name === 'explosion') {
      this.setAllLayers([
        { id: crypto.randomUUID(), name: 'FlashImpacto', visible: true, rate: 0, burst: 8, speed: 4, spreadAngle: 180, drag: 6, accelY: 0, lifetime: 0.35, squash: 0, color: { start: '#ffffff', end: '#f59e0b' }, size: { start: 1.5, mid: 4.5, end: 0 }, additive: true, lockedToPart: false },
        { id: crypto.randomUUID(), name: 'FaiscasDrag', visible: true, rate: 0, burst: 55, speed: 32, spreadAngle: 180, drag: 5.5, accelY: -12, lifetime: 0.9, squash: 1.6, color: { start: '#fef08a', end: '#ef4444' }, size: { start: 0.8, mid: 0.5, end: 0 }, additive: true, lockedToPart: false },
      ]);
      this.requestBurst('ALL');
    } else {
      this.setAllLayers([
        { id: crypto.randomUUID(), name: 'FaiscasAtrito', visible: true, rate: 60, burst: 30, speed: 18, spreadAngle: 35, drag: 1.8, accelY: -14, lifetime: 0.7, squash: 1.4, color: { start: '#ffffff', end: '#06b6d4' }, size: { start: 0.6, mid: 0.4, end: 0 }, additive: true, lockedToPart: false },
      ]);
    }
  }

  private getSpeedsterPreset(): EmitterLayer3D[] {
    return [
      { id: crypto.randomUUID(), name: 'NucleoEnergia', visible: true, rate: 28, burst: 15, speed: 3, spreadAngle: 180, drag: 3.0, accelY: 2, lifetime: 0.9, squash: 0, color: { start: '#e0f2fe', end: '#0284c7' }, size: { start: 0.5, mid: 2.0, end: 0 }, additive: true, lockedToPart: true },
      { id: crypto.randomUUID(), name: 'RaiosVelocidade', visible: true, rate: 55, burst: 30, speed: 16, spreadAngle: 30, drag: 1.4, accelY: 12, lifetime: 0.8, squash: 1.6, color: { start: '#38bdf8', end: '#a855f7' }, size: { start: 0.7, mid: 0.5, end: 0 }, additive: true, lockedToPart: false },
    ];
  }
}
