import { Component, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Viewport3dComponent } from './features/viewport-3d/viewport-3d.component';
import { VfxStateService } from './core/state/vfx-state.service';
import { generateLuauScript } from './core/exporters/luau-exporter';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule, Viewport3dComponent],
  template: `
    <div class="flex h-screen w-screen overflow-hidden bg-[#090c12] text-slate-200">
      <main class="flex-1 h-full">
        <app-viewport-3d />
      </main>

      <aside class="w-96 h-full bg-[#0f141f] border-l border-slate-800 p-4 overflow-y-auto flex flex-col gap-4">
        <div class="flex items-center justify-between">
          <h1 class="text-sm font-bold text-white">Roblox VFX Lab 3D</h1>
          <div class="flex gap-1.5">
            <button (click)="state.undo()" class="px-2 py-1 text-xs rounded bg-slate-800 hover:bg-slate-700 border border-slate-700">Undo</button>
            <button (click)="state.requestBurst('ALL')" class="px-2.5 py-1 text-xs rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold">Emit All</button>
          </div>
        </div>

        <div class="grid grid-cols-3 gap-1.5">
          <button (click)="state.loadPreset('speedster')" class="py-1.5 text-xs rounded bg-slate-800 hover:bg-slate-700 border border-slate-700">Aura Speed</button>
          <button (click)="state.loadPreset('explosion')" class="py-1.5 text-xs rounded bg-slate-800 hover:bg-slate-700 border border-slate-700">Explosão</button>
          <button (click)="state.loadPreset('treadmill')" class="py-1.5 text-xs rounded bg-slate-800 hover:bg-slate-700 border border-slate-700">Esteira</button>
        </div>

        <section class="bg-[#131a28] border border-slate-800 rounded-lg p-3 flex flex-col gap-2">
          <div class="flex justify-between items-center">
            <span class="text-[11px] uppercase tracking-wider text-slate-400">Camadas</span>
            <button (click)="state.addLayer()" class="px-2 py-0.5 text-xs rounded bg-slate-800 hover:bg-slate-700 border border-slate-700">+ Nova</button>
          </div>
          @for (layer of state.layers(); track layer.id) {
            <div (click)="state.activeLayerId.set(layer.id)"
              class="flex items-center justify-between px-2.5 py-1.5 rounded border cursor-pointer text-xs"
              [ngClass]="state.activeLayer()?.id === layer.id ? 'bg-sky-950/60 border-sky-500' : 'bg-slate-900/60 border-slate-800'">
              <span class="truncate">{{ layer.name }}</span>
              <button (click)="$event.stopPropagation(); state.removeLayer(layer.id)" class="text-slate-400 hover:text-red-400 px-1">X</button>
            </div>
          }
        </section>

        @if (state.activeLayer(); as layer) {
          <section class="bg-[#131a28] border border-slate-800 rounded-lg p-3 flex flex-col gap-2.5 text-xs">
            <span class="text-[11px] uppercase tracking-wider text-slate-400">Inspetor: {{ layer.name }}</span>

            <label class="flex flex-col gap-1">
              <span>Rate: {{ layer.rate }}</span>
              <input type="range" min="0" max="200" [ngModel]="layer.rate" (ngModelChange)="state.updateActiveLayer({ rate: +$event })" />
            </label>

            <label class="flex flex-col gap-1">
              <span>Speed: {{ layer.speed }}</span>
              <input type="range" min="0" max="80" [ngModel]="layer.speed" (ngModelChange)="state.updateActiveLayer({ speed: +$event })" />
            </label>

            <label class="flex flex-col gap-1">
              <span>SpreadAngle: {{ layer.spreadAngle }}°</span>
              <input type="range" min="0" max="180" [ngModel]="layer.spreadAngle" (ngModelChange)="state.updateActiveLayer({ spreadAngle: +$event })" />
            </label>

            <label class="flex flex-col gap-1">
              <span>Drag: {{ layer.drag }}</span>
              <input type="range" min="0" max="12" step="0.1" [ngModel]="layer.drag" (ngModelChange)="state.updateActiveLayer({ drag: +$event })" />
            </label>

            <label class="flex flex-col gap-1">
              <span>Accel Y: {{ layer.accelY }}</span>
              <input type="range" min="-50" max="50" [ngModel]="layer.accelY" (ngModelChange)="state.updateActiveLayer({ accelY: +$event })" />
            </label>

            <div class="grid grid-cols-2 gap-2">
              <label class="flex flex-col gap-1">
                <span>Cor Inicial</span>
                <input type="color" [ngModel]="layer.color.start" (ngModelChange)="state.updateActiveLayer({ color: { ...layer.color, start: $event } })" class="w-full h-7 bg-slate-900 border border-slate-700 rounded" />
              </label>
              <label class="flex flex-col gap-1">
                <span>Cor Final</span>
                <input type="color" [ngModel]="layer.color.end" (ngModelChange)="state.updateActiveLayer({ color: { ...layer.color, end: $event } })" class="w-full h-7 bg-slate-900 border border-slate-700 rounded" />
              </label>
            </div>
          </section>
        }

        <button (click)="copyLuau()" class="mt-auto py-2 rounded bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-bold text-xs">
          {{ copied() ? 'Script Luau Copiado!' : 'Copiar Script Luau' }}
        </button>
      </aside>
    </div>
  `,
})
export class AppComponent {
  readonly copied = signal(false);

  constructor(public readonly state: VfxStateService) {}

  copyLuau(): void {
    navigator.clipboard.writeText(generateLuauScript(this.state.layers()));
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1500);
  }
}
