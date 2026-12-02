import { Injectable, computed, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { EmitterLayer3D } from '../models/emitter-layer.model';

@Injectable({ providedIn: 'root' })
export class VfxStateService {
  readonly layers = signal<EmitterLayer3D[]>(this.getSpeedsterPreset());
  readonly activeLayerId = signal<string | null>(null);
  private readonly history: EmitterLayer3D[][] = [];

  readonly burst$ = new Subject<string | 'ALL'>();

  readonly activeLayer = computed(() => {
    const id = this.activeLayerId();
    return this.layers().find((l) => l.id === id) ?? this.layers()[0] ?? null;
  });

  constructor() {
    this.activeLayerId.set(this.layers()[0]?.id ?? null);
  }

  private pushHistory(): void {
    this.history.push(structuredClone(this.layers()));
    if (this.history.length > 20) this.history.shift();
  }

  undo(): void {
    const prev = this.history.pop();
    if (prev) {
      this.layers.set(prev);
      this.activeLayerId.set(prev[0]?.id ?? null);
    }
  }

  setAllLayers(newLayers: EmitterLayer3D[]): void {
    this.pushHistory();
    this.layers.set(newLayers);
    this.activeLayerId.set(newLayers[0]?.id ?? null);
  }

  updateActiveLayer(patch: Partial<EmitterLayer3D>): void {
    const id = this.activeLayer()?.id;
    if (!id) return;
    this.layers.update((list) => list.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  updateLayerByIdentifier(identifier: string, patch: Partial<EmitterLayer3D>): void {
    this.pushHistory();
    this.layers.update((list) =>
      list.map((l) => (l.id === identifier || l.name === identifier ? { ...l, ...patch } : l))
    );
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
  }

  removeLayer(id: string): void {
    if (this.layers().length <= 1) return;
    this.pushHistory();
    this.layers.update((list) => list.filter((l) => l.id !== id));
    if (this.activeLayerId() === id) this.activeLayerId.set(this.layers()[0]?.id ?? null);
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
