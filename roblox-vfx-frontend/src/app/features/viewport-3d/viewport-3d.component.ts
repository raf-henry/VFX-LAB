import { Component, ElementRef, NgZone, OnDestroy, AfterViewInit, ViewChild, effect, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { ThreeInstancedRenderer, CameraPreset } from '../../core/engine/three-instanced-renderer';
import { ParticleEngine3D, EngineStats } from '../../core/engine/particle-engine-3d';
import { buildLibraryMosaicBase64 } from '../../core/engine/canvas-diagnostics';
import {
  EmitterMotionMode,
  RigAnimationMode,
  RigAttachBone,
  SceneTheme,
} from '../../core/models/emitter-layer.model';
import { VfxStateService } from '../../core/state/vfx-state.service';
import { VfxMcpBridgeService } from '../../core/state/vfx-mcp-bridge.service';
import { VfxAssetLibraryService } from '../../core/state/vfx-asset-library.service';

@Component({
  selector: 'app-viewport-3d',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="relative w-full h-full bg-[#090c12] flex overflow-hidden">
      <!-- Main 3D Stage -->
      <div class="relative flex-1 h-full" (click)="onViewportClick($event)" [class.cursor-crosshair]="pinMode()">
        <canvas #canvas class="block w-full h-full"></canvas>

        <!-- Onion Skin Overlay Reference -->
        @if (referenceUrl() && referenceMode() === 'overlay') {
          <img [src]="referenceUrl()" alt="Referência Onion Skin"
            class="absolute inset-0 w-full h-full object-contain pointer-events-none select-none"
            [style.opacity]="referenceOpacity()" />
        }

        <!-- Feedback Pins -->
        @for (pin of state.annotations(); track pin.id; let idx = $index) {
          <div class="absolute -translate-x-1/2 -translate-y-1/2 z-20 group"
            [style.left.%]="pin.xPct" [style.top.%]="pin.yPct"
            (click)="$event.stopPropagation()">
            <div class="w-6 h-6 rounded-full bg-rose-500 border-2 border-white text-white text-[11px] font-bold flex items-center justify-center shadow-lg cursor-pointer">
              {{ idx + 1 }}
            </div>
            <div class="hidden group-hover:flex flex-col gap-1 absolute left-7 top-0 w-52 p-2 rounded bg-slate-950/95 border border-rose-500/60 text-[11px] text-slate-200 shadow-xl">
              <div class="flex justify-between items-center text-[10px] text-rose-300 font-mono">
                <span>Pin #{{ idx + 1 }} · t={{ pin.simTime }}s</span>
                <button (click)="state.removeAnnotation(pin.id)" class="text-slate-400 hover:text-rose-400">✕</button>
              </div>
              <span>{{ pin.note }}</span>
            </div>
          </div>
        }

        <!-- Top-left HUD -->
        <div class="absolute top-3 left-3 flex flex-wrap items-center gap-1.5 pointer-events-none font-mono text-xs z-10">
          <span class="px-2 py-1 rounded bg-slate-900/80 border border-slate-800 text-slate-300">
            FPS: <strong class="text-sky-400">{{ stats().fps }}</strong>
          </span>
          <span class="px-2 py-1 rounded bg-slate-900/80 border border-slate-800 text-slate-300">
            Partículas: <strong class="text-sky-400">{{ stats().totalParticles }}</strong>
          </span>
          <span class="px-2 py-1 rounded border"
            [ngClass]="mcp.connected() ? 'bg-emerald-950/80 border-emerald-700 text-emerald-300' : 'bg-slate-900/80 border-slate-800 text-slate-400'">
            MCP: {{ mcp.connected() ? 'Conectado' : 'Offline' }}
          </span>
        </div>

        <!-- Top-right Scene, Rig & Co-Creation Controls -->
        <div class="absolute top-3 right-3 flex flex-col items-end gap-1.5 text-xs z-10 max-w-[65%]" (click)="$event.stopPropagation()">
          <div class="flex flex-wrap items-center justify-end gap-1.5">
            <button (click)="toggleDebugOverlay()"
              class="px-2 py-1 rounded border transition-colors"
              [ngClass]="debugOverlay() ? 'bg-cyan-600 border-cyan-400 text-white font-semibold' : 'bg-slate-900/85 hover:bg-slate-800 border-slate-700 text-slate-300'">
              Debug: {{ debugOverlay() ? 'ON' : 'OFF' }}
            </button>

            <button (click)="toggleDummy()"
              class="px-2 py-1 rounded border transition-colors"
              [ngClass]="showDummy() ? 'bg-sky-600 border-sky-400 text-white font-semibold' : 'bg-slate-900/85 hover:bg-slate-800 border-slate-700 text-slate-300'">
              Dummy R15: {{ showDummy() ? 'ON' : 'OFF' }}
            </button>

            <button (click)="pinMode.set(!pinMode())"
              class="px-2 py-1 rounded border transition-colors"
              [ngClass]="pinMode() ? 'bg-rose-600 border-rose-400 text-white font-semibold' : 'bg-slate-900/85 hover:bg-slate-800 border-slate-700 text-slate-300'">
              Pin Feedback ({{ state.annotations().length }})
            </button>

            <label class="px-2 py-1 rounded border bg-slate-900/85 hover:bg-slate-800 border-slate-700 text-slate-300 cursor-pointer">
              Ref Img
              <input type="file" accept="image/*" class="hidden" (change)="onReferenceSelected($event)" />
            </label>
          </div>

          <div class="flex flex-wrap items-center justify-end gap-1.5">
            <div class="flex rounded overflow-hidden border border-slate-700 bg-slate-900/85">
              @for (m of motionModes; track m.id) {
                <button (click)="setMotion(m.id)"
                  class="px-2 py-0.5 text-[11px] transition-colors"
                  [ngClass]="motionMode() === m.id ? 'bg-indigo-600 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'">
                  {{ m.label }}
                </button>
              }
            </div>

            <div class="flex rounded overflow-hidden border border-slate-700 bg-slate-900/85">
              @for (th of themes; track th.id) {
                <button (click)="setTheme(th.id)"
                  class="px-2 py-0.5 text-[11px] transition-colors"
                  [ngClass]="theme() === th.id ? 'bg-amber-600 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'">
                  {{ th.label }}
                </button>
              }
            </div>
          </div>

          <!-- Rig Animation & Bone Attachment Bar (shown when Dummy R15 is ON) -->
          @if (showDummy()) {
            <div class="flex flex-wrap items-center justify-end gap-1.5 bg-slate-950/85 border border-slate-800 rounded px-2 py-1">
              <span class="text-[10px] text-slate-400 uppercase">Anim:</span>
              @for (anim of rigAnims; track anim.id) {
                <button (click)="setRigAnimation(anim.id)"
                  class="px-1.5 py-0.5 rounded text-[10px]"
                  [ngClass]="rigAnimation() === anim.id ? 'bg-sky-600 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'">
                  {{ anim.label }}
                </button>
              }
              <span class="text-[10px] text-slate-400 uppercase ml-1">Osso:</span>
              @for (b of rigBones; track b.id) {
                <button (click)="setAttachBone(b.id)"
                  class="px-1.5 py-0.5 rounded text-[10px]"
                  [ngClass]="attachBone() === b.id ? 'bg-emerald-600 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'">
                  {{ b.label }}
                </button>
              }
            </div>
          }

          <!-- Reference Controls Bar -->
          @if (referenceUrl()) {
            <div class="flex items-center gap-1.5 bg-slate-950/85 border border-slate-800 rounded px-2 py-1 text-[11px]">
              <span class="text-slate-400">Ref:</span>
              <button (click)="referenceMode.set('overlay')" class="px-1.5 py-0.5 rounded" [ngClass]="referenceMode() === 'overlay' ? 'bg-purple-600 text-white' : 'text-slate-300'">Overlay</button>
              <button (click)="referenceMode.set('side')" class="px-1.5 py-0.5 rounded" [ngClass]="referenceMode() === 'side' ? 'bg-purple-600 text-white' : 'text-slate-300'">Lado</button>
              @if (referenceMode() === 'overlay') {
                <input type="range" min="0.1" max="0.85" step="0.05" class="w-16" [ngModel]="referenceOpacity()" (ngModelChange)="referenceOpacity.set(+$event)" />
              }
              <button (click)="clearReference()" class="text-slate-400 hover:text-rose-400 px-1">✕</button>
            </div>
          }
        </div>

        <!-- Bottom-left Camera Presets -->
        <div class="absolute bottom-3 left-3 flex gap-1.5 z-10" (click)="$event.stopPropagation()">
          @for (angle of angles; track angle) {
            <button (click)="setCamera(angle)"
              class="px-2.5 py-1 text-xs rounded bg-slate-800/85 hover:bg-slate-700 border border-slate-700 text-slate-200">
              {{ angle }}
            </button>
          }
        </div>

        <!-- Bottom-right Playback & Slow-Motion -->
        <div class="absolute bottom-3 right-3 flex items-center gap-1.5 text-xs z-10" (click)="$event.stopPropagation()">
          <button (click)="togglePause()"
            class="px-2.5 py-1 rounded border font-semibold"
            [ngClass]="paused() ? 'bg-amber-600 border-amber-400 text-white' : 'bg-slate-800/85 hover:bg-slate-700 border-slate-700 text-slate-200'">
            {{ paused() ? '▶ Play' : '⏸ Pause' }}
          </button>
          @if (paused()) {
            <button (click)="stepFrame()"
              class="px-2 py-1 rounded bg-slate-800/85 hover:bg-slate-700 border border-slate-700 text-slate-200"
              title="Avançar 1 frame (1/60s)">
              +1f
            </button>
          }
          <div class="flex rounded overflow-hidden border border-slate-700 bg-slate-900/85">
            @for (spd of speeds; track spd) {
              <button (click)="setTimeScale(spd)"
                class="px-2 py-1 font-mono"
                [ngClass]="timeScale() === spd ? 'bg-sky-600 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'">
                {{ spd }}x
              </button>
            }
          </div>
        </div>
      </div>

      <!-- Side-by-side Reference Panel -->
      @if (referenceUrl() && referenceMode() === 'side') {
        <div class="w-72 h-full border-l border-slate-800 bg-slate-950 flex flex-col">
          <div class="px-3 py-2 border-b border-slate-800 flex justify-between items-center text-xs text-slate-300">
            <span>Referência Visual</span>
            <button (click)="clearReference()" class="text-slate-400 hover:text-rose-400">✕</button>
          </div>
          <div class="flex-1 p-2 flex items-center justify-center overflow-hidden">
            <img [src]="referenceUrl()" alt="Referência Visual" class="max-w-full max-h-full object-contain rounded" />
          </div>
        </div>
      }
    </div>
  `,
})
export class Viewport3dComponent implements AfterViewInit, OnDestroy {
  @ViewChild('canvas', { static: true }) canvasRef!: ElementRef<HTMLCanvasElement>;

  readonly stats = signal<EngineStats>({ totalParticles: 0, fps: 60 });
  readonly angles: CameraPreset[] = ['isometric', 'front', 'top', 'side', 'low'];
  readonly speeds = [0.1, 0.25, 0.5, 1, 2];
  readonly motionModes: { id: EmitterMotionMode; label: string }[] = [
    { id: 'static', label: 'Parado' },
    { id: 'orbit', label: 'Órbita' },
    { id: 'line', label: 'Linha' },
    { id: 'figure8', label: '8' },
  ];
  readonly themes: { id: SceneTheme; label: string }[] = [
    { id: 'night', label: 'Noite' },
    { id: 'dusk', label: 'Dusk' },
    { id: 'day', label: 'Dia' },
    { id: 'neutral', label: 'Neutro' },
  ];
  readonly rigAnims: { id: RigAnimationMode; label: string }[] = [
    { id: 'none', label: 'Off' },
    { id: 'idle', label: 'Idle' },
    { id: 'punch', label: 'Soco' },
    { id: 'dash', label: 'Dash' },
    { id: 'cast', label: 'Cast' },
  ];
  readonly rigBones: { id: RigAttachBone; label: string }[] = [
    { id: 'none', label: 'Livre' },
    { id: 'HumanoidRootPart', label: 'Torso' },
    { id: 'RightHand', label: 'Mão Dir' },
    { id: 'LeftHand', label: 'Mão Esq' },
    { id: 'Head', label: 'Cabeça' },
  ];

  readonly showDummy = signal(false);
  readonly debugOverlay = signal(false);
  readonly motionMode = signal<EmitterMotionMode>('static');
  readonly rigAnimation = signal<RigAnimationMode>('none');
  readonly attachBone = signal<RigAttachBone>('none');
  readonly theme = signal<SceneTheme>('night');
  readonly paused = signal(false);
  readonly timeScale = signal(1);

  readonly pinMode = signal(false);
  readonly referenceUrl = signal<string | null>(null);
  readonly referenceMode = signal<'overlay' | 'side'>('overlay');
  readonly referenceOpacity = signal(0.35);
  private referenceImgEl: HTMLImageElement | null = null;

  private renderer!: ThreeInstancedRenderer;
  private engine!: ParticleEngine3D;
  private burstSub?: Subscription;
  private resizeObserver?: ResizeObserver;

  constructor(
    private readonly ngZone: NgZone,
    public readonly state: VfxStateService,
    public readonly mcp: VfxMcpBridgeService,
    private readonly library: VfxAssetLibraryService
  ) {
    effect(() => {
      const layers = this.state.layers();
      const libReady = this.library.loaded();
      if (this.engine && (libReady || layers.length >= 0)) {
        this.engine.syncLayers(layers);
      }
    });
  }

  ngAfterViewInit(): void {
    const canvas = this.canvasRef.nativeElement;
    this.renderer = new ThreeInstancedRenderer(canvas);
    this.renderer.setLibraryUrlResolver((id) => this.library.getUrlForTextureId(id));
    this.engine = new ParticleEngine3D(this.renderer, (s) => this.stats.set(s));
    this.engine.syncLayers(this.state.layers());

    this.mcp.registerCaptureHandler((opts) =>
      this.renderer.captureFrameWithMetrics({
        debugOverlay: opts?.debugOverlay,
        referenceImg: opts?.includeReference ? this.referenceImgEl : null,
        referenceOpacity: this.referenceOpacity(),
      })
    );
    this.mcp.registerTelemetryHandler(() => this.engine.getTelemetry());
    this.mcp.registerTimelineHandler({
      prepare: () => this.renderer.preloadLayerTextures(this.state.layers()),
      burst: () => {
        this.engine.syncLayers(this.state.layers());
        this.engine.emitAll();
      },
      advanceMs: (ms) => this.engine.advance(ms / 1000),
    });
    this.mcp.registerCameraHandler((p, d, y) => this.renderer.setCameraAngle(p, d, y));
    this.mcp.registerCatalogHandler(async (filter) => {
      let list = this.library.assets();
      if (filter?.pack && filter.pack !== 'all') {
        list = list.filter((a) => a.pack === filter.pack);
      }
      if (filter?.category && filter.category !== 'all') {
        list = list.filter((a) => a.category === filter.category);
      }
      const totalAvailable = list.length;
      const limit = Math.max(4, Math.min(24, filter?.limit ?? 16));
      const slice = list.slice(0, limit);
      const mosaic = await buildLibraryMosaicBase64(slice);
      return {
        ...mosaic,
        totalAvailable,
        categories: this.library.categories(),
      };
    });
    this.mcp.registerTextureGenHandler((spec) => this.renderer.registerProceduralTexture(spec));
    this.mcp.registerSceneOptionsHandler((opts) => {
      if (typeof opts.showDummy === 'boolean') {
        this.showDummy.set(opts.showDummy);
        this.renderer.setDummyVisible(opts.showDummy);
      }
      if (typeof opts.debugOverlay === 'boolean') {
        this.debugOverlay.set(opts.debugOverlay);
        this.renderer.setDebugOverlay(opts.debugOverlay);
      }
      if (opts.motionMode) {
        this.motionMode.set(opts.motionMode);
        this.engine.setMotionMode(opts.motionMode);
      }
      if (opts.rigAnimation) {
        this.setRigAnimation(opts.rigAnimation);
      }
      if (opts.attachBone) {
        this.setAttachBone(opts.attachBone);
      }
      if (opts.theme) {
        this.theme.set(opts.theme);
        this.renderer.setTheme(opts.theme);
      }
      if (typeof opts.paused === 'boolean') {
        this.paused.set(opts.paused);
        this.engine.setPaused(opts.paused);
      }
      if (typeof opts.timeScale === 'number') {
        this.timeScale.set(opts.timeScale);
        this.engine.setTimeScale(opts.timeScale);
      }
    });

    this.burstSub = this.state.burst$.subscribe((target) => {
      this.engine.syncLayers(this.state.layers());
      if (target === 'ALL') this.engine.emitAll();
    });

    this.resizeObserver = new ResizeObserver(() => {
      this.renderer.resize(canvas.clientWidth, canvas.clientHeight);
    });
    this.resizeObserver.observe(canvas);

    this.ngZone.runOutsideAngular(() => this.engine.start());
  }

  onViewportClick(event: MouseEvent): void {
    if (!this.pinMode()) return;
    const rect = this.canvasRef.nativeElement.getBoundingClientRect();
    const xPct = ((event.clientX - rect.left) / Math.max(1, rect.width)) * 100;
    const yPct = ((event.clientY - rect.top) / Math.max(1, rect.height)) * 100;
    const note = window.prompt('Comentário de feedback para a IA neste ponto:');
    if (note && note.trim()) {
      this.state.addAnnotation(xPct, yPct, note, this.engine.getSimTime());
    }
  }

  onReferenceSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result as string;
      this.referenceUrl.set(url);
      const img = new Image();
      img.src = url;
      this.referenceImgEl = img;
    };
    reader.readAsDataURL(file);
    input.value = '';
  }

  clearReference(): void {
    this.referenceUrl.set(null);
    this.referenceImgEl = null;
  }

  setCamera(preset: CameraPreset): void {
    this.renderer?.setCameraAngle(preset, 16, 2.5);
  }

  toggleDummy(): void {
    const next = !this.showDummy();
    this.showDummy.set(next);
    this.renderer?.setDummyVisible(next);
  }

  toggleDebugOverlay(): void {
    const next = !this.debugOverlay();
    this.debugOverlay.set(next);
    this.renderer?.setDebugOverlay(next);
  }

  setMotion(mode: EmitterMotionMode): void {
    this.motionMode.set(mode);
    this.engine?.setMotionMode(mode);
  }

  setRigAnimation(mode: RigAnimationMode): void {
    if (mode !== 'none' && !this.showDummy()) {
      this.showDummy.set(true);
      this.renderer?.setDummyVisible(true);
    }
    this.rigAnimation.set(mode);
    this.renderer?.setRigAnimation(mode);
  }

  setAttachBone(bone: RigAttachBone): void {
    if (bone !== 'none' && !this.showDummy()) {
      this.showDummy.set(true);
      this.renderer?.setDummyVisible(true);
    }
    this.attachBone.set(bone);
    this.engine?.setAttachBone(bone);
  }

  setTheme(t: SceneTheme): void {
    this.theme.set(t);
    this.renderer?.setTheme(t);
  }

  togglePause(): void {
    const next = !this.paused();
    this.paused.set(next);
    this.engine?.setPaused(next);
  }

  stepFrame(): void {
    this.engine?.stepFrame();
  }

  setTimeScale(scale: number): void {
    this.timeScale.set(scale);
    this.engine?.setTimeScale(scale);
  }

  ngOnDestroy(): void {
    this.burstSub?.unsubscribe();
    this.resizeObserver?.disconnect();
    this.engine?.dispose();
  }
}
