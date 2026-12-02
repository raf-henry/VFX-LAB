import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { generateRbxmxXml, ExportableLayer } from './rbxmx-exporter.js';

const WS_PORT = Number(process.env.VFX_WS_PORT || 8765);
const DEFAULT_EXPORT_DIR = process.env.VFX_EXPORT_DIR || path.resolve(process.cwd(), 'exports');

const wss = new WebSocketServer({ port: WS_PORT, host: '127.0.0.1' });
let browserClient: WebSocket | null = null;
let lastKnownState: ExportableLayer[] = [];

interface PendingRequest {
  resolve: (data: string) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

const pendingScreenshots = new Map<string, PendingRequest>();

wss.on('listening', () => {
  console.error(`[MCP-WS] Servidor WebSocket escutando em ws://localhost:${WS_PORT}`);
});

wss.on('error', (err) => {
  console.error(`[MCP-WS] Erro no servidor WebSocket: ${err.message}`);
});

wss.on('connection', (ws) => {
  browserClient = ws;
  console.error('[MCP-WS] Simulador Angular conectado.');

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'STATE_SYNC' && Array.isArray(msg.layers)) {
        lastKnownState = msg.layers;
      } else if (msg.type === 'PREVIEW_RESULT' && msg.requestId) {
        const pending = pendingScreenshots.get(msg.requestId);
        if (pending) {
          clearTimeout(pending.timer);
          pendingScreenshots.delete(msg.requestId);
          pending.resolve(msg.base64);
        }
      }
    } catch (err) {
      console.error('[MCP-WS] Erro ao processar mensagem do navegador:', err);
    }
  });

  ws.on('close', () => {
    if (browserClient === ws) {
      browserClient = null;
      console.error('[MCP-WS] Simulador Angular desconectado.');
    }
  });
});

function sendToSimulator(payload: Record<string, unknown>): boolean {
  if (!browserClient || browserClient.readyState !== WebSocket.OPEN) return false;
  browserClient.send(JSON.stringify(payload));
  return true;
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

const LayerSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1).max(50),
  visible: z.boolean().default(true),
  rate: z.number().min(0).max(200),
  burst: z.number().min(1).max(120),
  speed: z.number().min(0).max(80),
  spreadAngle: z.number().min(0).max(180),
  drag: z.number().min(0).max(12),
  accelY: z.number().min(-50).max(50),
  lifetime: z.number().min(0.15).max(5),
  squash: z.number().min(-1.5).max(2.5),
  color: ColorSchema,
  size: SizeSchema,
  additive: z.boolean().default(true),
  lockedToPart: z.boolean().default(false),
});

const server = new McpServer({
  name: 'roblox-vfx-lab-mcp',
  version: '1.0.0',
});

// TOOL 1: get_vfx_state
server.tool(
  'get_vfx_state',
  'Retorna todas as camadas de partículas atualmente abertas no simulador 3D.',
  {},
  async () => ({
    content: [{ type: 'text', text: JSON.stringify(lastKnownState, null, 2) }],
  })
);

// TOOL 2: set_vfx_layers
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

// TOOL 3: update_layer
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
      content: [
        {
          type: 'text',
          text: sent ? `Camada "${lastKnownState[idx].name}" atualizada.` : 'Simulador desconectado.',
        },
      ],
    };
  }
);

// TOOL 4: trigger_burst
server.tool(
  'trigger_burst',
  'Dispara um burst (Emit) em todas as camadas visíveis do simulador.',
  {},
  async () => {
    const sent = sendToSimulator({ type: 'TRIGGER_BURST' });
    return {
      isError: !sent,
      content: [{ type: 'text', text: sent ? 'Burst disparado.' : 'Simulador desconectado.' }],
    };
  }
);

// TOOL 5: set_camera_angle
server.tool(
  'set_camera_angle',
  'Posiciona a câmera 3D do simulador em um ângulo padrão para inspeção visual.',
  {
    preset: z.enum(['front', 'top', 'isometric', 'side', 'low']),
    distance: z.number().min(4).max(60).default(16),
    targetY: z.number().min(-5).max(15).default(2),
  },
  async ({ preset, distance, targetY }) => {
    const sent = sendToSimulator({ type: 'SET_CAMERA', preset, distance, targetY });
    return {
      isError: !sent,
      content: [
        {
          type: 'text',
          text: sent ? `Câmera posicionada em "${preset}" (distância ${distance}).` : 'Simulador desconectado.',
        },
      ],
    };
  }
);

// TOOL 6: get_vfx_preview
server.tool(
  'get_vfx_preview',
  'Captura um screenshot Base64 do canvas 3D para inspeção visual do VFX.',
  {
    triggerBurst: z.boolean().default(false),
    delayMs: z.number().min(0).max(2000).default(200),
  },
  async ({ triggerBurst, delayMs }) => {
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const requestId = randomUUID();
        if (!sendToSimulator({ type: 'CAPTURE_PREVIEW', requestId, triggerBurst, delayMs })) {
          return reject(new Error('Simulador desconectado. Abra http://localhost:4200 no navegador.'));
        }
        const timer = setTimeout(() => {
          pendingScreenshots.delete(requestId);
          reject(new Error('Timeout aguardando captura do canvas.'));
        }, 5000);
        pendingScreenshots.set(requestId, { resolve, reject, timer });
      });

      return {
        content: [
          { type: 'image', data: base64, mimeType: 'image/jpeg' },
          { type: 'text', text: `Preview capturado (triggerBurst=${triggerBurst}, delayMs=${delayMs}).` },
        ],
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: (err as Error).message }],
      };
    }
  }
);

// TOOL 7: export_rbxmx_file
server.tool(
  'export_rbxmx_file',
  'Valida e salva um arquivo .rbxmx nativo do Roblox pronto para arrastar no Studio.',
  {
    effectName: z.string().min(1).max(60),
    outputDir: z.string().optional(),
  },
  async ({ effectName, outputDir }) => {
    try {
      const safeName = effectName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'VFX_Export';
      const targetDir = outputDir ? path.resolve(outputDir) : DEFAULT_EXPORT_DIR;
      const filePath = path.join(targetDir, `${safeName}.rbxmx`);

      const xml = generateRbxmxXml(safeName, lastKnownState);
      await mkdir(targetDir, { recursive: true });
      await writeFile(filePath, xml, 'utf-8');

      return {
        content: [{ type: 'text', text: `Arquivo .rbxmx salvo com sucesso em: ${filePath}` }],
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Erro ao exportar .rbxmx: ${(err as Error).message}` }],
      };
    }
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[MCP] Servidor roblox-vfx-lab-mcp iniciado via stdio.');
}

main();
