import { Component, ElementRef, NgZone, OnDestroy, AfterViewInit, ViewChild, effect, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { ThreeInstancedRenderer, CameraPreset } from '../../core/engine/three-instanced-renderer';
import { ParticleEngine3D, EngineStats } from '../../core/engine/particle-engine-3d';
import { VfxStateService } from '../../core/state/vfx-state.service';
import { VfxMcpBridgeService } from '../../core/state/vfx-mcp-bridge.service';

@Component({
  selector: 'app-viewport-3d',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="relative w-full h-full bg-[#090c12]">
      <canvas #canvas class="block w-full h-full"></canvas>

      <div class="absolute top-3 left-3 flex items-center gap-2 pointer-events-none font-mono text-xs">
        <span class="px-2.5 py-1 rounded bg-slate-900/80 border border-slate-800 text-slate-300">
          FPS: <strong class="text-sky-400">{{ stats().fps }}</strong>
        </span>
        <span class="px-2.5 py-1 rounded bg-slate-900/80 border border-slate-800 text-slate-300">
          Partículas: <strong class="text-sky-400">{{ stats().totalParticles }}</strong>
        </span>
        <span class="px-2.5 py-1 rounded border"
          [ngClass]="mcp.connected() ? 'bg-emerald-950/80 border-emerald-700 text-emerald-300' : 'bg-slate-900/80 border-slate-800 text-slate-400'">
          MCP: {{ mcp.connected() ? 'Conectado' : 'Offline' }}
        </span>
      </div>

      <div class="absolute bottom-3 left-3 flex gap-1.5">
        @for (angle of angles; track angle) {
          <button (click)="setCamera(angle)"
            class="px-2.5 py-1 text-xs rounded bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-slate-200">
            {{ angle }}
          </button>
        }
      </div>
    </div>
  `,
})
export class Viewport3dComponent implements AfterViewInit, OnDestroy {
  @ViewChild('canvas', { static: true }) canvasRef!: ElementRef<HTMLCanvasElement>;

  readonly stats = signal<EngineStats>({ totalParticles: 0, fps: 60 });
  readonly angles: CameraPreset[] = ['isometric', 'front', 'top', 'side', 'low'];

  private renderer!: ThreeInstancedRenderer;
  private engine!: ParticleEngine3D;
  private burstSub?: Subscription;
  private resizeObserver?: ResizeObserver;

  constructor(
    private readonly ngZone: NgZone,
    private readonly state: VfxStateService,
    public readonly mcp: VfxMcpBridgeService
  ) {
    effect(() => {
      const layers = this.state.layers();
      if (this.engine) this.engine.syncLayers(layers);
    });
  }

  ngAfterViewInit(): void {
    const canvas = this.canvasRef.nativeElement;
    this.renderer = new ThreeInstancedRenderer(canvas);
    this.engine = new ParticleEngine3D(this.renderer, (s) => this.stats.set(s));
    this.engine.syncLayers(this.state.layers());

    this.mcp.registerCaptureHandler(() => this.renderer.capturePreviewBase64());
    this.mcp.registerCameraHandler((p, d, y) => this.renderer.setCameraAngle(p, d, y));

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

  setCamera(preset: CameraPreset): void {
    this.renderer?.setCameraAngle(preset, 16, 2);
  }

  ngOnDestroy(): void {
    this.burstSub?.unsubscribe();
    this.resizeObserver?.disconnect();
    this.engine?.dispose();
  }
}
