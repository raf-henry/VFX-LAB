import { Injectable, effect, signal } from '@angular/core';
import { VfxStateService } from './vfx-state.service';
import { CameraPreset } from '../engine/three-instanced-renderer';
import { EngineTelemetry } from '../engine/particle-engine-3d';
import {
  buildContactSheetBase64,
  buildDiffComparisonBase64,
  ContactSheetFrameInput,
  FramePixelMetrics,
} from '../engine/canvas-diagnostics';
import {
  EmitterMotionMode,
  ProceduralTextureSpec,
  RigAnimationMode,
  RigAttachBone,
  SceneTheme,
} from '../models/emitter-layer.model';

export interface SceneOptionsPatch {
  showDummy?: boolean;
  debugOverlay?: boolean;
  motionMode?: EmitterMotionMode;
  rigAnimation?: RigAnimationMode;
  attachBone?: RigAttachBone;
  theme?: SceneTheme;
  paused?: boolean;
  timeScale?: number;
}

export interface CaptureFrameOutput {
  base64: string;
  canvas: HTMLCanvasElement;
  pixelMetrics: FramePixelMetrics;
}

@Injectable({ providedIn: 'root' })
export class VfxMcpBridgeService {
  readonly connected = signal(false);
  private ws: WebSocket | null = null;
  private captureHandler: ((opts?: { debugOverlay?: boolean; includeReference?: boolean }) => CaptureFrameOutput) | null = null;
  private telemetryHandler: (() => EngineTelemetry) | null = null;
  private cameraHandler: ((preset: CameraPreset, distance: number, targetY: number) => void) | null = null;
  private sceneOptionsHandler: ((opts: SceneOptionsPatch) => void) | null = null;
  private catalogHandler: ((filter?: { category?: string; pack?: string; limit?: number }) => Promise<{ base64: string; catalog: unknown[]; totalAvailable: number; categories: string[] }>) | null = null;
  private textureGenHandler: ((spec: ProceduralTextureSpec) => { key: string; pngBase64: string }) | null = null;

  private lastSnapshotBase64: string | null = null;
  private lastSnapshotTelemetry: (EngineTelemetry & FramePixelMetrics) | null = null;

  constructor(private readonly state: VfxStateService) {
    this.connect();

    effect(() => {
      const layers = this.state.layers();
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'STATE_SYNC', layers }));
      }
    });

    effect(() => {
      const annotations = this.state.annotations();
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ANNOTATIONS_SYNC', annotations }));
      }
    });
  }

  registerCaptureHandler(fn: (opts?: { debugOverlay?: boolean; includeReference?: boolean }) => CaptureFrameOutput): void {
    this.captureHandler = fn;
  }

  registerTelemetryHandler(fn: () => EngineTelemetry): void {
    this.telemetryHandler = fn;
  }

  registerCameraHandler(fn: (preset: CameraPreset, distance: number, targetY: number) => void): void {
    this.cameraHandler = fn;
  }

  registerSceneOptionsHandler(fn: (opts: SceneOptionsPatch) => void): void {
    this.sceneOptionsHandler = fn;
  }

  registerCatalogHandler(fn: (filter?: { category?: string; pack?: string; limit?: number }) => Promise<{ base64: string; catalog: unknown[]; totalAvailable: number; categories: string[] }>): void {
    this.catalogHandler = fn;
  }

  registerTextureGenHandler(fn: (spec: ProceduralTextureSpec) => { key: string; pngBase64: string }): void {
    this.textureGenHandler = fn;
  }

  private connect(): void {
    try {
      this.ws = new WebSocket('ws://127.0.0.1:8765');
    } catch {
      setTimeout(() => this.connect(), 3000);
      return;
    }

    this.ws.onopen = () => {
      this.connected.set(true);
      this.ws?.send(JSON.stringify({ type: 'STATE_SYNC', layers: this.state.layers() }));
      this.ws?.send(JSON.stringify({ type: 'ANNOTATIONS_SYNC', annotations: this.state.annotations() }));
    };

    this.ws.onclose = () => {
      this.connected.set(false);
      setTimeout(() => this.connect(), 2500);
    };

    this.ws.onmessage = (event) => {
      let msg: any;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'SET_LAYERS' && Array.isArray(msg.layers)) {
        this.state.setAllLayers(msg.layers);
        if (msg.triggerBurst) this.state.requestBurst('ALL');
      } else if (msg.type === 'UPDATE_LAYER' && msg.identifier && msg.patch) {
        this.state.updateLayerByIdentifier(msg.identifier, msg.patch);
      } else if (msg.type === 'TRIGGER_BURST') {
        this.state.requestBurst('ALL');
      } else if (msg.type === 'SET_CAMERA' && this.cameraHandler) {
        this.cameraHandler(msg.preset, msg.distance ?? 16, msg.targetY ?? 2.5);
      } else if (msg.type === 'SET_SCENE_OPTIONS' && msg.options && this.sceneOptionsHandler) {
        this.sceneOptionsHandler(msg.options);
      } else if (msg.type === 'CLEAR_ANNOTATIONS') {
        this.state.clearAnnotations();
      } else if (msg.type === 'CAPTURE_PREVIEW' && this.captureHandler) {
        if (msg.triggerBurst) this.state.requestBurst('ALL');
        const wait = typeof msg.delayMs === 'number' ? msg.delayMs : (msg.triggerBurst ? 200 : 0);
        setTimeout(() => {
          const cap = this.captureHandler!({
            debugOverlay: Boolean(msg.debugOverlay),
            includeReference: Boolean(msg.includeReference),
          });
          const eng = this.telemetryHandler ? this.telemetryHandler() : null;
          const merged = eng ? { ...eng, ...cap.pixelMetrics } : cap.pixelMetrics;
          this.lastSnapshotBase64 = cap.base64;
          if (eng) this.lastSnapshotTelemetry = { ...eng, ...cap.pixelMetrics };
          this.ws?.send(JSON.stringify({
            type: 'PREVIEW_RESULT',
            requestId: msg.requestId,
            base64: cap.base64,
            telemetry: merged,
          }));
        }, wait);
      } else if (msg.type === 'CAPTURE_SEQUENCE' && this.captureHandler && Array.isArray(msg.delaysMs)) {
        const sortedDelays: number[] = [...msg.delaysMs].sort((a, b) => a - b);
        if (msg.triggerBurst !== false) this.state.requestBurst('ALL');
        const sheetInputs: ContactSheetFrameInput[] = [];
        const frameStats: { delayMs: number; telemetry: unknown }[] = [];
        let completed = 0;

        sortedDelays.forEach((delay, index) => {
          setTimeout(() => {
            const cap = this.captureHandler!({
              debugOverlay: Boolean(msg.debugOverlay),
              includeReference: Boolean(msg.includeReference),
            });
            const eng = this.telemetryHandler ? this.telemetryHandler() : null;
            const merged = eng ? { ...eng, ...cap.pixelMetrics } : cap.pixelMetrics;

            sheetInputs[index] = {
              delayMs: delay,
              canvas: cap.canvas,
              totalParticles: eng?.totalParticles ?? 0,
              clippingPct: cap.pixelMetrics.clippingPct,
            };
            frameStats[index] = { delayMs: delay, telemetry: merged };
            completed++;

            if (completed === sortedDelays.length) {
              const contactSheetBase64 = buildContactSheetBase64(sheetInputs);
              this.ws?.send(JSON.stringify({
                type: 'SEQUENCE_RESULT',
                requestId: msg.requestId,
                contactSheetBase64,
                frames: frameStats,
              }));
            }
          }, Math.max(0, delay));
        });
      } else if (msg.type === 'COMPARE_SNAPSHOT' && this.captureHandler) {
        if (msg.triggerBurst) this.state.requestBurst('ALL');
        const wait = typeof msg.delayMs === 'number' ? msg.delayMs : (msg.triggerBurst ? 200 : 0);
        setTimeout(async () => {
          const cap = this.captureHandler!({ debugOverlay: Boolean(msg.debugOverlay) });
          const eng = this.telemetryHandler ? this.telemetryHandler() : null;
          const afterTelemetry = eng ? { ...eng, ...cap.pixelMetrics } : null;
          const beforeTelemetry = this.lastSnapshotTelemetry;

          const deltaClip = beforeTelemetry && afterTelemetry
            ? (afterTelemetry.clippingPct - beforeTelemetry.clippingPct).toFixed(1)
            : 'n/a';
          const deltaPart = beforeTelemetry && afterTelemetry
            ? (afterTelemetry.totalParticles - beforeTelemetry.totalParticles)
            : 'n/a';
          const summary = `DIFF A/B | Δ partículas: ${deltaPart} | Δ clipping: ${deltaClip}% | cobertura: ${cap.pixelMetrics.coveragePct}%`;

          const diffBase64 = this.lastSnapshotBase64
            ? await buildDiffComparisonBase64(this.lastSnapshotBase64, cap.canvas, summary)
            : cap.base64;

          this.lastSnapshotBase64 = cap.base64;
          this.lastSnapshotTelemetry = afterTelemetry;

          this.ws?.send(JSON.stringify({
            type: 'DIFF_RESULT',
            requestId: msg.requestId,
            base64: diffBase64,
            hadPrevious: Boolean(beforeTelemetry),
            before: beforeTelemetry,
            after: afterTelemetry,
          }));
        }, wait);
      } else if (msg.type === 'GET_TEXTURE_CATALOG' && this.catalogHandler) {
        this.catalogHandler({ category: msg.category, pack: msg.pack, limit: msg.limit }).then((res) => {
          this.ws?.send(JSON.stringify({
            type: 'TEXTURE_CATALOG_RESULT',
            requestId: msg.requestId,
            ...res,
          }));
        });
      } else if (msg.type === 'GENERATE_TEXTURE' && msg.spec && this.textureGenHandler) {
        const res = this.textureGenHandler(msg.spec);
        this.state.registerCustomTextureName(res.key);
        this.ws?.send(JSON.stringify({
          type: 'TEXTURE_GEN_RESULT',
          requestId: msg.requestId,
          ...res,
        }));
      }
    };
  }
}
