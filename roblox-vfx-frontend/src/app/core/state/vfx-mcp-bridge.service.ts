import { Injectable, effect, signal } from '@angular/core';
import { VfxStateService } from './vfx-state.service';
import { CameraPreset } from '../engine/three-instanced-renderer';

@Injectable({ providedIn: 'root' })
export class VfxMcpBridgeService {
  readonly connected = signal(false);
  private ws: WebSocket | null = null;
  private captureHandler: (() => string) | null = null;
  private cameraHandler: ((preset: CameraPreset, distance: number, targetY: number) => void) | null = null;

  constructor(private readonly state: VfxStateService) {
    this.connect();

    effect(() => {
      const layers = this.state.layers();
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'STATE_SYNC', layers }));
      }
    });
  }

  registerCaptureHandler(fn: () => string): void {
    this.captureHandler = fn;
  }

  registerCameraHandler(fn: (preset: CameraPreset, distance: number, targetY: number) => void): void {
    this.cameraHandler = fn;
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
        this.cameraHandler(msg.preset, msg.distance ?? 16, msg.targetY ?? 2);
      } else if (msg.type === 'CAPTURE_PREVIEW' && this.captureHandler) {
        if (msg.triggerBurst) this.state.requestBurst('ALL');
        const wait = typeof msg.delayMs === 'number' ? msg.delayMs : (msg.triggerBurst ? 200 : 0);
        setTimeout(() => {
          const base64 = this.captureHandler!();
          this.ws?.send(JSON.stringify({ type: 'PREVIEW_RESULT', requestId: msg.requestId, base64 }));
        }, wait);
      }
    };
  }
}
