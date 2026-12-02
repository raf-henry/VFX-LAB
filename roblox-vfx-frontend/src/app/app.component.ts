import { Component, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Viewport3dComponent } from './features/viewport-3d/viewport-3d.component';
import { VfxStateService } from './core/state/vfx-state.service';
import { generateLuauScript } from './core/exporters/luau-exporter';
import { generateRbxmxXml } from './core/exporters/rbxmx-exporter';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule, Viewport3dComponent],
  template: `
    <div class="flex h-screen w-screen overflow-hidden bg-[#090c12] text-slate-200">
      <main class="flex-1 h-full">
        <app-viewport-3d />
      </main>

      <aside class="w-96 h-full bg-[#0f141f] border-l border-slate-800 p-4 overflow-y-auto flex flex-col gap-3.5">
        <div class="flex items-center justify-between gap-2">
          <h1 class="text-sm font-bold text-white truncate">Roblox VFX Lab 3D</h1>
          <div class="flex gap-1.5 shrink-0">
            <button (click)="state.undo()" [disabled]="!state.canUndo()"
              class="px-2 py-1 text-xs rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-700">
              Undo
            </button>
            <button (click)="state.redo()" [disabled]="!state.canRedo()"
              class="px-2 py-1 text-xs rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-700">
              Redo
            </button>
            <button (click)="state.requestBurst('ALL')"
              class="px-2.5 py-1 text-xs rounded bg-blue-600 hover:bg-blue-500 text-white font-semibold">
              Emit All
            </button>
          </div>
        </div>

        <div class="grid grid-cols-3 gap-1.5">
          <button (click)="state.loadPreset('speedster')" class="py-1.5 text-xs rounded bg-slate-800 hover:bg-slate-700 border border-slate-700">Aura Speed</button>
          <button (click)="state.loadPreset('explosion')" class="py-1.5 text-xs rounded bg-slate-800 hover:bg-slate-700 border border-slate-700">Explosão</button>
          <button (click)="state.loadPreset('treadmill')" class="py-1.5 text-xs rounded bg-slate-800 hover:bg-slate-700 border border-slate-700">Esteira</button>
        </div>

        <section class="bg-[#131a28] border border-slate-800 rounded-lg p-3 flex flex-col gap-2">
          <div class="flex justify-between items-center">
            <span class="text-[11px] uppercase tracking-wider text-slate-400">Camadas ({{ state.layers().length }})</span>
            <button (click)="state.addLayer()" class="px-2 py-0.5 text-xs rounded bg-slate-800 hover:bg-slate-700 border border-slate-700">+ Nova</button>
          </div>
          @for (layer of state.layers(); track layer.id) {
            <div (click)="state.activeLayerId.set(layer.id)"
              class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border cursor-pointer text-xs"
              [ngClass]="state.activeLayerId() === layer.id ? 'bg-sky-950/60 border-sky-500' : 'bg-slate-900/60 border-slate-800'">
              <span class="truncate" [class.opacity-45]="!layer.visible">{{ layer.name }}</span>
              <div class="flex items-center gap-1 shrink-0">
                <button (click)="$event.stopPropagation(); state.toggleLayerVisibility(layer.id)"
                  class="px-1.5 py-0.5 text-[10px] rounded border"
                  [ngClass]="layer.visible ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300' : 'bg-slate-800 border-slate-700 text-slate-400'">
                  {{ layer.visible ? 'ON' : 'OFF' }}
                </button>
                <button (click)="$event.stopPropagation(); state.removeLayer(layer.id)"
                  class="text-slate-400 hover:text-red-400 px-1" title="Remover camada">X</button>
              </div>
            </div>
          }
        </section>

        @if (state.activeLayer(); as layer) {
          <section class="bg-[#131a28] border border-slate-800 rounded-lg p-3 flex flex-col gap-2.5 text-xs">
            <span class="text-[11px] uppercase tracking-wider text-slate-400">Inspetor</span>

            <label class="flex flex-col gap-1">
              <span class="text-slate-400">Nome da Camada</span>
              <input type="text" maxlength="50" [ngModel]="layer.name"
                (ngModelChange)="state.updateActiveLayer({ name: $event })"
                class="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-100 focus:outline-none focus:border-sky-500" />
            </label>

            <div class="grid grid-cols-2 gap-2">
              <label class="flex flex-col gap-1">
                <span>Rate: {{ layer.rate }}</span>
                <input type="range" min="0" max="200" [ngModel]="layer.rate" (ngModelChange)="state.updateActiveLayer({ rate: +$event })" />
              </label>
              <label class="flex flex-col gap-1">
                <span>Burst: {{ layer.burst }}</span>
                <input type="range" min="1" max="120" [ngModel]="layer.burst" (ngModelChange)="state.updateActiveLayer({ burst: +$event })" />
              </label>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <label class="flex flex-col gap-1">
                <span>Speed: {{ layer.speed }}</span>
                <input type="range" min="0" max="80" [ngModel]="layer.speed" (ngModelChange)="state.updateActiveLayer({ speed: +$event })" />
              </label>
              <label class="flex flex-col gap-1">
                <span>Spread: {{ layer.spreadAngle }}°</span>
                <input type="range" min="0" max="180" [ngModel]="layer.spreadAngle" (ngModelChange)="state.updateActiveLayer({ spreadAngle: +$event })" />
              </label>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <label class="flex flex-col gap-1">
                <span>Drag: {{ layer.drag }}</span>
                <input type="range" min="0" max="12" step="0.1" [ngModel]="layer.drag" (ngModelChange)="state.updateActiveLayer({ drag: +$event })" />
              </label>
              <label class="flex flex-col gap-1">
                <span>Accel Y: {{ layer.accelY }}</span>
                <input type="range" min="-50" max="50" [ngModel]="layer.accelY" (ngModelChange)="state.updateActiveLayer({ accelY: +$event })" />
              </label>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <label class="flex flex-col gap-1">
                <span>Lifetime: {{ layer.lifetime }}s</span>
                <input type="range" min="0.15" max="5" step="0.05" [ngModel]="layer.lifetime" (ngModelChange)="state.updateActiveLayer({ lifetime: +$event })" />
              </label>
              <label class="flex flex-col gap-1">
                <span>Squash: {{ layer.squash }}</span>
                <input type="range" min="-1.5" max="2.5" step="0.05" [ngModel]="layer.squash" (ngModelChange)="state.updateActiveLayer({ squash: +$event })" />
              </label>
            </div>

            <div class="border-t border-slate-800 pt-2 flex flex-col gap-1.5">
              <span class="text-[11px] uppercase tracking-wider text-slate-400">Tamanho (SizeSequence)</span>
              <div class="grid grid-cols-3 gap-2">
                <label class="flex flex-col gap-1">
                  <span>Início: {{ layer.size.start }}</span>
                  <input type="range" min="0" max="8" step="0.1" [ngModel]="layer.size.start"
                    (ngModelChange)="state.updateActiveLayer({ size: { start: +$event, mid: layer.size.mid, end: layer.size.end } })" />
                </label>
                <label class="flex flex-col gap-1">
                  <span>Meio: {{ layer.size.mid }}</span>
                  <input type="range" min="0" max="8" step="0.1" [ngModel]="layer.size.mid"
                    (ngModelChange)="state.updateActiveLayer({ size: { start: layer.size.start, mid: +$event, end: layer.size.end } })" />
                </label>
                <label class="flex flex-col gap-1">
                  <span>Fim: {{ layer.size.end }}</span>
                  <input type="range" min="0" max="8" step="0.1" [ngModel]="layer.size.end"
                    (ngModelChange)="state.updateActiveLayer({ size: { start: layer.size.start, mid: layer.size.mid, end: +$event } })" />
                </label>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <label class="flex flex-col gap-1">
                <span>Cor Inicial</span>
                <input type="color" [ngModel]="layer.color.start"
                  (ngModelChange)="state.updateActiveLayer({ color: { start: $event, end: layer.color.end } })"
                  class="w-full h-7 bg-slate-900 border border-slate-700 rounded" />
              </label>
              <label class="flex flex-col gap-1">
                <span>Cor Final</span>
                <input type="color" [ngModel]="layer.color.end"
                  (ngModelChange)="state.updateActiveLayer({ color: { start: layer.color.start, end: $event } })"
                  class="w-full h-7 bg-slate-900 border border-slate-700 rounded" />
              </label>
            </div>

            <div class="grid grid-cols-2 gap-2 pt-1">
              <label class="flex items-center gap-2 cursor-pointer select-none">
                <input type="checkbox" [ngModel]="layer.additive" (ngModelChange)="state.updateActiveLayer({ additive: !!$event })" />
                <span>Additive (Glow)</span>
              </label>
              <label class="flex items-center gap-2 cursor-pointer select-none">
                <input type="checkbox" [ngModel]="layer.lockedToPart" (ngModelChange)="state.updateActiveLayer({ lockedToPart: !!$event })" />
                <span>LockedToPart</span>
              </label>
            </div>
          </section>
        }

        <div class="mt-auto grid grid-cols-2 gap-2">
          <button (click)="copyLuau()" class="py-2 rounded bg-emerald-500 hover:bg-emerald-400 text-emerald-950 font-bold text-xs">
            {{ copied() ? 'Luau Copiado!' : 'Copiar Luau' }}
          </button>
          <button (click)="downloadRbxmx()" class="py-2 rounded bg-sky-500 hover:bg-sky-400 text-sky-950 font-bold text-xs">
            {{ downloaded() ? 'Salvo (.rbxmx)!' : 'Baixar .rbxmx' }}
          </button>
        </div>
      </aside>
    </div>
  `,
})
export class AppComponent {
  readonly copied = signal(false);
  readonly downloaded = signal(false);

  constructor(public readonly state: VfxStateService) {}

  copyLuau(): void {
    navigator.clipboard.writeText(generateLuauScript(this.state.layers()));
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1500);
  }

  downloadRbxmx(): void {
    try {
      const xml = generateRbxmxXml('VFX_Lab_Export', this.state.layers());
      const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'VFX_Lab_Export.rbxmx';
      a.click();
      URL.revokeObjectURL(url);
      this.downloaded.set(true);
      setTimeout(() => this.downloaded.set(false), 1500);
    } catch (err) {
      console.error('Erro ao gerar .rbxmx:', err);
    }
  }
}
