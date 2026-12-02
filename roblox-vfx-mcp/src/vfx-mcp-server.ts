import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateRbxmx, ExportableLayer } from './rbxmx-exporter.js';
import { SharedVfxHub } from './ws-hub.js';
import {
  ARCHETYPES_DOC,
  auditVfxLayers,
  DESIGN_RULES_DOC,
  MOBILE_BUDGETS_DOC,
} from './vfx-knowledge.js';

const WS_PORT = Number(process.env.VFX_WS_PORT || 8765);
const DEFAULT_EXPORT_DIR = process.env.VFX_EXPORT_DIR || path.resolve(process.cwd(), 'exports');
// dist/vfx-mcp-server.js -> roblox-vfx-mcp/texture-asset-ids.json
const TEXTURE_MAP_PATH = process.env.VFX_TEXTURE_MAP
  || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'texture-asset-ids.json');

/** Lê o mapa textureId -> rbxassetid. Arquivo ausente = mapa vazio; JSON inválido vira aviso. */
async function loadTextureAssetMap(): Promise<{ path: string; map: Record<string, string>; error?: string }> {
  try {
    const parsed = JSON.parse(await readFile(TEXTURE_MAP_PATH, 'utf-8'));
    const map: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed ?? {})) {
      if (!key.startsWith('$') && typeof value === 'string') map[key] = value;
    }
    return { path: TEXTURE_MAP_PATH, map };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return { path: TEXTURE_MAP_PATH, map: {} };
    return { path: TEXTURE_MAP_PATH, map: {}, error: (err as Error).message };
  }
}

let lastKnownState: ExportableLayer[] = [];
let browserTextureAssetIds: Record<string, string> = {};
let lastAnnotations: unknown[] = [];
let latestTelemetry: Record<string, any> | null = null;
let savedVisibilityBeforeSolo: Record<string, boolean> | null = null;

interface PendingRequest<T> {
  resolve: (data: T) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

const pendingRequests = new Map<string, PendingRequest<any>>();

function registerPending<T>(requestId: string, timeoutMs: number, timeoutMessage: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingRequests.delete(requestId);
      reject(new Error(timeoutMessage));
    }, timeoutMs);
    pendingRequests.set(requestId, { resolve, reject, timer });
  });
}

function resolvePending(requestId: string, payload: unknown): void {
  const pending = pendingRequests.get(requestId);
  if (pending) {
    clearTimeout(pending.timer);
    pendingRequests.delete(requestId);
    pending.resolve(payload);
  }
}

function rejectPending(requestId: string, message: string): void {
  const pending = pendingRequests.get(requestId);
  if (pending) {
    clearTimeout(pending.timer);
    pendingRequests.delete(requestId);
    pending.reject(new Error(message));
  }
}

const hub = new SharedVfxHub(WS_PORT, (msg) => {
  if (msg.type === 'STATE_SYNC' && Array.isArray(msg.layers)) {
    lastKnownState = msg.layers;
    // IDs do Roblox digitados na biblioteca da interface (lib:<id> -> rbxassetid)
    if (msg.textureAssetIds && typeof msg.textureAssetIds === 'object') {
      browserTextureAssetIds = Object.fromEntries(
        Object.entries(msg.textureAssetIds as Record<string, unknown>).filter(([, v]) => typeof v === 'string')
      ) as Record<string, string>;
    }
  } else if (msg.type === 'ANNOTATIONS_SYNC' && Array.isArray(msg.annotations)) {
    lastAnnotations = msg.annotations;
  } else if (msg.type === 'MCP_PEER_ERROR' && msg.requestId) {
    rejectPending(msg.requestId, msg.error || 'Erro no Hub WebSocket.');
  } else if (msg.type === 'PREVIEW_RESULT' && msg.requestId) {
    if (msg.telemetry) latestTelemetry = msg.telemetry;
    resolvePending(msg.requestId, { base64: msg.base64, telemetry: msg.telemetry ?? null });
  } else if (msg.type === 'SEQUENCE_RESULT' && msg.requestId) {
    const lastFrame = Array.isArray(msg.frames) ? msg.frames[msg.frames.length - 1] : null;
    if (lastFrame?.telemetry) latestTelemetry = lastFrame.telemetry;
    resolvePending(msg.requestId, {
      contactSheetBase64: msg.contactSheetBase64,
      frames: msg.frames ?? [],
    });
  } else if (msg.type === 'DIFF_RESULT' && msg.requestId) {
    if (msg.after) latestTelemetry = msg.after;
    resolvePending(msg.requestId, msg);
  } else if (msg.type === 'TEXTURE_CATALOG_RESULT' && msg.requestId) {
    resolvePending(msg.requestId, msg);
  } else if (msg.type === 'TEXTURE_GEN_RESULT' && msg.requestId) {
    resolvePending(msg.requestId, msg);
  }
});

function sendToSimulator(payload: Record<string, unknown>): boolean {
  return hub.sendToSimulator(payload);
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number(v.toFixed(3))));
}

const ColorSchema = z.object({
  start: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  end: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});

const SizeSchema = z.object({
  start: z.number().min(0).max(8),
  mid: z.number().min(0).max(8),
  end: z.number().min(0).max(8),
});

const TransparencySchema = z.object({
  start: z.number().min(0).max(1),
  mid: z.number().min(0).max(1),
  end: z.number().min(0).max(1),
});

const LayerSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1).max(50),
  visible: z.boolean().default(true),
  rate: z.number().min(0).max(200),
  burst: z.number().min(1).max(120),
  emitDelay: z.number().min(0).max(5).default(0),
  speed: z.number().min(0).max(80),
  spreadAngle: z.number().min(0).max(180),
  drag: z.number().min(0).max(12),
  accelY: z.number().min(-50).max(50),
  lifetime: z.number().min(0.15).max(5),
  squash: z.number().min(-1.5).max(2.5),
  rotation: z.number().min(0).max(360).default(0),
  rotSpeed: z.number().min(-360).max(360).default(0),
  texturePreset: z.enum(['glow', 'spark', 'smoke', 'ring', 'star', 'slash']).default('glow'),
  textureId: z.string().max(120).default(''),
  shape: z.enum(['point', 'sphere', 'box', 'disc', 'cylinder']).default('point'),
  shapeRadius: z.number().min(0.1).max(10).default(1.5),
  color: ColorSchema,
  size: SizeSchema,
  transparency: TransparencySchema.default({ start: 0, mid: 0.25, end: 1 }),
  additive: z.boolean().default(true),
  lockedToPart: z.boolean().default(false),
  flipbookLayout: z
    .enum(['none', '2x2', '4x4', '8x8'])
    .default('none')
    .describe('Grade do flipbook da textura (Enum.ParticleFlipbookLayout). Use o layout indicado na tag "flipbook-NxN" do catálogo.'),
  flipbookMode: z
    .enum(['loop', 'oneshot', 'pingpong', 'random'])
    .default('loop')
    .describe('oneshot toca a folha uma vez ao longo do lifetime; loop/pingpong/random seguem flipbookFps.'),
  flipbookFps: z.number().min(1).max(60).default(30),
  flipbookStartRandom: z.boolean().default(false),
});

const server = new McpServer({
  name: 'roblox-vfx-lab-mcp',
  version: '2.0.0',
});

// ============================================================
// MCP RESOURCES (Direção de Arte & Orçamentos Mobile)
// ============================================================
server.resource('design-rules', 'vfx://design-rules', async () => ({
  contents: [{ uri: 'vfx://design-rules', mimeType: 'text/markdown', text: DESIGN_RULES_DOC }],
}));

server.resource('roblox-mobile-budgets', 'vfx://roblox-mobile-budgets', async () => ({
  contents: [{ uri: 'vfx://roblox-mobile-budgets', mimeType: 'text/markdown', text: MOBILE_BUDGETS_DOC }],
}));

server.resource('archetypes', 'vfx://archetypes', async () => ({
  contents: [{ uri: 'vfx://archetypes', mimeType: 'text/markdown', text: ARCHETYPES_DOC }],
}));

// ============================================================
// MCP PROMPTS (Fluxos Reutilizáveis)
// ============================================================
server.prompt(
  'create-impact',
  'Cria um efeito de impacto em fases no VFX-LAB com validação por Contact Sheet e auditoria mobile.',
  { element: z.string().default('fogo'), scaleStuds: z.string().default('8') },
  ({ element, scaleStuds }) => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `Crie um impacto de "${element}" com escala aproximada de ${scaleStuds} studs no Roblox VFX Lab.
Siga o fluxo:
1. Leia vfx://design-rules e vfx://archetypes.
2. Ative Dummy R15 e debugOverlay com set_scene_options.
3. Monte 3 a 4 camadas em fases usando emitDelay (Flash 0s, Ring 0.04s, Sparks 0s, Smoke 0.1s).
4. Valide o timing com get_vfx_sequence (Contact Sheet) e verifique clipping/escala com audit_vfx.
5. Refine com scale_vfx/retime_vfx/retheme_palette até atingir nota A ou B e compare com compare_vfx_snapshot.`,
      },
    }],
  })
);

server.prompt(
  'audit-vfx',
  'Audita visualmente e tecnicamente o VFX atual (escala, clipping, contraste no tema Dia e fill-rate mobile).',
  {},
  () => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `Faça uma auditoria clínica do efeito aberto no Roblox VFX Lab:
1. Chame get_vfx_state e get_user_annotations.
2. Capture get_vfx_preview com debugOverlay: true no tema night e depois no tema day.
3. Rode audit_vfx e reporte nota, clipping %, overdraw e melhorias concretas.`,
      },
    }],
  })
);

server.prompt(
  'convert-element',
  'Converte o elemento visual do VFX atual preservando física e silhueta.',
  { targetElement: z.string().default('gelo') },
  ({ targetElement }) => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `Converta o efeito atual do VFX Lab para o elemento "${targetElement}" preservando a silhueta e física.
1. Capture um snapshot inicial com get_vfx_preview.
2. Use retheme_palette para remapear core, midtone, smoke e sparks com contraste coerente.
3. Compare o resultado com compare_vfx_snapshot e valide com audit_vfx.`,
      },
    }],
  })
);

// ============================================================
// CORE TOOLS (1 - 9)
// ============================================================
server.tool(
  'get_vfx_state',
  'Retorna todas as camadas de partículas atualmente abertas no simulador 3D.',
  {},
  async () => ({
    content: [{ type: 'text', text: JSON.stringify(lastKnownState, null, 2) }],
  })
);

server.tool(
  'set_vfx_layers',
  'Cria um novo efeito ou substitui todas as camadas no simulador 3D.',
  {
    layers: z.array(LayerSchema).min(1).max(8),
    triggerBurst: z.boolean().default(false),
  },
  async ({ layers, triggerBurst }) => {
    const normalized = layers.map((l) => ({ ...l, id: l.id || randomUUID() }));
    lastKnownState = normalized;
    savedVisibilityBeforeSolo = null;
    const sent = sendToSimulator({ type: 'SET_LAYERS', layers: normalized, triggerBurst });
    if (!sent) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Simulador desconectado. Abra http://localhost:4200 no navegador.' }],
      };
    }
    return {
      content: [{ type: 'text', text: `${normalized.length} camadas aplicadas no simulador 3D.` }],
    };
  }
);

server.tool(
  'update_layer',
  'Atualiza propriedades específicas de uma camada existente pelo nome ou id.',
  {
    identifier: z.string().min(1).describe('Nome ou ID da camada a ser editada.'),
    patch: LayerSchema.partial(),
  },
  async ({ identifier, patch }) => {
    const idx = lastKnownState.findIndex((l) => l.id === identifier || l.name === identifier);
    if (idx === -1) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Camada "${identifier}" não encontrada.` }],
      };
    }
    lastKnownState[idx] = { ...lastKnownState[idx], ...patch };
    const sent = sendToSimulator({ type: 'UPDATE_LAYER', identifier, patch });
    return {
      isError: !sent,
      content: [{ type: 'text', text: sent ? `Camada "${lastKnownState[idx].name}" atualizada.` : 'Simulador desconectado.' }],
    };
  }
);

server.tool(
  'trigger_burst',
  'Dispara um burst (Emit) em todas as camadas visíveis do simulador, respeitando emitDelay.',
  {},
  async () => {
    const sent = sendToSimulator({ type: 'TRIGGER_BURST' });
    return {
      isError: !sent,
      content: [{ type: 'text', text: sent ? 'Burst disparado.' : 'Simulador desconectado.' }],
    };
  }
);

server.tool(
  'set_camera_angle',
  'Posiciona a câmera 3D do simulador em um ângulo padrão para inspeção visual.',
  {
    preset: z.enum(['front', 'top', 'isometric', 'side', 'low']),
    distance: z.number().min(4).max(60).default(16),
    targetY: z.number().min(-5).max(15).default(2.5),
  },
  async ({ preset, distance, targetY }) => {
    const sent = sendToSimulator({ type: 'SET_CAMERA', preset, distance, targetY });
    return {
      isError: !sent,
      content: [{ type: 'text', text: sent ? `Câmera posicionada em "${preset}" (distância ${distance}).` : 'Simulador desconectado.' }],
    };
  }
);

server.tool(
  'get_vfx_preview',
  'Captura screenshot Base64 com telemetria clínica (clipping %, cobertura, contraste, BBox em studs e partículas/camada) e suporte a debugOverlay.',
  {
    triggerBurst: z.boolean().default(false),
    delayMs: z.number().min(0).max(2000).default(200),
    debugOverlay: z.boolean().default(false),
    includeReference: z.boolean().default(false),
  },
  async ({ triggerBurst, delayMs, debugOverlay, includeReference }) => {
    try {
      const requestId = randomUUID();
      if (!sendToSimulator({ type: 'CAPTURE_PREVIEW', requestId, triggerBurst, delayMs, debugOverlay, includeReference })) {
        throw new Error('Simulador desconectado. Abra http://localhost:4200 no navegador.');
      }
      const result = await registerPending<{ base64: string; telemetry: unknown }>(
        requestId,
        5000,
        'Timeout aguardando captura do canvas.'
      );

      return {
        content: [
          { type: 'image', data: result.base64, mimeType: 'image/jpeg' },
          { type: 'text', text: `Preview capturado (debugOverlay=${debugOverlay}).\nTelemetria: ${JSON.stringify(result.telemetry)}` },
        ],
      };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: (err as Error).message }] };
    }
  }
);

server.tool(
  'export_rbxmx_file',
  'Valida e salva um arquivo .rbxmx nativo do Roblox pronto para arrastar no Studio. Inclui o ModuleScript PlayVfx para disparar os bursts, Parts dimensionados para camadas com forma e troca texturas lib:/custom: por rbxassetid usando texture-asset-ids.json (ou textureAssetIds).',
  {
    effectName: z.string().min(1).max(60),
    outputDir: z.string().optional(),
    textureAssetIds: z
      .record(z.string(), z.string())
      .optional()
      .describe('Mapa extra textureId -> rbxassetid (ex.: {"lib:kenney_smoke_04": "rbxassetid://123"}). Tem prioridade sobre texture-asset-ids.json.'),
  },
  async ({ effectName, outputDir, textureAssetIds }) => {
    try {
      const safeName = effectName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'VFX_Export';
      const targetDir = outputDir ? path.resolve(outputDir) : DEFAULT_EXPORT_DIR;
      const filePath = path.join(targetDir, `${safeName}.rbxmx`);

      const fileMap = await loadTextureAssetMap();
      const result = generateRbxmx(safeName, lastKnownState, {
        // prioridade: arquivo < IDs digitados na interface < parâmetro da chamada
        textureAssetIds: { ...fileMap.map, ...browserTextureAssetIds, ...(textureAssetIds ?? {}) },
      });
      await mkdir(targetDir, { recursive: true });
      await writeFile(filePath, result.xml, 'utf-8');

      const lines = [
        `Arquivo .rbxmx salvo com sucesso em: ${filePath}`,
        `Emitters: ${result.emitterCount}. No Studio, dispare com: local efeito = workspace.${safeName}; require(efeito.PlayVfx)(efeito)`,
      ];
      if (result.shapedLayers.length > 0) {
        lines.push(`Camadas com forma em Part próprio (lado = 2 × shapeRadius, soldado ao raiz): ${result.shapedLayers.join(', ')}.`);
      }
      if (fileMap.error) {
        lines.push(`Aviso: não foi possível ler ${fileMap.path}: ${fileMap.error}`);
      }
      if (result.textureFallbacks.length > 0) {
        lines.push(
          `ATENÇÃO: ${result.textureFallbacks.length} camada(s) sem asset do Roblox usaram textura genérica:`,
          ...result.textureFallbacks.map((f) => `  - ${f.layer}: ${f.requested} -> ${f.usedTexture}`),
          `Envie os PNGs ao Roblox e adicione os IDs em ${fileMap.path} (ou passe textureAssetIds) para exportar com as texturas certas.`
        );
      }

      return { content: [{ type: 'text', text: lines.join('\n') }] };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: `Erro ao exportar .rbxmx: ${(err as Error).message}` }] };
    }
  }
);

server.tool(
  'set_scene_options',
  'Controla Dummy R15, debugOverlay, animações do rig (idle/punch/dash/cast), attachment por osso, movimento do emissor, tema e slow-motion.',
  {
    showDummy: z.boolean().optional(),
    debugOverlay: z.boolean().optional(),
    motionMode: z.enum(['static', 'orbit', 'line', 'figure8']).optional(),
    rigAnimation: z.enum(['none', 'idle', 'punch', 'dash', 'cast']).optional(),
    attachBone: z.enum(['none', 'HumanoidRootPart', 'RightHand', 'LeftHand', 'Head']).optional(),
    theme: z.enum(['night', 'dusk', 'day', 'neutral']).optional(),
    paused: z.boolean().optional(),
    timeScale: z.number().min(0.1).max(2).optional(),
  },
  async (options) => {
    const sent = sendToSimulator({ type: 'SET_SCENE_OPTIONS', options });
    return {
      isError: !sent,
      content: [{
        type: 'text',
        text: sent ? `Opções de cena aplicadas: ${JSON.stringify(options)}` : 'Simulador desconectado. Abra http://localhost:4200 no navegador.',
      }],
    };
  }
);

server.tool(
  'get_vfx_sequence',
  'Dispara um burst e gera um Contact Sheet em imagem única (grid 2x2 ou 3x2) com timestamp, partículas e clipping estampados em cada célula.',
  {
    delaysMs: z.array(z.number().min(0).max(3000)).min(2).max(6).default([50, 180, 380, 650]),
    triggerBurst: z.boolean().default(true),
    debugOverlay: z.boolean().default(false),
    includeReference: z.boolean().default(false),
  },
  async ({ delaysMs, triggerBurst, debugOverlay, includeReference }) => {
    try {
      const requestId = randomUUID();
      if (!sendToSimulator({ type: 'CAPTURE_SEQUENCE', requestId, triggerBurst, delaysMs, debugOverlay, includeReference })) {
        throw new Error('Simulador desconectado. Abra http://localhost:4200 no navegador.');
      }
      const maxDelay = Math.max(...delaysMs);
      const res = await registerPending<{ contactSheetBase64: string; frames: { delayMs: number; telemetry: unknown }[] }>(
        requestId,
        maxDelay + 6000,
        'Timeout aguardando Contact Sheet.'
      );

      const lines = res.frames.map((f) => `t=${f.delayMs}ms -> ${JSON.stringify(f.telemetry)}`);
      return {
        content: [
          { type: 'image', data: res.contactSheetBase64, mimeType: 'image/jpeg' },
          { type: 'text', text: `Contact Sheet (${res.frames.length} frames, debugOverlay=${debugOverlay}):\n${lines.join('\n')}` },
        ],
      };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: (err as Error).message }] };
    }
  }
);

// ============================================================
// NEW CLINICAL & ART-DIRECTION TOOLS (10 - 20)
// ============================================================

// TOOL 10: compare_vfx_snapshot
server.tool(
  'compare_vfx_snapshot',
  'Gera um Diff Visual A/B lado a lado (ANTES vs. DEPOIS) comparando o render atual com o último snapshot em cache.',
  {
    triggerBurst: z.boolean().default(false),
    delayMs: z.number().min(0).max(2000).default(200),
    debugOverlay: z.boolean().default(false),
  },
  async ({ triggerBurst, delayMs, debugOverlay }) => {
    try {
      const requestId = randomUUID();
      if (!sendToSimulator({ type: 'COMPARE_SNAPSHOT', requestId, triggerBurst, delayMs, debugOverlay })) {
        throw new Error('Simulador desconectado.');
      }
      const res = await registerPending<any>(requestId, 6000, 'Timeout aguardando Diff A/B.');
      return {
        content: [
          { type: 'image', data: res.base64, mimeType: 'image/jpeg' },
          {
            type: 'text',
            text: `Diff A/B concluído (tinha snapshot anterior=${res.hadPrevious}).\nAntes: ${JSON.stringify(res.before)}\nDepois: ${JSON.stringify(res.after)}`,
          },
        ],
      };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: (err as Error).message }] };
    }
  }
);

// TOOL 11: scale_vfx
server.tool(
  'scale_vfx',
  'Escala proporcionalmente Size, Speed, Acceleration e ShapeRadius de todas as camadas preservando silhueta e física.',
  {
    factor: z.number().min(0.2).max(4),
    triggerBurst: z.boolean().default(false),
  },
  async ({ factor, triggerBurst }) => {
    if (lastKnownState.length === 0) {
      return { isError: true, content: [{ type: 'text', text: 'Nenhuma camada carregada para escalar.' }] };
    }
    lastKnownState = lastKnownState.map((l) => ({
      ...l,
      speed: clamp(l.speed * factor, 0, 80),
      accelY: clamp(l.accelY * factor, -50, 50),
      shapeRadius: clamp((l.shapeRadius ?? 1.5) * factor, 0.1, 10),
      size: {
        start: clamp(l.size.start * factor, 0, 8),
        mid: clamp(l.size.mid * factor, 0, 8),
        end: clamp(l.size.end * factor, 0, 8),
      },
    }));
    const sent = sendToSimulator({ type: 'SET_LAYERS', layers: lastKnownState, triggerBurst });
    return {
      isError: !sent,
      content: [{ type: 'text', text: sent ? `VFX escalado em ${factor}x (${lastKnownState.length} camadas).` : 'Simulador desconectado.' }],
    };
  }
);

// TOOL 12: retime_vfx
server.tool(
  'retime_vfx',
  'Ajusta Lifetime, EmitDelay, Rate e RotSpeed em conjunto sem quebrar a sincronia das fases (>1 mais lento, <1 mais rápido).',
  {
    multiplier: z.number().min(0.25).max(4),
    triggerBurst: z.boolean().default(false),
  },
  async ({ multiplier, triggerBurst }) => {
    if (lastKnownState.length === 0) {
      return { isError: true, content: [{ type: 'text', text: 'Nenhuma camada carregada para retime.' }] };
    }
    lastKnownState = lastKnownState.map((l) => ({
      ...l,
      lifetime: clamp(l.lifetime * multiplier, 0.15, 5),
      emitDelay: clamp((l.emitDelay ?? 0) * multiplier, 0, 5),
      rate: clamp(l.rate / multiplier, 0, 200),
      rotSpeed: clamp((l.rotSpeed ?? 0) / multiplier, -360, 360),
      // oneshot já acompanha o lifetime; os outros modos precisam do fps reajustado
      ...(l.flipbookLayout && l.flipbookLayout !== 'none' && l.flipbookMode !== 'oneshot'
        ? { flipbookFps: clamp((l.flipbookFps ?? 30) / multiplier, 1, 60) }
        : {}),
    }));
    const sent = sendToSimulator({ type: 'SET_LAYERS', layers: lastKnownState, triggerBurst });
    return {
      isError: !sent,
      content: [{ type: 'text', text: sent ? `Timing ajustado por ${multiplier}x (${lastKnownState.length} camadas).` : 'Simulador desconectado.' }],
    };
  }
);

// TOOL 13: retheme_palette
server.tool(
  'retheme_palette',
  'Remapeia cores das camadas por função visual (core, midtone, smoke, sparks) preservando hierarquia de luminância.',
  {
    core: ColorSchema.optional(),
    midtone: ColorSchema.optional(),
    smoke: ColorSchema.optional(),
    sparks: ColorSchema.optional(),
    triggerBurst: z.boolean().default(false),
  },
  async ({ core, midtone, smoke, sparks, triggerBurst }) => {
    if (lastKnownState.length === 0) {
      return { isError: true, content: [{ type: 'text', text: 'Nenhuma camada carregada.' }] };
    }
    const mappedRoles: Record<string, string> = {};
    lastKnownState = lastKnownState.map((l) => {
      const lower = l.name.toLowerCase();
      let role: 'core' | 'midtone' | 'smoke' | 'sparks' = 'midtone';
      if (l.additive === false || l.texturePreset === 'smoke' || /smoke|fumac|dust|poeira/.test(lower)) {
        role = 'smoke';
      } else if (l.texturePreset === 'spark' || Math.abs(l.squash) > 0.7 || /spark|faisc|raio|trail/.test(lower)) {
        role = 'sparks';
      } else if (/core|flash|nucleo|glow|impact|hit/.test(lower)) {
        role = 'core';
      }
      mappedRoles[l.name] = role;
      const chosen = role === 'core' ? (core ?? midtone)
        : role === 'smoke' ? smoke
        : role === 'sparks' ? (sparks ?? core ?? midtone)
        : (midtone ?? core);
      return chosen ? { ...l, color: chosen } : l;
    });
    const sent = sendToSimulator({ type: 'SET_LAYERS', layers: lastKnownState, triggerBurst });
    return {
      isError: !sent,
      content: [{ type: 'text', text: sent ? `Paleta aplicada por papel: ${JSON.stringify(mappedRoles)}` : 'Simulador desconectado.' }],
    };
  }
);

// TOOL 14: solo_layer
server.tool(
  'solo_layer',
  'Isola uma única camada para depuração visual (passe "ALL" ou omita identifier para restaurar todas).',
  {
    identifier: z.string().optional(),
  },
  async ({ identifier }) => {
    if (lastKnownState.length === 0) {
      return { isError: true, content: [{ type: 'text', text: 'Nenhuma camada carregada.' }] };
    }
    if (!identifier || identifier === 'ALL') {
      if (savedVisibilityBeforeSolo) {
        lastKnownState = lastKnownState.map((l) => ({
          ...l,
          visible: savedVisibilityBeforeSolo![l.id ?? l.name] ?? true,
        }));
        savedVisibilityBeforeSolo = null;
      } else {
        lastKnownState = lastKnownState.map((l) => ({ ...l, visible: true }));
      }
      const sent = sendToSimulator({ type: 'SET_LAYERS', layers: lastKnownState, triggerBurst: false });
      return { isError: !sent, content: [{ type: 'text', text: sent ? 'Solo desativado; visibilidade restaurada.' : 'Simulador desconectado.' }] };
    }

    const exists = lastKnownState.some((l) => l.id === identifier || l.name === identifier);
    if (!exists) {
      return { isError: true, content: [{ type: 'text', text: `Camada "${identifier}" não encontrada.` }] };
    }
    if (!savedVisibilityBeforeSolo) {
      savedVisibilityBeforeSolo = {};
      for (const l of lastKnownState) {
        savedVisibilityBeforeSolo[l.id ?? l.name] = l.visible !== false;
      }
    }
    lastKnownState = lastKnownState.map((l) => ({
      ...l,
      visible: l.id === identifier || l.name === identifier,
    }));
    const sent = sendToSimulator({ type: 'SET_LAYERS', layers: lastKnownState, triggerBurst: false });
    return { isError: !sent, content: [{ type: 'text', text: sent ? `Camada "${identifier}" isolada (Solo).` : 'Simulador desconectado.' }] };
  }
);

// TOOL 15: duplicate_layer
server.tool(
  'duplicate_layer',
  'Duplica uma camada existente pelo nome ou ID.',
  {
    identifier: z.string().min(1),
    newName: z.string().min(1).max(50).optional(),
  },
  async ({ identifier, newName }) => {
    const src = lastKnownState.find((l) => l.id === identifier || l.name === identifier);
    if (!src) {
      return { isError: true, content: [{ type: 'text', text: `Camada "${identifier}" não encontrada.` }] };
    }
    const clone: ExportableLayer = {
      ...structuredClone(src),
      id: randomUUID(),
      name: newName || `${src.name}_Copy`,
    };
    lastKnownState = [...lastKnownState, clone];
    const sent = sendToSimulator({ type: 'SET_LAYERS', layers: lastKnownState, triggerBurst: false });
    return {
      isError: !sent,
      content: [{ type: 'text', text: sent ? `Camada "${src.name}" duplicada como "${clone.name}".` : 'Simulador desconectado.' }],
    };
  }
);

// TOOL 16: get_user_annotations
server.tool(
  'get_user_annotations',
  'Lê os Pins de Feedback (comentários com coordenadas e timestamp) colocados pelo usuário na viewport.',
  {},
  async () => ({
    content: [{ type: 'text', text: JSON.stringify(lastAnnotations, null, 2) }],
  })
);

// TOOL 17: clear_user_annotations
server.tool(
  'clear_user_annotations',
  'Limpa os Pins de Feedback após atender os comentários do usuário.',
  {},
  async () => {
    lastAnnotations = [];
    const sent = sendToSimulator({ type: 'CLEAR_ANNOTATIONS' });
    return {
      isError: !sent,
      content: [{ type: 'text', text: sent ? 'Pins de feedback limpos.' : 'Simulador desconectado.' }],
    };
  }
);

// TOOL 18: get_texture_catalog
server.tool(
  'get_texture_catalog',
  'Retorna um mosaico visual numerado da biblioteca padrão de 152 assets (Kenney + SyphoDev + Gemini + user; os de pack user são flipbooks: use o campo flipbook nas camadas; o pack roblox são assets rbxassetid:// que o usuário adicionou à galeria pela interface, use o textureId exatamente como vier) filtrável por categoria e pack. Use textureId: "lib:<id>" nas camadas!',
  {
    category: z.string().optional().describe('Categoria: all, cracks, elements, flares, impacts, masks, rings, shapes, shards, sigils, slashes, smoke, specks, stars, swirls'),
    pack: z.enum(['all', 'kenney', 'syphodev', 'gemini', 'user', 'roblox']).default('all'),
    limit: z.number().min(4).max(24).default(16),
  },
  async ({ category, pack, limit }) => {
    try {
      const requestId = randomUUID();
      if (!sendToSimulator({ type: 'GET_TEXTURE_CATALOG', requestId, category, pack, limit })) {
        throw new Error('Simulador desconectado.');
      }
      const res = await registerPending<{ base64: string; catalog: unknown[]; totalAvailable: number; categories: string[] }>(
        requestId,
        8000,
        'Timeout aguardando catálogo de texturas.'
      );
      return {
        content: [
          { type: 'image', data: res.base64, mimeType: 'image/png' },
          {
            type: 'text',
            text: `Biblioteca de Assets (${res.catalog.length} exibidos de ${res.totalAvailable} disponíveis).\nCategorias disponíveis: ${res.categories.join(', ')}\nAssets:\n${JSON.stringify(res.catalog, null, 2)}`,
          },
        ],
      };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: (err as Error).message }] };
    }
  }
);

// TOOL 19: generate_texture
server.tool(
  'generate_texture',
  'Gera uma nova máscara procedural (voronoi, spiral, burst_rays, soft_cloud, ring_energy), aplica no simulador (custom:<name>) e salva PNG para upload no Roblox Studio.',
  {
    name: z.string().min(1).max(40),
    style: z.enum(['voronoi', 'spiral', 'burst_rays', 'soft_cloud', 'ring_energy']),
    spikes: z.number().min(2).max(24).default(6),
    twist: z.number().min(-10).max(10).default(3),
    falloff: z.number().min(0.5).max(4).default(1.8),
    contrast: z.number().min(0.5).max(3).default(1.2),
  },
  async (spec) => {
    try {
      const requestId = randomUUID();
      if (!sendToSimulator({ type: 'GENERATE_TEXTURE', requestId, spec })) {
        throw new Error('Simulador desconectado.');
      }
      const res = await registerPending<{ key: string; pngBase64: string }>(
        requestId,
        5000,
        'Timeout aguardando geração da textura.'
      );

      const texDir = path.join(DEFAULT_EXPORT_DIR, 'textures');
      await mkdir(texDir, { recursive: true });
      const safeFile = spec.name.replace(/[^a-zA-Z0-9_-]/g, '_') || 'custom_mask';
      const pngPath = path.join(texDir, `${safeFile}.png`);
      await writeFile(pngPath, Buffer.from(res.pngBase64, 'base64'));

      return {
        content: [
          { type: 'image', data: res.pngBase64, mimeType: 'image/png' },
          {
            type: 'text',
            text: `Textura procedural "${res.key}" gerada! Use textureId: "${res.key}" em qualquer camada. PNG salvo para upload no Roblox Studio em: ${pngPath}`,
          },
        ],
      };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: (err as Error).message }] };
    }
  }
);

// TOOL 20: audit_vfx
server.tool(
  'audit_vfx',
  'Linter de performance Roblox mobile e qualidade visual: calcula pico de partículas, índice de overdraw/fill-rate, clipping e sugestões antes da exportação.',
  {},
  async () => {
    const report = auditVfxLayers(lastKnownState, latestTelemetry);
    return {
      content: [{ type: 'text', text: JSON.stringify(report, null, 2) }],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[MCP] Servidor roblox-vfx-lab-mcp v2.0.0 iniciado via stdio.');
}

main();
