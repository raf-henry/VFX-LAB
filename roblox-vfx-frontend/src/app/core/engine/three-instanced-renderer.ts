import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  EmissionShape,
  EmitterLayer3D,
  FLIPBOOK_GRID,
  flipbookFrame,
  Particle3D,
  ProceduralTextureSpec,
  RigAnimationMode,
  RigAttachBone,
  SceneTheme,
  TexturePreset,
} from '../models/emitter-layer.model';
import { isRobloxAssetTexture, resolveRobloxImageUrl } from './roblox-thumbnails';
import {
  analyzeCanvasPixels,
  buildTextureCatalogBase64,
  FramePixelMetrics,
  generateProceduralMaskCanvas,
} from './canvas-diagnostics';

const MAX_PARTICLES_PER_LAYER = 1000;
export type CameraPreset = 'front' | 'top' | 'isometric' | 'side' | 'low';

interface LayerMeshBundle {
  mesh: THREE.InstancedMesh;
  geometry: THREE.PlaneGeometry;
  material: THREE.ShaderMaterial;
  alphaAttr: THREE.InstancedBufferAttribute;
  frameAttr: THREE.InstancedBufferAttribute;
  additive: boolean;
  textureKey: string;
}

interface RigPartRef {
  obj: THREE.Object3D;
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
}

const PARTICLE_VERT_SHADER = `
  attribute float instanceAlpha;
  attribute float instanceFrame;
  uniform float uGrid;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    // Flipbook: quadro 0 = célula superior esquerda, leitura por linhas (igual ao Roblox).
    float col = mod(instanceFrame, uGrid);
    float row = floor(instanceFrame / uGrid);
    vUv = (uv + vec2(col, uGrid - 1.0 - row)) / uGrid;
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

const THEME_CONFIG: Record<SceneTheme, { bg: number; gridCenter: number; gridLines: number }> = {
  night: { bg: 0x090c12, gridCenter: 0x1e293b, gridLines: 0x0f172a },
  dusk: { bg: 0x1a1329, gridCenter: 0x4c1d95, gridLines: 0x2e1065 },
  day: { bg: 0x7da7c9, gridCenter: 0x475569, gridLines: 0x64748b },
  neutral: { bg: 0x262a33, gridCenter: 0x475569, gridLines: 0x334155 },
};

export class ThreeInstancedRenderer {
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private controls: OrbitControls;

  private currentTheme: SceneTheme = 'night';
  private grid!: THREE.GridHelper;
  private dummyGroup: THREE.Group;
  private rigParts = new Map<string, RigPartRef>();
  private rigAnimMode: RigAnimationMode = 'none';
  private rigAnimTime = 0;

  private emitterMarker: THREE.Mesh;
  private debugOverlayGroup: THREE.Group;
  private bboxBox = new THREE.Box3(new THREE.Vector3(-0.5, 2, -0.5), new THREE.Vector3(0.5, 3, 0.5));
  private bboxHelper: THREE.Box3Helper;
  private emitArrow: THREE.ArrowHelper;
  private shapeWireframe: THREE.LineSegments | null = null;
  private currentShapeWireKey = '';

  private textures = new Map<string, THREE.Texture>();
  private textureCanvases = new Map<string, HTMLCanvasElement>();
  private customTextureNames: string[] = [];
  private textureLoader = new THREE.TextureLoader();
  private pendingTextureLoads = new Set<Promise<void>>();
  private libraryUrlResolver: ((textureId: string) => string | null) | null = null;
  private layerBundles = new Map<string, LayerMeshBundle>();

  private captureCanvas = document.createElement('canvas');
  private captureCtx = this.captureCanvas.getContext('2d', { willReadFrequently: true })!;

  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpBasis = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpRotQuat = new THREE.Quaternion();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private readonly tmpVel = new THREE.Vector3();
  private readonly tmpToCam = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpNormal = new THREE.Vector3();
  private readonly tmpColorStart = new THREE.Color();
  private readonly tmpColorEnd = new THREE.Color();
  private readonly tmpColorOut = new THREE.Color();
  private readonly tmpWorldPos = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.camera = new THREE.PerspectiveCamera(55, canvas.clientWidth / canvas.clientHeight, 0.1, 200);
    this.camera.position.set(0, 6, 16);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.target.set(0, 2.5, 0);

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.9);
    const dir = new THREE.DirectionalLight(0xffffff, 0.75);
    dir.position.set(6, 12, 8);
    this.scene.add(hemi, dir);

    this.setTheme('night');

    this.dummyGroup = this.createR15Dummy();
    this.dummyGroup.visible = false;
    this.scene.add(this.dummyGroup);
    this.loadCustomRobloxRig();

    this.emitterMarker = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true })
    );
    this.emitterMarker.visible = false;
    this.scene.add(this.emitterMarker);

    // Diagnostic Overlay (BBox + 5.3-stud Ruler + Emission Vector + Shape Wireframe)
    this.debugOverlayGroup = new THREE.Group();
    this.debugOverlayGroup.visible = false;

    this.bboxHelper = new THREE.Box3Helper(this.bboxBox, 0x22d3ee);
    this.debugOverlayGroup.add(this.bboxHelper);

    this.emitArrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 2.5, 0),
      3.0,
      0xf59e0b,
      0.5,
      0.3
    );
    this.debugOverlayGroup.add(this.emitArrow);
    this.debugOverlayGroup.add(this.createStudRuler());
    this.scene.add(this.debugOverlayGroup);
  }

  private createStudRuler(): THREE.Group {
    const ruler = new THREE.Group();
    const points: THREE.Vector3[] = [
      new THREE.Vector3(-2.4, 0, 0),
      new THREE.Vector3(-2.4, 5.3, 0),
    ];
    for (let y = 0; y <= 5; y++) {
      points.push(new THREE.Vector3(-2.7, y, 0), new THREE.Vector3(-2.1, y, 0));
    }
    points.push(new THREE.Vector3(-2.85, 5.3, 0), new THREE.Vector3(-1.95, 5.3, 0));
    const geo = new THREE.BufferGeometry().setFromPoints(points);
    const mat = new THREE.LineBasicMaterial({ color: 0x34d399 });
    ruler.add(new THREE.LineSegments(geo, mat));
    return ruler;
  }

  private createR15Dummy(): THREE.Group {
    const group = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75, metalness: 0.1 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7, metalness: 0.1 });

    const addPart = (name: string, w: number, h: number, d: number, x: number, y: number, z: number, mat = bodyMat) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.name = name;
      m.position.set(x, y, z);
      group.add(m);
    };

    addPart('Left Leg', 0.95, 2.0, 0.95, -0.52, 1.0, 0);
    addPart('Right Leg', 0.95, 2.0, 0.95, 0.52, 1.0, 0);
    addPart('Torso', 2.0, 2.0, 1.0, 0, 3.05, 0);
    addPart('Left Arm', 0.9, 1.95, 0.9, -1.5, 3.05, 0);
    addPart('Right Arm', 0.9, 1.95, 0.9, 1.5, 3.05, 0);
    addPart('Head', 1.15, 1.15, 1.15, 0, 4.7, 0, headMat);

    this.indexRigParts(group);
    return group;
  }

  private indexRigParts(root: THREE.Object3D): void {
    this.rigParts.clear();
    const names = ['Head', 'Torso', 'Left Arm', 'Right Arm', 'Left Leg', 'Right Leg'];
    root.traverse((obj) => {
      if (names.includes(obj.name)) {
        this.rigParts.set(obj.name, {
          obj,
          basePos: obj.position.clone(),
          baseRot: obj.rotation.clone(),
        });
      }
    });
  }

  private loadCustomRobloxRig(): void {
    const loader = new GLTFLoader();
    loader.load(
      '/models/roblox-rig.glb',
      (gltf) => {
        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);

        if (size.y > 0.001) {
          const targetHeight = 5.3;
          const scale = targetHeight / size.y;
          model.scale.setScalar(scale);
          box.setFromObject(model);
          box.getCenter(center);
          model.position.set(-center.x, -box.min.y, -center.z);
        }

        const wasVisible = this.dummyGroup.visible;
        this.scene.remove(this.dummyGroup);
        this.dummyGroup = new THREE.Group();
        this.dummyGroup.add(model);
        this.dummyGroup.visible = wasVisible;
        this.scene.add(this.dummyGroup);
        this.indexRigParts(this.dummyGroup);
      },
      undefined,
      (err) => {
        console.warn('[VFX-Lab] Falha ao carregar /models/roblox-rig.glb, mantendo dummy procedural:', err);
      }
    );
  }

  setDummyVisible(visible: boolean): void {
    this.dummyGroup.visible = visible;
  }

  setRigAnimation(mode: RigAnimationMode): void {
    this.rigAnimMode = mode;
    this.rigAnimTime = 0;
    if (mode === 'none') {
      this.dummyGroup.position.set(0, 0, 0);
      this.dummyGroup.rotation.set(0, 0, 0);
      for (const ref of this.rigParts.values()) {
        ref.obj.position.copy(ref.basePos);
        ref.obj.rotation.copy(ref.baseRot);
      }
    }
  }

  updateRigAnimation(dt: number): void {
    if (this.rigAnimMode === 'none') return;
    this.rigAnimTime += dt;
    const t = this.rigAnimTime;

    const head = this.rigParts.get('Head');
    const torso = this.rigParts.get('Torso');
    const rArm = this.rigParts.get('Right Arm');
    const lArm = this.rigParts.get('Left Arm');
    const rLeg = this.rigParts.get('Right Leg');
    const lLeg = this.rigParts.get('Left Leg');

    this.dummyGroup.position.set(0, 0, 0);
    this.dummyGroup.rotation.set(0, 0, 0);
    for (const ref of this.rigParts.values()) {
      ref.obj.position.copy(ref.basePos);
      ref.obj.rotation.copy(ref.baseRot);
    }

    if (this.rigAnimMode === 'idle') {
      const breath = Math.sin(t * 2.5) * 0.06;
      this.dummyGroup.position.y = Math.max(0, breath);
      if (rArm) rArm.obj.rotation.x = rArm.baseRot.x + Math.sin(t * 2.5) * 0.1;
      if (lArm) lArm.obj.rotation.x = lArm.baseRot.x - Math.sin(t * 2.5) * 0.1;
    } else if (this.rigAnimMode === 'punch') {
      const cycle = (t * 2.4) % (Math.PI * 2);
      const swing = Math.sin(cycle);
      this.dummyGroup.rotation.y = swing * 0.45;
      if (rArm) {
        rArm.obj.rotation.x = rArm.baseRot.x - 1.35 * Math.max(0, swing) + 0.4 * Math.min(0, swing);
        rArm.obj.position.z = rArm.basePos.z + Math.max(0, swing) * 0.55;
      }
      if (lArm) lArm.obj.rotation.x = lArm.baseRot.x + 0.4 * Math.max(0, swing);
    } else if (this.rigAnimMode === 'dash') {
      const stride = Math.sin(t * 9.0);
      this.dummyGroup.position.z = Math.sin(t * 2.2) * 3.5;
      this.dummyGroup.rotation.x = 0.25;
      if (rArm) rArm.obj.rotation.x = rArm.baseRot.x + stride * 0.85;
      if (lArm) lArm.obj.rotation.x = lArm.baseRot.x - stride * 0.85;
      if (rLeg) rLeg.obj.rotation.x = rLeg.baseRot.x - stride * 0.75;
      if (lLeg) lLeg.obj.rotation.x = lLeg.baseRot.x + stride * 0.75;
    } else if (this.rigAnimMode === 'cast') {
      const lift = 0.5 + 0.5 * Math.sin(t * 3.0);
      this.dummyGroup.position.y = lift * 0.25;
      if (rArm) {
        rArm.obj.rotation.x = rArm.baseRot.x - 1.4 - lift * 0.5;
        rArm.obj.rotation.z = rArm.baseRot.z - 0.35;
      }
      if (lArm) {
        lArm.obj.rotation.x = lArm.baseRot.x - 1.4 - lift * 0.5;
        lArm.obj.rotation.z = lArm.baseRot.z + 0.35;
      }
      if (head) head.obj.rotation.x = head.baseRot.x - lift * 0.15;
    }
    if (torso && this.rigAnimMode === 'idle') {
      torso.obj.rotation.y = torso.baseRot.y + Math.sin(t * 1.25) * 0.05;
    }
  }

  getBoneWorldPosition(bone: RigAttachBone): { x: number; y: number; z: number } | null {
    if (bone === 'none') return null;
    this.dummyGroup.updateMatrixWorld(true);
    const mapName: Record<Exclude<RigAttachBone, 'none'>, string> = {
      HumanoidRootPart: 'Torso',
      RightHand: 'Right Arm',
      LeftHand: 'Left Arm',
      Head: 'Head',
    };
    const ref = this.rigParts.get(mapName[bone]);
    if (!ref) return { x: 0, y: 2.5, z: 0 };
    ref.obj.getWorldPosition(this.tmpWorldPos);
    if (bone === 'RightHand' || bone === 'LeftHand') {
      this.tmpWorldPos.y -= 0.75;
    } else if (bone === 'Head') {
      this.tmpWorldPos.y += 0.25;
    }
    return { x: this.tmpWorldPos.x, y: this.tmpWorldPos.y, z: this.tmpWorldPos.z };
  }

  setDebugOverlay(visible: boolean): void {
    this.debugOverlayGroup.visible = visible;
  }

  isDebugOverlayVisible(): boolean {
    return this.debugOverlayGroup.visible;
  }

  updateDebugOverlay(
    origin: { x: number; y: number; z: number },
    bboxMin: { x: number; y: number; z: number },
    bboxMax: { x: number; y: number; z: number },
    shape: EmissionShape,
    shapeRadius: number
  ): void {
    this.bboxBox.min.set(bboxMin.x, bboxMin.y, bboxMin.z);
    this.bboxBox.max.set(bboxMax.x, bboxMax.y, bboxMax.z);
    this.emitArrow.position.set(origin.x, origin.y, origin.z);

    const wireKey = `${shape}:${shapeRadius.toFixed(2)}`;
    if (wireKey !== this.currentShapeWireKey) {
      this.currentShapeWireKey = wireKey;
      if (this.shapeWireframe) {
        this.debugOverlayGroup.remove(this.shapeWireframe);
        this.shapeWireframe.geometry.dispose();
        (this.shapeWireframe.material as THREE.Material).dispose();
        this.shapeWireframe = null;
      }
      if (shape !== 'point') {
        let baseGeo: THREE.BufferGeometry;
        if (shape === 'sphere') baseGeo = new THREE.SphereGeometry(shapeRadius, 12, 8);
        else if (shape === 'box') baseGeo = new THREE.BoxGeometry(shapeRadius * 2, shapeRadius * 2, shapeRadius * 2);
        else if (shape === 'disc') baseGeo = new THREE.CylinderGeometry(shapeRadius, shapeRadius, 0.05, 20);
        else baseGeo = new THREE.CylinderGeometry(shapeRadius, shapeRadius, shapeRadius * 2, 16);

        const edges = new THREE.EdgesGeometry(baseGeo);
        baseGeo.dispose();
        this.shapeWireframe = new THREE.LineSegments(
          edges,
          new THREE.LineBasicMaterial({ color: 0xa855f7 })
        );
        this.debugOverlayGroup.add(this.shapeWireframe);
      }
    }
    if (this.shapeWireframe) {
      this.shapeWireframe.position.set(origin.x, origin.y, origin.z);
    }
  }

  setEmitterMarker(x: number, y: number, z: number, visible: boolean): void {
    this.emitterMarker.position.set(x, y, z);
    this.emitterMarker.visible = visible;
  }

  setTheme(theme: SceneTheme): void {
    this.currentTheme = theme;
    const cfg = THEME_CONFIG[theme] ?? THEME_CONFIG.night;
    this.scene.background = new THREE.Color(cfg.bg);
    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.dispose();
    }
    this.grid = new THREE.GridHelper(30, 30, cfg.gridCenter, cfg.gridLines);
    this.scene.add(this.grid);
  }

  getTheme(): SceneTheme {
    return this.currentTheme;
  }

  private getPresetCanvas(preset: TexturePreset): HTMLCanvasElement {
    const existing = this.textureCanvases.get(preset);
    if (existing) return existing;

    const size = 128;
    const half = size / 2;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);

    if (preset === 'glow') {
      const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.4, 'rgba(255,255,255,0.65)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    } else if (preset === 'spark') {
      ctx.save();
      ctx.translate(half, half);
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, half);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.35, 'rgba(255,255,255,0.85)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.scale(1, 0.28);
      ctx.beginPath();
      ctx.arc(0, 0, half, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (preset === 'smoke') {
      const puffs = [
        [0, 0, 36, 0.55], [-16, -10, 26, 0.45], [18, -8, 28, 0.45],
        [-12, 16, 28, 0.42], [14, 14, 24, 0.4], [0, -18, 22, 0.35],
      ];
      for (const [px, py, rad, a] of puffs) {
        const g = ctx.createRadialGradient(half + px, half + py, 2, half + px, half + py, rad);
        g.addColorStop(0, `rgba(255,255,255,${a})`);
        g.addColorStop(0.65, `rgba(255,255,255,${a * 0.45})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(half + px, half + py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (preset === 'ring') {
      const g = ctx.createRadialGradient(half, half, half * 0.52, half, half, half * 0.96);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.45, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.7, 'rgba(255,255,255,0.8)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    } else if (preset === 'star') {
      ctx.save();
      ctx.translate(half, half);
      for (let i = 0; i < 2; i++) {
        ctx.rotate((Math.PI / 2) * i);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, half * 0.95);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.25, 'rgba(255,255,255,0.75)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.save();
        ctx.scale(1, 0.14);
        ctx.beginPath();
        ctx.arc(0, 0, half * 0.95, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    } else if (preset === 'slash') {
      ctx.save();
      ctx.translate(half, half);
      ctx.rotate(-Math.PI / 4);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, half * 0.95);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.4, 'rgba(255,255,255,0.85)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-half * 0.95, 0);
      ctx.quadraticCurveTo(0, -half * 0.28, half * 0.95, 0);
      ctx.quadraticCurveTo(0, half * 0.1, -half * 0.95, 0);
      ctx.fill();
      ctx.restore();
    }

    this.textureCanvases.set(preset, c);
    return c;
  }

  setLibraryUrlResolver(fn: (textureId: string) => string | null): void {
    this.libraryUrlResolver = fn;
  }

  /**
   * Pede as texturas de biblioteca das camadas e resolve quando todas carregaram
   * (ou após `timeoutMs`). Usado antes das capturas da MCP: sem isso, a primeira
   * captura depois de trocar uma textura sai com a camada invisível.
   */
  preloadLayerTextures(layers: EmitterLayer3D[], timeoutMs = 3000): Promise<void> {
    for (const layer of layers) {
      if (
        (layer.textureId?.startsWith('lib:') && this.libraryUrlResolver?.(layer.textureId))
        || isRobloxAssetTexture(layer.textureId)
      ) {
        this.getTextureByKey(layer.textureId.trim(), layer.texturePreset ?? 'glow');
      }
    }
    if (this.pendingTextureLoads.size === 0) return Promise.resolve();
    const all = Promise.all([...this.pendingTextureLoads]).then(() => undefined);
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, timeoutMs));
    return Promise.race([all, timeout]);
  }

  private getTextureByKey(key: string, fallbackPreset: TexturePreset): THREE.Texture {
    const existing = this.textures.get(key);
    if (existing) return existing;

    if (key.startsWith('lib:') && this.libraryUrlResolver) {
      const url = this.libraryUrlResolver(key);
      if (url) {
        let settle!: () => void;
        const loaded = new Promise<void>((resolve) => (settle = resolve));
        this.pendingTextureLoads.add(loaded);
        void loaded.then(() => this.pendingTextureLoads.delete(loaded));
        // Erro de carga também libera a espera: a camada cai no visual padrão do Three.
        const tex = this.textureLoader.load(url, () => settle(), undefined, () => settle());
        tex.colorSpace = THREE.SRGBColorSpace;
        this.textures.set(key, tex);
        return tex;
      }
    }

    if (isRobloxAssetTexture(key)) {
      // Mostra o preset enquanto a miniatura do Roblox é resolvida e baixada; depois troca a TEXTURA
      // inteira. Trocar só a imagem não funciona: no WebGL2 o three.js aloca a textura com tamanho
      // fixo (texStorage2D) e o reenvio com outro tamanho (420 px) falha em silêncio.
      const placeholder = new THREE.CanvasTexture(this.getPresetCanvas(fallbackPreset));
      placeholder.colorSpace = THREE.SRGBColorSpace;
      this.textures.set(key, placeholder);
      let settle!: () => void;
      const loaded = new Promise<void>((resolve) => (settle = resolve));
      this.pendingTextureLoads.add(loaded);
      void loaded.then(() => this.pendingTextureLoads.delete(loaded));
      void resolveRobloxImageUrl(key).then((url) => {
        if (!url) {
          console.warn(`[VFX-LAB] Não foi possível carregar ${key} (asset inexistente, não é Image, ou proxy /rbx-thumbnails fora do ar).`);
          this.textures.delete(key); // permite nova tentativa na próxima troca
          settle();
          return;
        }
        this.textureLoader.load(
          url,
          (loadedTex) => {
            loadedTex.colorSpace = THREE.SRGBColorSpace;
            this.textures.set(key, loadedTex);
            for (const bundle of this.layerBundles.values()) {
              if (bundle.textureKey === key) bundle.material.uniforms['uMap'].value = loadedTex;
            }
            placeholder.dispose();
            settle();
          },
          undefined,
          () => {
            console.warn(`[VFX-LAB] Falha ao baixar a imagem de ${key} (${url}).`);
            settle();
          }
        );
      });
      return placeholder;
    }

    const canvas = this.textureCanvases.get(key) ?? this.getPresetCanvas(fallbackPreset);
    const tex = new THREE.CanvasTexture(canvas);
    this.textures.set(key, tex);
    return tex;
  }

  registerProceduralTexture(spec: ProceduralTextureSpec): { key: string; pngBase64: string } {
    const safeName = spec.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'custom_mask';
    const key = `custom:${safeName}`;
    const canvas = generateProceduralMaskCanvas(spec, 256);

    const prev = this.textures.get(key);
    if (prev) prev.dispose();

    const tex = new THREE.CanvasTexture(canvas);
    this.textureCanvases.set(key, canvas);
    this.textures.set(key, tex);
    if (!this.customTextureNames.includes(key)) {
      this.customTextureNames.push(key);
    }

    return { key, pngBase64: canvas.toDataURL('image/png').split(',')[1] };
  }

  getCustomTexturePngDataUrl(key: string): string | null {
    const c = this.textureCanvases.get(key);
    return c ? c.toDataURL('image/png') : null;
  }

  getTextureCatalog(): { base64: string; catalog: { index: number; id: string; tags: string[]; isCustom: boolean }[] } {
    const customEntries = this.customTextureNames
      .map((key) => ({ name: key, canvas: this.textureCanvases.get(key)! }))
      .filter((e) => Boolean(e.canvas));
    return buildTextureCatalogBase64((p) => this.getPresetCanvas(p), customEntries);
  }

  private getOrCreateBundle(layer: EmitterLayer3D): LayerMeshBundle {
    const preset: TexturePreset = layer.texturePreset ?? 'glow';
    let textureKey: string = preset;
    if (layer.textureId?.startsWith('lib:') && this.libraryUrlResolver?.(layer.textureId)) {
      textureKey = layer.textureId;
    } else if (layer.textureId?.startsWith('custom:') && this.textureCanvases.has(layer.textureId)) {
      textureKey = layer.textureId;
    } else if (isRobloxAssetTexture(layer.textureId)) {
      textureKey = layer.textureId.trim();
    }

    let bundle = this.layerBundles.get(layer.id);
    if (!bundle) {
      const geometry = new THREE.PlaneGeometry(1, 1);
      const alphaArray = new Float32Array(MAX_PARTICLES_PER_LAYER);
      alphaArray.fill(1);
      const alphaAttr = new THREE.InstancedBufferAttribute(alphaArray, 1);
      alphaAttr.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('instanceAlpha', alphaAttr);
      const frameAttr = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PARTICLES_PER_LAYER), 1);
      frameAttr.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('instanceFrame', frameAttr);

      const material = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: this.getTextureByKey(textureKey, preset) },
          uGrid: { value: 1 },
        },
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
      bundle = { mesh, geometry, material, alphaAttr, frameAttr, additive: layer.additive, textureKey };
      this.layerBundles.set(layer.id, bundle);
    }
    if (bundle.additive !== layer.additive) {
      bundle.additive = layer.additive;
      bundle.material.blending = layer.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
      bundle.material.needsUpdate = true;
    }
    if (bundle.textureKey !== textureKey) {
      bundle.textureKey = textureKey;
      bundle.material.uniforms['uMap'].value = this.getTextureByKey(textureKey, preset);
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
    const { mesh, alphaAttr, frameAttr } = bundle;
    if (!layer.visible || activeCount === 0) { mesh.count = 0; return; }
    const grid = FLIPBOOK_GRID[layer.flipbookLayout ?? 'none'] ?? 1;
    bundle.material.uniforms['uGrid'].value = grid;
    const frameArray = frameAttr.array as Float32Array;
    const count = Math.min(activeCount, MAX_PARTICLES_PER_LAYER);
    mesh.count = count;
    this.tmpColorStart.set(layer.color.start);
    this.tmpColorEnd.set(layer.color.end);
    const stretch = Math.pow(1.6, layer.squash);
    const alignVelocity = Math.abs(layer.squash) > 0.05;
    const alphaArray = alphaAttr.array as Float32Array;
    const tr = layer.transparency ?? { start: 0, mid: 0.25, end: 1 };

    for (let i = 0; i < count; i++) {
      const p = particles[i];
      const t = Math.min(1, Math.max(0, p.age / p.lifetime));
      const size = t <= 0.5
        ? layer.size.start + (layer.size.mid - layer.size.start) * (t * 2)
        : layer.size.mid + (layer.size.end - layer.size.mid) * ((t - 0.5) * 2);

      const transparency = t <= 0.5
        ? tr.start + (tr.mid - tr.start) * (t * 2)
        : tr.mid + (tr.end - tr.mid) * ((t - 0.5) * 2);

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
        if (p.rot !== 0) {
          this.tmpRotQuat.setFromAxisAngle(this.zAxis, p.rot);
          this.tmpQuat.multiply(this.tmpRotQuat);
        }
      }

      this.tmpScale.set(Math.max(0.01, size * stretch), Math.max(0.01, size / stretch), 1);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      mesh.setMatrixAt(i, this.tmpMatrix);

      alphaArray[i] = Math.max(0, Math.min(1, 1 - transparency));
      frameArray[i] = grid > 1 ? flipbookFrame(layer, p.age, p.lifetime, p.seed ?? 0) : 0;
      this.tmpColorOut.lerpColors(this.tmpColorStart, this.tmpColorEnd, t);
      mesh.setColorAt(i, this.tmpColorOut);
    }

    mesh.instanceMatrix.needsUpdate = true;
    alphaAttr.needsUpdate = true;
    frameAttr.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  setCameraAngle(preset: CameraPreset, distance = 16, targetY = 2.5): void {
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

  captureFrameWithMetrics(opts?: {
    maxWidth?: number;
    debugOverlay?: boolean;
    referenceImg?: HTMLImageElement | null;
    referenceOpacity?: number;
  }): { base64: string; canvas: HTMLCanvasElement; pixelMetrics: FramePixelMetrics } {
    const maxWidth = opts?.maxWidth ?? 768;
    const prevDebug = this.debugOverlayGroup.visible;

    // First render clean (without debug overlay) to measure true particle clipping & coverage
    this.debugOverlayGroup.visible = false;
    this.render();
    const src = this.renderer.domElement;
    const scale = Math.min(1, maxWidth / Math.max(1, src.width));
    const w = Math.max(1, Math.round(src.width * scale));
    const h = Math.max(1, Math.round(src.height * scale));
    if (this.captureCanvas.width !== w || this.captureCanvas.height !== h) {
      this.captureCanvas.width = w;
      this.captureCanvas.height = h;
    }
    this.captureCtx.drawImage(src, 0, 0, w, h);
    const pixelMetrics = analyzeCanvasPixels(this.captureCanvas, this.currentTheme);

    // If debugOverlay requested, re-render with diagnostic overlay visible for the AI image
    if (opts?.debugOverlay) {
      this.debugOverlayGroup.visible = true;
      this.render();
      this.captureCtx.drawImage(src, 0, 0, w, h);
    }

    // Optional Onion Skin reference compositing
    if (opts?.referenceImg && opts.referenceImg.complete && opts.referenceImg.naturalWidth > 0) {
      this.captureCtx.save();
      this.captureCtx.globalAlpha = opts.referenceOpacity ?? 0.35;
      this.captureCtx.drawImage(opts.referenceImg, 0, 0, w, h);
      this.captureCtx.restore();
    }

    this.debugOverlayGroup.visible = prevDebug;
    if (opts?.debugOverlay && !prevDebug) {
      this.render();
    }

    const snapshot = document.createElement('canvas');
    snapshot.width = w;
    snapshot.height = h;
    snapshot.getContext('2d')!.drawImage(this.captureCanvas, 0, 0);

    return {
      base64: snapshot.toDataURL('image/jpeg', 0.82).split(',')[1],
      canvas: snapshot,
      pixelMetrics,
    };
  }

  capturePreviewBase64(maxWidth = 768): string {
    return this.captureFrameWithMetrics({ maxWidth }).base64;
  }

  render(): void { this.controls.update(); this.renderer.render(this.scene, this.camera); }
  resize(w: number, h: number): void { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.renderer.setSize(w, h, false); }
  dispose(): void {
    this.syncRemovedLayers(new Set());
    for (const tex of this.textures.values()) tex.dispose();
    this.textures.clear();
    this.textureCanvases.clear();
    this.grid?.dispose();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
