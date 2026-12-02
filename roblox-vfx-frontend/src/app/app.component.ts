import { Component, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Viewport3dComponent } from './features/viewport-3d/viewport-3d.component';
import { VfxStateService } from './core/state/vfx-state.service';
import { LibraryAsset, textureRefOf, VfxAssetLibraryService } from './core/state/vfx-asset-library.service';
import { Curve3Point, EmissionShape, EmitterLayer3D, FlipbookLayout, TexturePreset } from './core/models/emitter-layer.model';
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

      <aside class="pro-panel w-96 h-full flex flex-col bg-[#0d1119] border-l border-[#1e2533] text-[11px]">
        <!-- ===== Cabeçalho ===== -->
        <header class="flex items-center gap-2 h-10 px-3 border-b border-[#1e2533] bg-[#10151f] shrink-0">
          <span class="w-5 h-5 rounded bg-gradient-to-br from-sky-400 to-violet-500 shrink-0" aria-hidden="true"></span>
          <h1 class="text-[12px] font-semibold text-slate-100 tracking-tight truncate">VFX Lab</h1>
          <span class="text-[10px] text-slate-500">3D</span>
          <div class="ml-auto flex items-center gap-0.5">
            <button (click)="state.undo()" [disabled]="!state.canUndo()" class="icon-btn" title="Desfazer">
              <svg viewBox="0 0 16 16" class="w-3.5 h-3.5"><path d="M6 4 2 8l4 4M2.5 8H10a4 4 0 0 1 0 8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 -2)"/></svg>
            </button>
            <button (click)="state.redo()" [disabled]="!state.canRedo()" class="icon-btn" title="Refazer">
              <svg viewBox="0 0 16 16" class="w-3.5 h-3.5"><path d="M10 4l4 4-4 4M13.5 8H6a4 4 0 0 0 0 8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 -2)"/></svg>
            </button>
            <button (click)="state.requestBurst('ALL')"
              class="ml-1.5 flex items-center gap-1 h-6 px-2.5 rounded bg-sky-500 hover:bg-sky-400 text-[11px] font-semibold text-sky-950" title="Disparar todas as camadas">
              <svg viewBox="0 0 16 16" class="w-3 h-3"><path d="M4 2.5v11l9-5.5z" fill="currentColor"/></svg>
              Emit
            </button>
          </div>
        </header>

        <!-- ===== Área rolável ===== -->
        <div class="flex-1 overflow-y-auto pro-scroll">
          <!-- Presets -->
          <div class="flex items-center gap-1 px-3 py-2 border-b border-[#1e2533]">
            <span class="text-slate-500 mr-1">Presets</span>
            <button (click)="state.loadPreset('speedster')" class="chip">Aura Speed</button>
            <button (click)="state.loadPreset('explosion')" class="chip">Explosão</button>
            <button (click)="state.loadPreset('treadmill')" class="chip">Esteira</button>
          </div>

          <!-- Camadas (outliner) -->
          <div class="border-b border-[#1e2533]">
            <div class="flex items-center h-7 px-3">
              <span class="section-title">Camadas</span>
              <span class="ml-1.5 text-slate-500 tabular-nums">{{ state.layers().length }}</span>
              <button (click)="state.addLayer()" class="icon-btn ml-auto" title="Nova camada">
                <svg viewBox="0 0 16 16" class="w-3.5 h-3.5"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
              </button>
            </div>
            <div class="pb-1.5">
              @for (layer of state.layers(); track layer.id) {
                <div (click)="state.activeLayerId.set(layer.id)"
                  class="group relative flex items-center gap-2 h-7 pl-3 pr-1.5 cursor-pointer select-none"
                  [ngClass]="state.activeLayerId() === layer.id ? 'bg-sky-500/10 text-slate-100' : 'text-slate-300 hover:bg-white/[0.03]'">
                  @if (state.activeLayerId() === layer.id) {
                    <span class="absolute left-0 top-1 bottom-1 w-0.5 rounded-r bg-sky-400"></span>
                  }
                  <button (click)="$event.stopPropagation(); state.toggleLayerVisibility(layer.id)" class="icon-btn -ml-1"
                    [title]="layer.visible ? 'Ocultar' : 'Mostrar'">
                    @if (layer.visible) {
                      <svg viewBox="0 0 16 16" class="w-3.5 h-3.5"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>
                    } @else {
                      <svg viewBox="0 0 16 16" class="w-3.5 h-3.5 text-slate-600"><path d="M2 2l12 12M6.5 4A7 7 0 0 1 8 3.5C12 3.5 14.5 8 14.5 8a12 12 0 0 1-1.8 2.3M4.2 5.2A12 12 0 0 0 1.5 8S4 12.5 8 12.5a6 6 0 0 0 2.4-.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
                    }
                  </button>
                  <span class="w-3.5 h-3.5 rounded-sm border border-white/10 shrink-0" [style.background]="colorGradient(layer)"></span>
                  <span class="truncate" [class.opacity-40]="!layer.visible">{{ layer.name }}</span>
                  <span class="ml-auto flex items-center gap-1 shrink-0">
                    @if (layer.flipbookLayout !== 'none') { <span class="badge" title="Flipbook {{ layer.flipbookLayout }}">▶{{ layer.flipbookLayout }}</span> }
                    @if (layer.additive) { <span class="badge" title="Additive (LightEmission 1)">ADD</span> }
                    @if (layer.rate > 0) { <span class="badge" title="Emissão contínua">{{ layer.rate }}/s</span> }
                    <button (click)="$event.stopPropagation(); state.duplicateLayer(layer.id)" class="icon-btn opacity-0 group-hover:opacity-100" title="Duplicar">
                      <svg viewBox="0 0 16 16" class="w-3.5 h-3.5"><rect x="5" y="5" width="8.5" height="8.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M3 10.5V3.8A1.3 1.3 0 0 1 4.3 2.5H11" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>
                    </button>
                    <button (click)="$event.stopPropagation(); state.removeLayer(layer.id)" class="icon-btn opacity-0 group-hover:opacity-100 hover:!text-rose-400" title="Remover">
                      <svg viewBox="0 0 16 16" class="w-3.5 h-3.5"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.2a1 1 0 0 0 1 .8h3.8a1 1 0 0 0 1-.8l.6-8.2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>
                    </button>
                  </span>
                </div>
              }
            </div>
          </div>

          @if (state.activeLayer(); as layer) {
            <!-- Nome da camada -->
            <div class="flex items-center gap-2 px-3 py-2 border-b border-[#1e2533] bg-[#10151f]">
              <span class="w-3.5 h-3.5 rounded-sm border border-white/10 shrink-0" [style.background]="colorGradient(layer)"></span>
              <input type="text" maxlength="50" [ngModel]="layer.name" (ngModelChange)="state.updateActiveLayer({ name: $event })"
                class="pro-input flex-1 font-semibold text-[12px]" title="Nome da camada (vira o nome do ParticleEmitter)" />
            </div>

            <!-- ===== Textura ===== -->
            <section class="pro-section">
              <ng-container *ngTemplateOutlet="sectionHeader; context: { id: 'texture', title: 'Textura', summary: textureSummary(layer) }" />
              @if (isOpen('texture')) {
                <div class="section-body">
                  <div class="grid grid-cols-6 gap-px rounded overflow-hidden border border-[#232b3a] bg-[#232b3a]">
                    @for (tex of texturePresets; track tex.id) {
                      <button (click)="state.updateActiveLayer({ texturePreset: tex.id, textureId: '' })" class="h-6 text-[10px]"
                        [ngClass]="!layer.textureId && layer.texturePreset === tex.id ? 'bg-sky-500/20 text-sky-200 font-semibold' : 'bg-[#141a25] text-slate-400 hover:text-slate-200'">
                        {{ tex.label }}
                      </button>
                    }
                  </div>

                  <div class="flex gap-1">
                    <input type="text" placeholder="lib:<id> ou rbxassetid://..." [ngModel]="layer.textureId"
                      (ngModelChange)="state.updateActiveLayer({ textureId: ($event || '').trim() })"
                      class="pro-input flex-1 font-mono text-[10px]" />
                    <button (click)="showLibraryPicker.set(!showLibraryPicker())" class="chip shrink-0"
                      [ngClass]="showLibraryPicker() ? '!bg-sky-500/20 !text-sky-200 !border-sky-500/50' : ''">
                      Galeria · {{ library.assets().length }}
                    </button>
                  </div>

                  @if (showLibraryPicker()) {
                    <div class="flex flex-col gap-1.5 rounded border border-[#232b3a] bg-[#0a0e15] p-1.5">
                      <div class="flex gap-1">
                        <input type="text" placeholder="Buscar por nome ou tag…" [ngModel]="libSearch()" (ngModelChange)="libSearch.set($event)"
                          class="pro-input flex-1" />
                        <select [ngModel]="libCategory()" (ngModelChange)="libCategory.set($event)" class="pro-input w-24">
                          @for (cat of library.categories(); track cat) {
                            <option [value]="cat">{{ cat }}</option>
                          }
                        </select>
                      </div>
                      <div class="grid grid-cols-5 gap-1 max-h-48 overflow-y-auto pro-scroll pr-0.5">
                        @for (asset of filteredAssets(); track asset.id) {
                          <div class="relative group">
                            <button (click)="applyLibraryAsset(asset)"
                              [title]="asset.name + ' (' + asset.pack + ')' + (asset.flipbook ? ' · flipbook ' + asset.flipbook.layout : '')"
                              class="w-full aspect-square flex items-center justify-center rounded border bg-[#121823] transition-colors"
                              [ngClass]="layer.textureId === textureRefOf(asset) ? 'border-sky-400 ring-1 ring-sky-400/40' : 'border-transparent hover:border-[#334055]'">
                              @if (asset.url) {
                                <img [src]="asset.url" [alt]="asset.name" class="w-full h-full object-contain p-0.5" loading="lazy" />
                              } @else {
                                <span class="text-[9px] text-slate-600">…</span>
                              }
                            </button>
                            @if (asset.flipbook) {
                              <span class="absolute bottom-0.5 left-0.5 badge !text-[8px] pointer-events-none">▶{{ asset.flipbook.layout }}</span>
                            }
                            @if (asset.pack === 'roblox') {
                              <span class="absolute top-0.5 left-0.5 w-1.5 h-1.5 rounded-full bg-emerald-400 pointer-events-none" title="Asset do Roblox"></span>
                              <button (click)="library.removeRobloxAsset(asset.id)" title="Remover da galeria"
                                class="absolute top-0 right-0 hidden group-hover:flex w-4 h-4 items-center justify-center rounded-bl bg-rose-600 text-[10px] text-white">×</button>
                            }
                          </div>
                        }
                      </div>
                      <span class="text-[9px] text-slate-500">{{ filteredAssets().length }} assets · ▶ = flipbook · ● = asset do Roblox</span>
                    </div>
                  }

                  @if (isRobloxTexture(layer.textureId)) {
                    <ng-container *ngTemplateOutlet="robloxStatus; context: { $implicit: robloxPreview(layer.textureId), note: 'aplicado nas partículas (prévia de até 420 px)' }" />
                    @if (library.isInGallery(layer.textureId)) {
                      <span class="text-[10px] text-slate-500">Já está na galeria (pack roblox).</span>
                    } @else if (robloxPreview(layer.textureId).startsWith('http')) {
                      <div class="flex flex-col gap-1 rounded border border-emerald-500/25 bg-emerald-500/5 p-1.5">
                        <span class="text-[10px] font-semibold text-emerald-300">Adicionar à galeria</span>
                        <div class="flex gap-1">
                          <input type="text" placeholder="Nome (ex.: Faíscas verdes)" [ngModel]="galleryName()" (ngModelChange)="galleryName.set($event)"
                            class="pro-input flex-1" />
                          <select [ngModel]="galleryCategory()" (ngModelChange)="galleryCategory.set($event)" class="pro-input w-24">
                            @for (cat of galleryCategories(); track cat) {
                              <option [value]="cat">{{ cat }}</option>
                            }
                          </select>
                        </div>
                        <div class="flex items-center gap-2">
                          <span class="text-[9px] text-slate-500 flex-1">
                            Salva no navegador com o flipbook atual ({{ layer.flipbookLayout === 'none' ? 'nenhum' : layer.flipbookLayout + ' · ' + layer.flipbookMode }}).
                          </span>
                          <button (click)="addCurrentToGallery()" class="h-6 px-2.5 rounded bg-emerald-500 hover:bg-emerald-400 text-[11px] font-semibold text-emerald-950">Adicionar</button>
                        </div>
                      </div>
                    }
                  }

                  @if (library.getByTextureId(layer.textureId); as selectedAsset) {
                    <div class="flex flex-col gap-1">
                      <div class="grid grid-cols-[84px_1fr] items-center gap-2">
                        <span class="text-slate-400" title="ID do Roblox usado ao exportar esta textura">Roblox ID</span>
                        <input type="text" placeholder="rbxassetid://123456789" [ngModel]="selectedAsset.robloxAssetId"
                          (ngModelChange)="library.setRobloxAssetId(selectedAsset.id, $event)" class="pro-input font-mono text-[10px]" />
                      </div>
                      @if (selectedAsset.robloxAssetId) {
                        @if (isValidRobloxId(selectedAsset.robloxAssetId)) {
                          <ng-container *ngTemplateOutlet="robloxStatus; context: { $implicit: robloxPreview(selectedAsset.robloxAssetId), note: 'salvo: usado ao exportar (botão e MCP)' }" />
                        } @else {
                          <span class="text-[10px] text-amber-300">Formato inválido. Use rbxassetid://123456789 ou só o número.</span>
                        }
                      }
                    </div>
                  }
                </div>
              }
            </section>

            <!-- ===== Emissão ===== -->
            <section class="pro-section">
              <ng-container *ngTemplateOutlet="sectionHeader; context: { id: 'emission', title: 'Emissão', summary: (layer.rate > 0 ? layer.rate + '/s · ' : '') + 'burst ' + layer.burst + (layer.emitDelay ? ' @' + layer.emitDelay + 's' : '') }" />
              @if (isOpen('emission')) {
                <div class="section-body">
                  <ng-container *ngTemplateOutlet="numRow; context: { label: 'Rate (/s)', key: 'rate', min: 0, max: 200, step: 1, value: layer.rate }" />
                  <ng-container *ngTemplateOutlet="numRow; context: { label: 'Burst', key: 'burst', min: 1, max: 120, step: 1, value: layer.burst }" />
                  <ng-container *ngTemplateOutlet="numRow; context: { label: 'Emit Delay (s)', key: 'emitDelay', min: 0, max: 3, step: 0.02, value: layer.emitDelay }" />
                  <div class="grid grid-cols-[84px_1fr] items-center gap-2">
                    <span class="text-slate-400">Forma</span>
                    <div class="grid grid-cols-5 gap-px rounded overflow-hidden border border-[#232b3a] bg-[#232b3a]">
                      @for (sh of emissionShapes; track sh.id) {
                        <button (click)="state.updateActiveLayer({ shape: sh.id })" class="h-6 text-[10px]"
                          [ngClass]="layer.shape === sh.id ? 'bg-sky-500/20 text-sky-200 font-semibold' : 'bg-[#141a25] text-slate-400 hover:text-slate-200'">
                          {{ sh.label }}
                        </button>
                      }
                    </div>
                  </div>
                  @if (layer.shape !== 'point') {
                    <ng-container *ngTemplateOutlet="numRow; context: { label: 'Raio (studs)', key: 'shapeRadius', min: 0.2, max: 8, step: 0.1, value: layer.shapeRadius }" />
                  }
                </div>
              }
            </section>

            <!-- ===== Movimento ===== -->
            <section class="pro-section">
              <ng-container *ngTemplateOutlet="sectionHeader; context: { id: 'motion', title: 'Movimento', summary: 'speed ' + layer.speed + ' · life ' + layer.lifetime + 's' }" />
              @if (isOpen('motion')) {
                <div class="section-body">
                  <ng-container *ngTemplateOutlet="numRow; context: { label: 'Speed', key: 'speed', min: 0, max: 80, step: 0.5, value: layer.speed }" />
                  <ng-container *ngTemplateOutlet="numRow; context: { label: 'Spread (°)', key: 'spreadAngle', min: 0, max: 180, step: 1, value: layer.spreadAngle }" />
                  <ng-container *ngTemplateOutlet="numRow; context: { label: 'Drag', key: 'drag', min: 0, max: 12, step: 0.1, value: layer.drag }" />
                  <ng-container *ngTemplateOutlet="numRow; context: { label: 'Accel Y', key: 'accelY', min: -50, max: 50, step: 0.5, value: layer.accelY }" />
                  <ng-container *ngTemplateOutlet="numRow; context: { label: 'Lifetime (s)', key: 'lifetime', min: 0.15, max: 5, step: 0.05, value: layer.lifetime }" />
                  <ng-container *ngTemplateOutlet="numRow; context: { label: 'Squash', key: 'squash', min: -1.5, max: 2.5, step: 0.05, value: layer.squash }" />
                  <ng-container *ngTemplateOutlet="numRow; context: { label: 'Rotation (°)', key: 'rotation', min: 0, max: 360, step: 5, value: layer.rotation }" />
                  <ng-container *ngTemplateOutlet="numRow; context: { label: 'RotSpeed (°/s)', key: 'rotSpeed', min: -360, max: 360, step: 5, value: layer.rotSpeed }" />
                </div>
              }
            </section>

            <!-- ===== Tamanho ===== -->
            <section class="pro-section">
              <ng-container *ngTemplateOutlet="sectionHeader; context: { id: 'size', title: 'Tamanho', summary: layer.size.start + ' → ' + layer.size.mid + ' → ' + layer.size.end }" />
              @if (isOpen('size')) {
                <div class="section-body">
                  <svg viewBox="0 0 100 32" preserveAspectRatio="none" class="w-full h-10 rounded border border-[#232b3a] bg-[#0a0e15]">
                    <line x1="50" y1="0" x2="50" y2="32" stroke="#1e2533" stroke-width="0.6" />
                    <polyline fill="none" stroke="#38bdf8" stroke-width="1.6" vector-effect="non-scaling-stroke" [attr.points]="curvePoints(layer.size, 8, false)" />
                  </svg>
                  <ng-container *ngTemplateOutlet="curveRow; context: { curve: 'size', max: 8, step: 0.1, value: layer.size }" />
                </div>
              }
            </section>

            <!-- ===== Transparência ===== -->
            <section class="pro-section">
              <ng-container *ngTemplateOutlet="sectionHeader; context: { id: 'transparency', title: 'Transparência', summary: layer.transparency.start + ' → ' + layer.transparency.mid + ' → ' + layer.transparency.end }" />
              @if (isOpen('transparency')) {
                <div class="section-body">
                  <svg viewBox="0 0 100 32" preserveAspectRatio="none" class="w-full h-10 rounded border border-[#232b3a] bg-[#0a0e15]">
                    <line x1="50" y1="0" x2="50" y2="32" stroke="#1e2533" stroke-width="0.6" />
                    <polyline fill="none" stroke="#a855f7" stroke-width="1.6" vector-effect="non-scaling-stroke" [attr.points]="curvePoints(layer.transparency, 1, true)" />
                  </svg>
                  <ng-container *ngTemplateOutlet="curveRow; context: { curve: 'transparency', max: 1, step: 0.05, value: layer.transparency }" />
                  <span class="text-[9px] text-slate-500">0 = visível · 1 = invisível (curva mostra a opacidade)</span>
                </div>
              }
            </section>

            <!-- ===== Cor & Render ===== -->
            <section class="pro-section">
              <ng-container *ngTemplateOutlet="sectionHeader; context: { id: 'render', title: 'Cor & Render', summary: (layer.additive ? 'additive' : 'normal') + (layer.lockedToPart ? ' · locked' : '') }" />
              @if (isOpen('render')) {
                <div class="section-body">
                  <div class="grid grid-cols-[84px_1fr] items-center gap-2">
                    <span class="text-slate-400">Cor</span>
                    <div class="flex items-center gap-1.5">
                      <input type="color" [ngModel]="layer.color.start" title="Cor inicial"
                        (ngModelChange)="state.updateActiveLayer({ color: { start: $event, end: layer.color.end } })" class="pro-color" />
                      <span class="flex-1 h-5 rounded border border-white/10" [style.background]="colorGradient(layer)"></span>
                      <input type="color" [ngModel]="layer.color.end" title="Cor final"
                        (ngModelChange)="state.updateActiveLayer({ color: { start: layer.color.start, end: $event } })" class="pro-color" />
                    </div>
                  </div>
                  <div class="grid grid-cols-[84px_1fr] items-center gap-2">
                    <span class="text-slate-400"></span>
                    <div class="flex justify-between font-mono text-[10px] text-slate-500">
                      <span>{{ layer.color.start }}</span><span>{{ layer.color.end }}</span>
                    </div>
                  </div>
                  <ng-container *ngTemplateOutlet="toggleRow; context: { label: 'Additive', hint: 'LightEmission 1 (brilho que soma)', on: layer.additive, key: 'additive' }" />
                  <ng-container *ngTemplateOutlet="toggleRow; context: { label: 'LockedToPart', hint: 'Partículas seguem o emissor', on: layer.lockedToPart, key: 'lockedToPart' }" />
                </div>
              }
            </section>

            <!-- ===== Flipbook ===== -->
            <section class="pro-section">
              <ng-container *ngTemplateOutlet="sectionHeader; context: { id: 'flipbook', title: 'Flipbook', summary: layer.flipbookLayout === 'none' ? 'desligado' : layer.flipbookLayout + ' · ' + layer.flipbookMode + (layer.flipbookMode === 'oneshot' ? '' : ' · ' + layer.flipbookFps + 'fps') }" />
              @if (isOpen('flipbook')) {
                <div class="section-body">
                  <div class="grid grid-cols-[84px_1fr] items-center gap-2">
                    <span class="text-slate-400">Grade</span>
                    <div class="grid grid-cols-4 gap-px rounded overflow-hidden border border-[#232b3a] bg-[#232b3a]">
                      @for (g of flipbookLayouts; track g.id) {
                        <button (click)="state.updateActiveLayer({ flipbookLayout: g.id })" class="h-6 text-[10px]"
                          [ngClass]="layer.flipbookLayout === g.id ? 'bg-sky-500/20 text-sky-200 font-semibold' : 'bg-[#141a25] text-slate-400 hover:text-slate-200'">
                          {{ g.label }}
                        </button>
                      }
                    </div>
                  </div>
                  @if (layer.flipbookLayout !== 'none') {
                    <div class="grid grid-cols-[84px_1fr] items-center gap-2">
                      <span class="text-slate-400">Modo</span>
                      <select [ngModel]="layer.flipbookMode" (ngModelChange)="state.updateActiveLayer({ flipbookMode: $event })" class="pro-input">
                        <option value="loop">Loop</option>
                        <option value="oneshot">OneShot (segue o lifetime)</option>
                        <option value="pingpong">PingPong</option>
                        <option value="random">Random</option>
                      </select>
                    </div>
                    @if (layer.flipbookMode !== 'oneshot') {
                      <ng-container *ngTemplateOutlet="numRow; context: { label: 'FPS', key: 'flipbookFps', min: 1, max: 60, step: 1, value: layer.flipbookFps }" />
                    }
                    <ng-container *ngTemplateOutlet="toggleRow; context: { label: 'Início aleatório', hint: 'Cada partícula começa num quadro diferente', on: layer.flipbookStartRandom, key: 'flipbookStartRandom' }" />
                  }
                </div>
              }
            </section>
          } @else {
            <p class="px-3 py-6 text-center text-slate-500">Selecione ou crie uma camada para editar.</p>
          }
        </div>

        <!-- ===== Rodapé de exportação (fixo) ===== -->
        <footer class="shrink-0 border-t border-[#1e2533] bg-[#10151f] px-3 py-2 flex flex-col gap-1.5">
          <div class="flex gap-1.5">
            <button (click)="copyLuau()" class="flex-1 h-7 rounded border border-[#2a3344] bg-[#161d2a] hover:bg-[#1c2534] text-[11px] font-semibold text-slate-200">
              {{ copied() ? '✓ Luau copiado' : 'Copiar Luau' }}
            </button>
            <button (click)="downloadRbxmx()" class="flex-1 h-7 rounded bg-sky-500 hover:bg-sky-400 text-[11px] font-semibold text-sky-950">
              {{ downloaded() ? '✓ .rbxmx salvo' : 'Baixar .rbxmx' }}
            </button>
          </div>
          @if (exportWarning()) {
            <p class="text-[10px] leading-snug text-amber-300">{{ exportWarning() }}</p>
          }
        </footer>
      </aside>
    </div>

    <!-- ===== Templates reutilizáveis ===== -->
    <ng-template #sectionHeader let-id="id" let-title="title" let-summary="summary">
      <button (click)="toggleSection(id)" class="w-full flex items-center gap-1.5 h-7 px-3 hover:bg-white/[0.03]">
        <svg viewBox="0 0 16 16" class="w-3 h-3 text-slate-500 transition-transform" [class.rotate-90]="isOpen(id)">
          <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span class="section-title">{{ title }}</span>
        <span class="ml-auto pl-2 truncate font-mono text-[10px] text-slate-500">{{ summary }}</span>
      </button>
    </ng-template>

    <ng-template #numRow let-label="label" let-key="key" let-min="min" let-max="max" let-step="step" let-value="value">
      <div class="grid grid-cols-[84px_1fr_52px] items-center gap-2 h-6">
        <span class="text-slate-400 truncate" [title]="label">{{ label }}</span>
        <input type="range" class="pro-range" [min]="min" [max]="max" [step]="step" [ngModel]="value"
          (ngModelChange)="patchNum(key, $event, min, max)" />
        <input type="number" class="pro-input pro-num" [min]="min" [max]="max" [step]="step" [ngModel]="value"
          (ngModelChange)="patchNum(key, $event, min, max)" />
      </div>
    </ng-template>

    <ng-template #curveRow let-curve="curve" let-max="max" let-step="step" let-value="value">
      <div class="grid grid-cols-3 gap-1.5">
        @for (pt of curvePointsMeta; track pt.id) {
          <label class="flex flex-col gap-0.5">
            <span class="text-[10px] text-slate-500">{{ pt.label }}</span>
            <input type="range" class="pro-range" min="0" [max]="max" [step]="step" [ngModel]="value[pt.id]"
              (ngModelChange)="patchCurve(curve, pt.id, $event, max)" />
            <input type="number" class="pro-input pro-num" min="0" [max]="max" [step]="step" [ngModel]="value[pt.id]"
              (ngModelChange)="patchCurve(curve, pt.id, $event, max)" />
          </label>
        }
      </div>
    </ng-template>

    <ng-template #toggleRow let-label="label" let-hint="hint" let-on="on" let-key="key">
      <button (click)="patchBool(key, !on)" class="grid grid-cols-[84px_1fr_auto] items-center gap-2 h-6 text-left" [title]="hint">
        <span class="text-slate-400 truncate">{{ label }}</span>
        <span class="text-[10px] text-slate-500 truncate">{{ hint }}</span>
        <span class="relative w-7 h-4 rounded-full transition-colors" [ngClass]="on ? 'bg-sky-500' : 'bg-[#2a3344]'">
          <span class="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all" [ngClass]="on ? 'left-3.5' : 'left-0.5'"></span>
        </span>
      </button>
    </ng-template>

    <ng-template #robloxStatus let-status let-note="note">
      @if (status === 'loading') {
        <span class="text-[10px] text-slate-500">Buscando o asset no Roblox…</span>
      } @else if (status === 'error') {
        <span class="text-[10px] leading-snug text-amber-300">
          Não carregou. Confira se o ID é de um asset do tipo Image (não Decal) e se o <code>npm start</code> foi reiniciado depois da atualização (o proxy /rbx-thumbnails precisa dele).
        </span>
      } @else {
        <span class="flex items-center gap-1.5 text-[10px] text-emerald-300">
          <img [src]="status" alt="" class="w-7 h-7 object-contain rounded bg-[#0a0e15] border border-[#232b3a]" />
          ✓ Asset do Roblox: {{ note }}
        </span>
      }
    </ng-template>
  `,
  styles: [`
    .pro-panel { font-feature-settings: 'tnum' 1; }
    .pro-scroll { scrollbar-width: thin; scrollbar-color: #2a3344 transparent; }
    .section-title { font-size: 10.5px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: #cbd5e1; }
    .pro-section { border-bottom: 1px solid #1e2533; }
    .section-body { display: flex; flex-direction: column; gap: 6px; padding: 2px 12px 10px 12px; }
    .icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 4px; color: #94a3b8; }
    .icon-btn:hover:not(:disabled) { background: rgba(255,255,255,0.06); color: #e2e8f0; }
    .icon-btn:disabled { opacity: 0.35; cursor: not-allowed; }
    .chip { height: 22px; padding: 0 8px; border-radius: 4px; border: 1px solid #2a3344; background: #141a25; color: #cbd5e1; font-size: 10.5px; }
    .chip:hover { background: #1b2331; border-color: #364257; }
    .badge { padding: 0 4px; height: 14px; line-height: 14px; border-radius: 3px; background: #1b2331; color: #8aa0bd; font-size: 9px; font-family: ui-monospace, monospace; }
    .pro-input { height: 22px; padding: 0 6px; border-radius: 4px; border: 1px solid #232b3a; background: #0a0e15; color: #e2e8f0; outline: none; min-width: 0; }
    .pro-input:focus { border-color: #38bdf8; box-shadow: 0 0 0 1px rgba(56,189,248,0.25); }
    .pro-input::placeholder { color: #4b5768; }
    .pro-num { text-align: right; font-family: ui-monospace, monospace; font-size: 10.5px; padding: 0 4px; }
    .pro-num { -moz-appearance: textfield; appearance: textfield; }
    .pro-num::-webkit-inner-spin-button, .pro-num::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
    .pro-range { -webkit-appearance: none; appearance: none; width: 100%; height: 14px; background: transparent; cursor: pointer; }
    .pro-range::-webkit-slider-runnable-track { height: 3px; border-radius: 2px; background: #2a3344; }
    .pro-range::-moz-range-track { height: 3px; border-radius: 2px; background: #2a3344; }
    .pro-range::-webkit-slider-thumb { -webkit-appearance: none; width: 11px; height: 11px; margin-top: -4px; border-radius: 50%; background: #e2e8f0; border: 2px solid #38bdf8; }
    .pro-range::-moz-range-thumb { width: 9px; height: 9px; border-radius: 50%; background: #e2e8f0; border: 2px solid #38bdf8; }
    .pro-range:hover::-webkit-slider-thumb { background: #fff; }
    .pro-color { width: 26px; height: 22px; padding: 1px; border-radius: 4px; border: 1px solid #232b3a; background: #0a0e15; cursor: pointer; }
  `],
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

  // --- Inspetor estilo ferramenta pro ---
  private static readonly SECTIONS_KEY = 'roblox-vfx-lab:inspector-sections:v1';
  readonly openSections = signal<Record<string, boolean>>(AppComponent.loadSections());

  readonly flipbookLayouts: { id: FlipbookLayout; label: string }[] = [
    { id: 'none', label: 'Nenhum' },
    { id: '2x2', label: '2×2' },
    { id: '4x4', label: '4×4' },
    { id: '8x8', label: '8×8' },
  ];

  readonly curvePointsMeta: { id: 'start' | 'mid' | 'end'; label: string }[] = [
    { id: 'start', label: 'Início' },
    { id: 'mid', label: 'Meio' },
    { id: 'end', label: 'Fim' },
  ];

  private static loadSections(): Record<string, boolean> {
    try {
      return JSON.parse(localStorage.getItem(AppComponent.SECTIONS_KEY) || '{}');
    } catch {
      return {};
    }
  }

  /** Seções começam abertas; o estado de cada uma fica salvo no navegador. */
  isOpen(id: string): boolean {
    return this.openSections()[id] !== false;
  }

  toggleSection(id: string): void {
    this.openSections.update((m) => {
      const next = { ...m, [id]: !this.isOpen(id) };
      try { localStorage.setItem(AppComponent.SECTIONS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }

  /** Atualiza um campo numérico da camada (slider ou campo digitado), respeitando min/max. */
  patchNum(key: keyof EmitterLayer3D, raw: unknown, min: number, max: number): void {
    const v = Number(raw);
    if (raw === '' || raw === null || !Number.isFinite(v)) return; // campo vazio ou "-" enquanto digita
    this.state.updateActiveLayer({ [key]: Math.min(max, Math.max(min, v)) } as Partial<EmitterLayer3D>);
  }

  patchCurve(curve: 'size' | 'transparency', point: 'start' | 'mid' | 'end', raw: unknown, max: number): void {
    const layer = this.state.activeLayer();
    const v = Number(raw);
    if (!layer || raw === '' || raw === null || !Number.isFinite(v)) return;
    this.state.updateActiveLayer({ [curve]: { ...layer[curve], [point]: Math.min(max, Math.max(0, v)) } } as Partial<EmitterLayer3D>);
  }

  patchBool(key: 'additive' | 'lockedToPart' | 'flipbookStartRandom', value: boolean): void {
    this.state.updateActiveLayer({ [key]: value } as Partial<EmitterLayer3D>);
  }

  colorGradient(layer: EmitterLayer3D): string {
    return `linear-gradient(90deg, ${layer.color.start}, ${layer.color.end})`;
  }

  textureSummary(layer: EmitterLayer3D): string {
    if (!layer.textureId) return `preset ${layer.texturePreset}`;
    if (isRobloxAssetTexture(layer.textureId)) return layer.textureId.replace('rbxassetid://', 'rbx ');
    const asset = this.library.getByTextureId(layer.textureId);
    return asset ? asset.name : layer.textureId;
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
