import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EmitterLayer3D, Particle3D } from '../models/emitter-layer.model';

const MAX_PARTICLES_PER_LAYER = 1000;
export type CameraPreset = 'front' | 'top' | 'isometric' | 'side' | 'low';

interface LayerMeshBundle {
  mesh: THREE.InstancedMesh;
  geometry: THREE.PlaneGeometry;
  material: THREE.ShaderMaterial;
  alphaAttr: THREE.InstancedBufferAttribute;
  additive: boolean;
}

const PARTICLE_VERT_SHADER = `
  attribute float instanceAlpha;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vUv = uv;
    #ifdef USE_INSTANCING_COLOR
      vColor = instanceColor;
    #else
      vColor = vec3(1.0);
    #endif
    vAlpha = instanceAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

const PARTICLE_FRAG_SHADER = `
  uniform sampler2D uMap;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    float outAlpha = tex.a * vAlpha;
    if (outAlpha <= 0.001) discard;
    gl_FragColor = vec4(vColor * tex.rgb, outAlpha);
  }
`;

export class ThreeInstancedRenderer {
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;

  private sharedTexture: THREE.CanvasTexture;
  private layerBundles = new Map<string, LayerMeshBundle>();

  private captureCanvas = document.createElement('canvas');
  private captureCtx = this.captureCanvas.getContext('2d')!;

  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpBasis = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpVel = new THREE.Vector3();
  private readonly tmpToCam = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpNormal = new THREE.Vector3();
  private readonly tmpColorStart = new THREE.Color();
  private readonly tmpColorEnd = new THREE.Color();
  private readonly tmpColorOut = new THREE.Color();

  constructor(canvas: HTMLCanvasElement) {
    this.scene.background = new THREE.Color(0x090c12);
    this.camera = new THREE.PerspectiveCamera(55, canvas.clientWidth / canvas.clientHeight, 0.1, 200);
    this.camera.position.set(0, 6, 16);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.target.set(0, 2, 0);

    const grid = new THREE.GridHelper(30, 30, 0x1e293b, 0x0f172a);
    this.scene.add(grid);
    this.sharedTexture = this.createSoftGlowTexture();
  }

  private createSoftGlowTexture(): THREE.CanvasTexture {
    const size = 64;
    const c = document.createElement('canvas'); c.width = c.height = size;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.4, 'rgba(255,255,255,0.65)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, size, size);
    return new THREE.CanvasTexture(c);
  }

  private getOrCreateBundle(layer: EmitterLayer3D): LayerMeshBundle {
    let bundle = this.layerBundles.get(layer.id);
    if (!bundle) {
      const geometry = new THREE.PlaneGeometry(1, 1);
      const alphaArray = new Float32Array(MAX_PARTICLES_PER_LAYER);
      alphaArray.fill(1);
      const alphaAttr = new THREE.InstancedBufferAttribute(alphaArray, 1);
      alphaAttr.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('instanceAlpha', alphaAttr);

      const material = new THREE.ShaderMaterial({
        uniforms: { uMap: { value: this.sharedTexture } },
        vertexShader: PARTICLE_VERT_SHADER,
        fragmentShader: PARTICLE_FRAG_SHADER,
        transparent: true,
        depthWrite: false,
        blending: layer.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        side: THREE.DoubleSide,
      });

      const mesh = new THREE.InstancedMesh(geometry, material, MAX_PARTICLES_PER_LAYER);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      for (let i = 0; i < MAX_PARTICLES_PER_LAYER; i++) {
        mesh.setColorAt(i, this.tmpColorOut.set(0xffffff));
      }
      this.scene.add(mesh);
      bundle = { mesh, geometry, material, alphaAttr, additive: layer.additive };
      this.layerBundles.set(layer.id, bundle);
    }
    if (bundle.additive !== layer.additive) {
      bundle.additive = layer.additive;
      bundle.material.blending = layer.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
      bundle.material.needsUpdate = true;
    }
    return bundle;
  }

  syncRemovedLayers(activeIds: Set<string>): void {
    for (const [id, bundle] of this.layerBundles.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(bundle.mesh);
        bundle.geometry.dispose();
        bundle.material.dispose();
        bundle.mesh.dispose();
        this.layerBundles.delete(id);
      }
    }
  }

  updateLayerInstances(layer: EmitterLayer3D, particles: Particle3D[], activeCount: number): void {
    const bundle = this.getOrCreateBundle(layer);
    const { mesh, alphaAttr } = bundle;
    if (!layer.visible || activeCount === 0) { mesh.count = 0; return; }
    const count = Math.min(activeCount, MAX_PARTICLES_PER_LAYER);
    mesh.count = count;
    this.tmpColorStart.set(layer.color.start);
    this.tmpColorEnd.set(layer.color.end);
    const stretch = Math.pow(1.6, layer.squash);
    const alignVelocity = Math.abs(layer.squash) > 0.05;
    const alphaArray = alphaAttr.array as Float32Array;

    for (let i = 0; i < count; i++) {
      const p = particles[i];
      const t = Math.min(1, Math.max(0, p.age / p.lifetime));
      const size = t <= 0.5
        ? layer.size.start + (layer.size.mid - layer.size.start) * (t * 2)
        : layer.size.mid + (layer.size.end - layer.size.mid) * ((t - 0.5) * 2);

      this.tmpPos.set(p.x, p.y, p.z);

      let usedVelocityOrient = false;
      if (alignVelocity) {
        const speedSq = p.vx * p.vx + p.vy * p.vy + p.vz * p.vz;
        if (speedSq > 1e-4) {
          this.tmpVel.set(p.vx, p.vy, p.vz).multiplyScalar(1 / Math.sqrt(speedSq));
          this.tmpToCam.subVectors(this.camera.position, this.tmpPos).normalize();
          this.tmpUp.crossVectors(this.tmpToCam, this.tmpVel);
          if (this.tmpUp.lengthSq() > 1e-5) {
            this.tmpUp.normalize();
            this.tmpNormal.crossVectors(this.tmpVel, this.tmpUp).normalize();
            this.tmpBasis.makeBasis(this.tmpVel, this.tmpUp, this.tmpNormal);
            this.tmpQuat.setFromRotationMatrix(this.tmpBasis);
            usedVelocityOrient = true;
          }
        }
      }
      if (!usedVelocityOrient) {
        this.tmpQuat.copy(this.camera.quaternion);
      }

      this.tmpScale.set(Math.max(0.01, size * stretch), Math.max(0.01, size / stretch), 1);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      mesh.setMatrixAt(i, this.tmpMatrix);

      const alpha = t < 0.8 ? 1 - t * 0.25 : ((1 - t) / 0.2) * 0.8;
      alphaArray[i] = Math.max(0, Math.min(1, alpha));
      this.tmpColorOut.lerpColors(this.tmpColorStart, this.tmpColorEnd, t);
      mesh.setColorAt(i, this.tmpColorOut);
    }

    mesh.instanceMatrix.needsUpdate = true;
    alphaAttr.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  setCameraAngle(preset: CameraPreset, distance = 16, targetY = 2): void {
    const directions: Record<CameraPreset, [number, number, number]> = {
      front: [0, 0.15, 1], side: [1, 0.15, 0], top: [0, 1, 0.001], isometric: [0.7, 0.55, 0.7], low: [0.35, -0.2, 0.95],
    };
    const [dx, dy, dz] = directions[preset] ?? directions.isometric;
    const dir = this.tmpPos.set(dx, dy, dz).normalize().multiplyScalar(distance);
    this.controls.target.set(0, targetY, 0);
    this.camera.position.set(dir.x, targetY + dir.y, dir.z);
    const prevDamping = this.controls.enableDamping;
    this.controls.enableDamping = false; this.controls.update(); this.controls.enableDamping = prevDamping;
    this.renderer.render(this.scene, this.camera);
  }

  capturePreviewBase64(maxWidth = 768): string {
    this.render();
    const src = this.renderer.domElement;
    const scale = Math.min(1, maxWidth / src.width);
    const w = Math.round(src.width * scale), h = Math.round(src.height * scale);
    if (this.captureCanvas.width !== w || this.captureCanvas.height !== h) {
      this.captureCanvas.width = w; this.captureCanvas.height = h;
    }
    this.captureCtx.drawImage(src, 0, 0, w, h);
    return this.captureCanvas.toDataURL('image/jpeg', 0.82).split(',')[1];
  }

  render(): void { this.controls.update(); this.renderer.render(this.scene, this.camera); }
  resize(w: number, h: number): void { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.renderer.setSize(w, h, false); }
  dispose(): void { this.syncRemovedLayers(new Set()); this.sharedTexture.dispose(); this.controls.dispose(); this.renderer.dispose(); }
}
