import { Component, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Viewport3dComponent } from './features/viewport-3d/viewport-3d.component';
import { VfxStateService } from './core/state/vfx-state.service';
import { LibraryAsset, textureRefOf, VfxAssetLibraryService } from './core/state/vfx-asset-library.service';
import { Curve3Point, EmissionShape, TexturePreset } from './core/models/emitter-layer.model';
import { generateLuauScript } from './core/exporters/luau-exporter';
import { generateRbxmx } from './core/exporters/rbxmx-exporter';
import { isRobloxAssetTexture, parseRobloxAssetId, resolveRobloxImageUrl } from './core/engine/roblox-thumbnails';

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
                <button (click)="$event.stopPropagation(); state.duplicateLayer(layer.id)"
                  class="px-1.5 py-0.5 text-[10px] rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300"
                  title="Duplicar camada">
                  Dup
                </button>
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

            <!-- Textura & Biblioteca Kenney + SyphoDev + Gemini -->
            <div class="flex flex-col gap-1.5 border-t border-slate-800 pt-2">
              <div class="flex items-center justify-between">
                <span class="text-[11px] uppercase tracking-wider text-slate-400">Biblioteca de Assets ({{ library.assets().length }})</span>
                <button (click)="showLibraryPicker.set(!showLibraryPicker())"
                  class="px-2 py-0.5 text-[10px] rounded bg-sky-900/70 hover:bg-sky-800 border border-sky-600 text-sky-200">
                  {{ showLibraryPicker() ? 'Fechar Galeria' : 'Abrir Galeria' }}
                </button>
              </div>

              @if (showLibraryPicker()) {
                <div class="bg-slate-950/90 border border-slate-800 rounded p-2 flex flex-col gap-1.5">
                  <div class="flex gap-1">
                    <input type="text" placeholder="Buscar asset..." [ngModel]="libSearch()" (ngModelChange)="libSearch.set($event)"
                      class="flex-1 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-200" />
                    <select [ngModel]="libCategory()" (ngModelChange)="libCategory.set($event)"
                      class="px-1.5 py-1 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-200">
                      @for (cat of library.categories(); track cat) {
                        <option [value]="cat">{{ cat }}</option>
                      }
                    </select>
                  </div>
                  <div class="grid grid-cols-4 gap-1 max-h-44 overflow-y-auto pr-0.5">
                    @for (asset of filteredAssets(); track asset.id) {
                      <div class="relative group">
                        <button (click)="applyLibraryAsset(asset)"
                          [title]="asset.name + ' (' + asset.pack + ')' + (asset.flipbook ? ' · flipbook ' + asset.flipbook.layout : '')"
                          class="w-full flex flex-col items-center p-1 rounded border transition-colors"
                          [ngClass]="layer.textureId === textureRefOf(asset) ? 'bg-sky-950 border-sky-400' : 'bg-slate-900/90 border-slate-800 hover:border-slate-600'">
                          @if (asset.url) {
                            <img [src]="asset.url" [alt]="asset.name" class="w-10 h-10 object-contain" loading="lazy" />
                          } @else {
                            <span class="w-10 h-10 flex items-center justify-center text-[9px] text-slate-500">…</span>
                          }
                          <span class="text-[9px] truncate w-full text-center"
                            [ngClass]="asset.pack === 'roblox' ? 'text-emerald-300' : 'text-slate-400'">{{ asset.flipbook ? '▶ ' : '' }}{{ asset.pack === 'roblox' ? asset.name : asset.id.replace('kenney_', '').replace('sypho_', '').replace('gemini_', '').replace('user_', '') }}</span>
                        </button>
                        @if (asset.pack === 'roblox') {
                          <button (click)="library.removeRobloxAsset(asset.id)" title="Remover da galeria"
                            class="absolute top-0 right-0 hidden group-hover:flex w-4 h-4 items-center justify-center rounded-bl bg-rose-700 hover:bg-rose-600 text-[10px] text-white">×</button>
                        }
                      </div>
                    }
                  </div>
                </div>
              }

              <div class="grid grid-cols-3 gap-1">
                @for (tex of texturePresets; track tex.id) {
                  <button (click)="state.updateActiveLayer({ texturePreset: tex.id, textureId: '' })"
                    class="py-1 rounded border text-[11px]"
                    [ngClass]="!layer.textureId && layer.texturePreset === tex.id ? 'bg-sky-600 border-sky-400 text-white font-semibold' : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'">
                    {{ tex.label }}
                  </button>
                }
              </div>

              <input type="text" placeholder="lib:<id> ou rbxassetid://..." [ngModel]="layer.textureId"
                (ngModelChange)="state.updateActiveLayer({ textureId: ($event || '').trim() })"
                class="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[11px] text-slate-200 placeholder-slate-500 focus:outline-none focus:border-sky-500" />
              @if (isRobloxTexture(layer.textureId)) {
                <ng-container *ngTemplateOutlet="robloxStatus; context: { $implicit: robloxPreview(layer.textureId), note: 'aplicado nas partículas (prévia de até 420 px)' }" />
                @if (library.isInGallery(layer.textureId)) {
                  <span class="text-[10px] text-slate-400">Já está na galeria (pack roblox).</span>
                } @else if (robloxPreview(layer.textureId).startsWith('http')) {
                  <div class="flex flex-col gap-1 bg-emerald-950/40 border border-emerald-800/60 rounded p-1.5">
                    <span class="text-[10px] text-emerald-300">Adicionar à galeria</span>
                    <input type="text" placeholder="Nome (ex.: Faíscas verdes)" [ngModel]="galleryName()" (ngModelChange)="galleryName.set($event)"
                      class="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-[11px] text-slate-100" />
                    <div class="flex gap-1">
                      <select [ngModel]="galleryCategory()" (ngModelChange)="galleryCategory.set($event)"
                        class="flex-1 px-1 py-0.5 rounded bg-slate-950 border border-slate-700 text-[11px] text-slate-200">
                        @for (cat of galleryCategories(); track cat) {
                          <option [value]="cat">{{ cat }}</option>
                        }
                      </select>
                      <button (click)="addCurrentToGallery()"
                        class="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-[11px] font-semibold text-emerald-950">Adicionar</button>
                    </div>
                    <span class="text-[9px] text-slate-500">
                      Salva no navegador com o flipbook atual da camada ({{ layer.flipbookLayout === 'none' ? 'sem flipbook' : layer.flipbookLayout + ' · ' + layer.flipbookMode }}).
                    </span>
                  </div>
                }
              }

              @if (library.getByTextureId(layer.textureId); as selectedAsset) {
                <label class="flex flex-col gap-0.5 bg-slate-900/70 border border-slate-800 rounded p-1.5">
                  <span class="text-[10px] text-sky-300">Roblox AssetId p/ {{ selectedAsset.id }} (exportação):</span>
                  <input type="text" placeholder="rbxassetid://123456789" [ngModel]="selectedAsset.robloxAssetId"
                    (ngModelChange)="library.setRobloxAssetId(selectedAsset.id, $event)"
                    class="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-[11px] text-slate-100" />
                  @if (selectedAsset.robloxAssetId) {
                    @if (isValidRobloxId(selectedAsset.robloxAssetId)) {
                      <ng-container *ngTemplateOutlet="robloxStatus; context: { $implicit: robloxPreview(selectedAsset.robloxAssetId), note: 'salvo: usado ao exportar (botão e MCP)' }" />
                    } @else {
                      <span class="text-[10px] text-amber-300">Formato inválido. Use rbxassetid://123456789 ou só o número.</span>
                    }
                  }
                </label>
              }

              <ng-template #robloxStatus let-status let-note="note">
                @if (status === 'loading') {
                  <span class="text-[10px] text-slate-400">Buscando o asset no Roblox…</span>
                } @else if (status === 'error') {
                  <span class="text-[10px] leading-snug text-amber-300">
                    Não carregou. Confira se o ID é de um asset do tipo Image (não Decal) e se o <code>npm start</code> foi reiniciado depois da atualização (o proxy /rbx-thumbnails precisa dele).
                  </span>
                } @else {
                  <span class="flex items-center gap-1.5 text-[10px] text-emerald-300">
                    <img [src]="status" alt="" class="w-7 h-7 object-contain rounded bg-slate-950 border border-slate-700" />
                    ✓ Asset do Roblox: {{ note }}
                  </span>
                }
              </ng-template>
            </div>

            <!-- Emissão & Forma -->
            <div class="flex flex-col gap-1.5 border-t border-slate-800 pt-2">
              <span class="text-[11px] uppercase tracking-wider text-slate-400">Forma de Emissão</span>
              <div class="grid grid-cols-5 gap-1">
                @for (sh of emissionShapes; track sh.id) {
                  <button (click)="state.updateActiveLayer({ shape: sh.id })"
                    class="py-1 rounded border text-[10px]"
                    [ngClass]="layer.shape === sh.id ? 'bg-indigo-600 border-indigo-400 text-white font-semibold' : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'">
                    {{ sh.label }}
                  </button>
                }
              </div>
              @if (layer.shape !== 'point') {
                <label class="flex flex-col gap-1">
                  <span>Raio da Forma: {{ layer.shapeRadius }} studs</span>
                  <input type="range" min="0.2" max="8" step="0.1" [ngModel]="layer.shapeRadius"
                    (ngModelChange)="state.updateActiveLayer({ shapeRadius: +$event })" />
                </label>
              }
            </div>

            <!-- Física -->
            <div class="grid grid-cols-2 gap-2 border-t border-slate-800 pt-2">
              <label class="flex flex-col gap-1">
                <span>Rate: {{ layer.rate }}</span>
                <input type="range" min="0" max="200" [ngModel]="layer.rate" (ngModelChange)="state.updateActiveLayer({ rate: +$event })" />
              </label>
              <label class="flex flex-col gap-1">
                <span>Burst: {{ layer.burst }}</span>
                <input type="range" min="1" max="120" [ngModel]="layer.burst" (ngModelChange)="state.updateActiveLayer({ burst: +$event })" />
              </label>
              <label class="flex flex-col gap-1 col-span-2">
                <span>EmitDelay (Fase do Burst): {{ layer.emitDelay }}s</span>
                <input type="range" min="0" max="3" step="0.02" [ngModel]="layer.emitDelay" (ngModelChange)="state.updateActiveLayer({ emitDelay: +$event })" />
              </label>
              <label class="flex flex-col gap-1">
                <span>Speed: {{ layer.speed }}</span>
                <input type="range" min="0" max="80" [ngModel]="layer.speed" (ngModelChange)="state.updateActiveLayer({ speed: +$event })" />
              </label>
              <label class="flex flex-col gap-1">
                <span>Spread: {{ layer.spreadAngle }}°</span>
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
              <label class="flex flex-col gap-1">
                <span>Lifetime: {{ layer.lifetime }}s</span>
                <input type="range" min="0.15" max="5" step="0.05" [ngModel]="layer.lifetime" (ngModelChange)="state.updateActiveLayer({ lifetime: +$event })" />
              </label>
              <label class="flex flex-col gap-1">
                <span>Squash: {{ layer.squash }}</span>
                <input type="range" min="-1.5" max="2.5" step="0.05" [ngModel]="layer.squash" (ngModelChange)="state.updateActiveLayer({ squash: +$event })" />
              </label>
              <label class="flex flex-col gap-1">
                <span>Rotation: 0..{{ layer.rotation }}°</span>
                <input type="range" min="0" max="360" step="5" [ngModel]="layer.rotation" (ngModelChange)="state.updateActiveLayer({ rotation: +$event })" />
              </label>
              <label class="flex flex-col gap-1">
                <span>RotSpeed: {{ layer.rotSpeed }}°/s</span>
                <input type="range" min="-360" max="360" step="5" [ngModel]="layer.rotSpeed" (ngModelChange)="state.updateActiveLayer({ rotSpeed: +$event })" />
              </label>
            </div>

            <!-- Curva de Tamanho -->
            <div class="border-t border-slate-800 pt-2 flex flex-col gap-1.5">
              <div class="flex items-center justify-between">
                <span class="text-[11px] uppercase tracking-wider text-slate-400">SizeSequence</span>
                <span class="text-[10px] font-mono text-sky-400">{{ layer.size.start }} → {{ layer.size.mid }} → {{ layer.size.end }}</span>
              </div>
              <svg viewBox="0 0 100 32" class="w-full h-9 rounded bg-slate-950/90 border border-slate-800">
                <polyline fill="none" stroke="#38bdf8" stroke-width="2" [attr.points]="curvePoints(layer.size, 8, false)" />
              </svg>
              <div class="grid grid-cols-3 gap-2">
                <label class="flex flex-col gap-0.5">
                  <span class="text-[10px] text-slate-400">Início</span>
                  <input type="range" min="0" max="8" step="0.1" [ngModel]="layer.size.start"
                    (ngModelChange)="state.updateActiveLayer({ size: { start: +$event, mid: layer.size.mid, end: layer.size.end } })" />
                </label>
                <label class="flex flex-col gap-0.5">
                  <span class="text-[10px] text-slate-400">Meio</span>
                  <input type="range" min="0" max="8" step="0.1" [ngModel]="layer.size.mid"
                    (ngModelChange)="state.updateActiveLayer({ size: { start: layer.size.start, mid: +$event, end: layer.size.end } })" />
                </label>
                <label class="flex flex-col gap-0.5">
                  <span class="text-[10px] text-slate-400">Fim</span>
                  <input type="range" min="0" max="8" step="0.1" [ngModel]="layer.size.end"
                    (ngModelChange)="state.updateActiveLayer({ size: { start: layer.size.start, mid: layer.size.mid, end: +$event } })" />
                </label>
              </div>
            </div>

            <!-- Curva de Transparência -->
            <div class="border-t border-slate-800 pt-2 flex flex-col gap-1.5">
              <div class="flex items-center justify-between">
                <span class="text-[11px] uppercase tracking-wider text-slate-400">Transparency (0=Visível, 1=Invisível)</span>
              </div>
              <svg viewBox="0 0 100 32" class="w-full h-9 rounded bg-slate-950/90 border border-slate-800">
                <polyline fill="none" stroke="#a855f7" stroke-width="2" [attr.points]="curvePoints(layer.transparency, 1, true)" />
              </svg>
              <div class="grid grid-cols-3 gap-2">
                <label class="flex flex-col gap-0.5">
                  <span class="text-[10px] text-slate-400">Início: {{ layer.transparency.start }}</span>
                  <input type="range" min="0" max="1" step="0.05" [ngModel]="layer.transparency.start"
                    (ngModelChange)="state.updateActiveLayer({ transparency: { start: +$event, mid: layer.transparency.mid, end: layer.transparency.end } })" />
                </label>
                <label class="flex flex-col gap-0.5">
                  <span class="text-[10px] text-slate-400">Meio: {{ layer.transparency.mid }}</span>
                  <input type="range" min="0" max="1" step="0.05" [ngModel]="layer.transparency.mid"
                    (ngModelChange)="state.updateActiveLayer({ transparency: { start: layer.transparency.start, mid: +$event, end: layer.transparency.end } })" />
                </label>
                <label class="flex flex-col gap-0.5">
                  <span class="text-[10px] text-slate-400">Fim: {{ layer.transparency.end }}</span>
                  <input type="range" min="0" max="1" step="0.05" [ngModel]="layer.transparency.end"
                    (ngModelChange)="state.updateActiveLayer({ transparency: { start: layer.transparency.start, mid: layer.transparency.mid, end: +$event } })" />
                </label>
              </div>
            </div>

            <!-- Cores & Flags -->
            <div class="grid grid-cols-2 gap-2 border-t border-slate-800 pt-2">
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

            <!-- Flipbook (Enum.ParticleFlipbookLayout / Mode) -->
            <div class="grid grid-cols-2 gap-2 border-t border-slate-800 pt-2">
              <label class="flex flex-col gap-1">
                <span>Flipbook</span>
                <select [ngModel]="layer.flipbookLayout" (ngModelChange)="state.updateActiveLayer({ flipbookLayout: $event })"
                  class="bg-slate-900 border border-slate-700 rounded px-1 py-1">
                  <option value="none">Nenhum</option>
                  <option value="2x2">Grade 2x2</option>
                  <option value="4x4">Grade 4x4</option>
                  <option value="8x8">Grade 8x8</option>
                </select>
              </label>
              <label class="flex flex-col gap-1">
                <span>Modo</span>
                <select [ngModel]="layer.flipbookMode" (ngModelChange)="state.updateActiveLayer({ flipbookMode: $event })"
                  [disabled]="layer.flipbookLayout === 'none'"
                  class="bg-slate-900 border border-slate-700 rounded px-1 py-1 disabled:opacity-40">
                  <option value="loop">Loop</option>
                  <option value="oneshot">OneShot (lifetime)</option>
                  <option value="pingpong">PingPong</option>
                  <option value="random">Random</option>
                </select>
              </label>
              <label class="flex flex-col gap-1">
                <span>FPS</span>
                <input type="number" min="1" max="60" step="1" [ngModel]="layer.flipbookFps"
                  (ngModelChange)="state.updateActiveLayer({ flipbookFps: +$event || 30 })"
                  [disabled]="layer.flipbookLayout === 'none' || layer.flipbookMode === 'oneshot'"
                  class="bg-slate-900 border border-slate-700 rounded px-1 py-1 disabled:opacity-40" />
              </label>
              <label class="flex items-center gap-2 cursor-pointer select-none pt-4">
                <input type="checkbox" [ngModel]="layer.flipbookStartRandom"
                  (ngModelChange)="state.updateActiveLayer({ flipbookStartRandom: !!$event })"
                  [disabled]="layer.flipbookLayout === 'none'" />
                <span>Quadro inicial aleatório</span>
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
          @if (exportWarning()) {
            <p class="col-span-2 text-[10px] leading-snug text-amber-300">{{ exportWarning() }}</p>
          }
        </div>
      </aside>
    </div>
  `,
})
export class AppComponent {
  readonly copied = signal(false);
  readonly downloaded = signal(false);
  readonly exportWarning = signal('');
  readonly showLibraryPicker = signal(false);
  readonly libCategory = signal('all');
  readonly libSearch = signal('');

  readonly filteredAssets = computed(() => {
    const cat = this.libCategory();
    const q = this.libSearch().trim().toLowerCase();
    return this.library.assets().filter((a) => {
      if (cat !== 'all' && a.category !== cat) return false;
      if (q && !a.id.toLowerCase().includes(q) && !a.name.toLowerCase().includes(q) && !a.tags.some((t) => t.includes(q))) return false;
      return true;
    });
  });

  readonly texturePresets: { id: TexturePreset; label: string }[] = [
    { id: 'glow', label: 'Glow' },
    { id: 'spark', label: 'Spark' },
    { id: 'smoke', label: 'Smoke' },
    { id: 'ring', label: 'Ring' },
    { id: 'star', label: 'Star' },
    { id: 'slash', label: 'Slash' },
  ];

  readonly emissionShapes: { id: EmissionShape; label: string }[] = [
    { id: 'point', label: 'Ponto' },
    { id: 'sphere', label: 'Esfera' },
    { id: 'box', label: 'Caixa' },
    { id: 'disc', label: 'Disco' },
    { id: 'cylinder', label: 'Cilindro' },
  ];

  constructor(
    public readonly state: VfxStateService,
    public readonly library: VfxAssetLibraryService
  ) {}

  /** Estado da prévia por ID do Roblox: URL do PNG, 'loading' ou 'error'. */
  readonly robloxPreviews = signal<Record<string, string>>({});

  isRobloxTexture(value: string | undefined): boolean {
    return isRobloxAssetTexture(value);
  }

  isValidRobloxId(value: string | undefined): boolean {
    return parseRobloxAssetId(value) !== null;
  }

  /** Lido pelo template; a busca roda fora do ciclo de renderização (microtask). */
  robloxPreview(value: string | undefined): string {
    const id = parseRobloxAssetId(value);
    if (!id) return 'error';
    const current = this.robloxPreviews()[id];
    if (current === undefined) {
      queueMicrotask(() => {
        if (this.robloxPreviews()[id] !== undefined) return;
        this.robloxPreviews.update((m) => ({ ...m, [id]: 'loading' }));
        void resolveRobloxImageUrl(id).then((url) =>
          this.robloxPreviews.update((m) => ({ ...m, [id]: url ?? 'error' }))
        );
      });
    }
    return current ?? 'loading';
  }

  // --- "Adicionar à galeria" (assets rbxassetid:// do usuário) ---
  readonly galleryName = signal('');
  readonly galleryCategory = signal('shapes');
  readonly galleryCategories = computed(() => {
    const fromLibrary = this.library.categories().filter((c) => c !== 'all');
    return fromLibrary.length > 0 ? fromLibrary : ['elements', 'flares', 'impacts', 'rings', 'shapes', 'smoke', 'sparks', 'stars'];
  });

  textureRefOf(asset: LibraryAsset): string {
    return textureRefOf(asset);
  }

  addCurrentToGallery(): void {
    const layer = this.state.activeLayer();
    if (!layer) return;
    const added = this.library.addRobloxAsset({
      textureId: layer.textureId,
      name: this.galleryName(),
      category: this.galleryCategory(),
      flipbook: layer.flipbookLayout !== 'none'
        ? { layout: layer.flipbookLayout, mode: layer.flipbookMode, fps: layer.flipbookFps }
        : undefined,
    });
    if (added) this.galleryName.set('');
  }

  /** Aplica a textura da biblioteca; folhas de flipbook já configuram grade e modo. */
  applyLibraryAsset(asset: LibraryAsset): void {
    const textureId = textureRefOf(asset);
    this.state.updateActiveLayer(
      asset.flipbook
        ? {
            textureId,
            flipbookLayout: asset.flipbook.layout,
            flipbookMode: asset.flipbook.mode,
            ...(asset.flipbook.fps ? { flipbookFps: asset.flipbook.fps } : {}),
          }
        : { textureId, flipbookLayout: 'none' }
    );
  }

  curvePoints(curve: Curve3Point, maxVal: number, invertY: boolean): string {
    const toY = (v: number) => {
      const norm = Math.max(0, Math.min(1, v / maxVal));
      const y = invertY ? 4 + norm * 24 : 28 - norm * 24;
      return y.toFixed(1);
    };
    return `4,${toY(curve.start)} 50,${toY(curve.mid)} 96,${toY(curve.end)}`;
  }

  private resolveLayersForExport() {
    return this.state.layers().map((l) => ({
      ...l,
      textureId: this.library.resolveExportTextureUrl(l.textureId, l.texturePreset),
    }));
  }

  copyLuau(): void {
    navigator.clipboard.writeText(generateLuauScript(this.resolveLayersForExport()));
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1500);
  }

  downloadRbxmx(): void {
    try {
      // Mesmo exportador da MCP: as texturas lib: são trocadas pelos IDs do Roblox
      // cadastrados na biblioteca; as que não têm ID caem em textura genérica e são avisadas.
      const result = generateRbxmx('VFX_Lab_Export', this.state.layers(), {
        textureAssetIds: this.library.textureAssetIdMap(),
      });
      this.exportWarning.set(
        result.textureFallbacks.length > 0
          ? `Textura genérica em: ${result.textureFallbacks.map((f) => f.layer).join(', ')}. Cadastre o ID do Roblox na biblioteca.`
          : ''
      );
      const xml = result.xml;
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
