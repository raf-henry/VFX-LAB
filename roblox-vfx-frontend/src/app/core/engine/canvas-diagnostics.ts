import { ProceduralTextureSpec, SceneTheme, TEXTURE_PRESET_ASSETS, TexturePreset } from '../models/emitter-layer.model';

export interface FramePixelMetrics {
  clippingPct: number;
  coveragePct: number;
  edgeLeakPct: number;
  contrastWarning: boolean;
  framingAlert: 'ok' | 'too_small' | 'clipped_edges';
}

export interface ContactSheetFrameInput {
  delayMs: number;
  canvas: HTMLCanvasElement;
  totalParticles: number;
  clippingPct: number;
}

const THEME_BG_RGB: Record<SceneTheme, [number, number, number]> = {
  night: [9, 12, 18],
  dusk: [26, 19, 41],
  day: [125, 167, 201],
  neutral: [38, 42, 51],
};

export function analyzeCanvasPixels(
  canvas: HTMLCanvasElement,
  theme: SceneTheme
): FramePixelMetrics {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width === 0 || canvas.height === 0) {
    return { clippingPct: 0, coveragePct: 0, edgeLeakPct: 0, contrastWarning: false, framingAlert: 'ok' };
  }

  const w = canvas.width;
  const h = canvas.height;
  const data = ctx.getImageData(0, 0, w, h).data;
  const [bgR, bgG, bgB] = THEME_BG_RGB[theme] ?? THEME_BG_RGB.night;

  let total = 0;
  let clipped = 0;
  let covered = 0;
  let edgeTotal = 0;
  let edgeCovered = 0;
  let lowContrastBright = 0;

  // Sample every 2nd pixel for speed (<1ms)
  const step = 2;
  const marginX = Math.max(4, Math.floor(w * 0.04));
  const marginY = Math.max(4, Math.floor(h * 0.04));

  for (let y = 0; y < h; y += step) {
    const isEdgeY = y < marginY || y >= h - marginY;
    for (let x = 0; x < w; x += step) {
      const idx = (y * w + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      total++;

      if (r >= 250 && g >= 250 && b >= 250) {
        clipped++;
      }

      const diff = Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB);
      const isEffectPixel = diff > 42;
      if (isEffectPixel) {
        covered++;
        if (theme === 'day' && r > 175 && g > 175 && b > 175 && diff < 120) {
          lowContrastBright++;
        }
      }

      if (isEdgeY || x < marginX || x >= w - marginX) {
        edgeTotal++;
        if (isEffectPixel) edgeCovered++;
      }
    }
  }

  const clippingPct = total > 0 ? Number(((clipped / total) * 100).toFixed(2)) : 0;
  const coveragePct = total > 0 ? Number(((covered / total) * 100).toFixed(2)) : 0;
  const edgeLeakPct = edgeTotal > 0 ? Number(((edgeCovered / edgeTotal) * 100).toFixed(2)) : 0;
  const contrastWarning = theme === 'day' && covered > 20 && (lowContrastBright / covered) > 0.35;

  let framingAlert: 'ok' | 'too_small' | 'clipped_edges' = 'ok';
  if (coveragePct < 3) framingAlert = 'too_small';
  else if (edgeLeakPct > 18) framingAlert = 'clipped_edges';

  return { clippingPct, coveragePct, edgeLeakPct, contrastWarning, framingAlert };
}

export function buildContactSheetBase64(frames: ContactSheetFrameInput[]): string {
  const count = frames.length;
  const cols = count <= 4 ? 2 : 3;
  const rows = Math.ceil(count / cols);
  const cellW = 384;
  const cellH = 240;
  const pad = 6;

  const sheet = document.createElement('canvas');
  sheet.width = cols * cellW + (cols + 1) * pad;
  sheet.height = rows * cellH + (rows + 1) * pad;
  const ctx = sheet.getContext('2d')!;

  ctx.fillStyle = '#05070c';
  ctx.fillRect(0, 0, sheet.width, sheet.height);

  frames.forEach((frame, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (cellW + pad);
    const y = pad + row * (cellH + pad);

    ctx.drawImage(frame.canvas, x, y, cellW, cellH);

    // Cell border
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, cellW, cellH);

    // Stamp badge
    const label = `t=${(frame.delayMs / 1000).toFixed(2)}s | ${frame.totalParticles}p | clip ${frame.clippingPct.toFixed(1)}%`;
    ctx.font = 'bold 12px monospace';
    const textW = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
    ctx.fillRect(x + 6, y + 6, textW + 12, 20);
    ctx.fillStyle = frame.clippingPct > 8 ? '#fbbf24' : '#38bdf8';
    ctx.fillText(label, x + 12, y + 20);
  });

  return sheet.toDataURL('image/jpeg', 0.84).split(',')[1];
}

export function buildDiffComparisonBase64(
  beforeDataUrl: string,
  afterCanvas: HTMLCanvasElement,
  summaryText: string
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const cellW = 384;
      const cellH = 260;
      const headerH = 28;
      const pad = 8;

      const out = document.createElement('canvas');
      out.width = cellW * 2 + pad * 3;
      out.height = cellH + headerH + pad * 2;
      const ctx = out.getContext('2d')!;

      ctx.fillStyle = '#05070c';
      ctx.fillRect(0, 0, out.width, out.height);

      ctx.font = 'bold 12px monospace';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(summaryText, pad, 19);

      // Left: BEFORE
      ctx.drawImage(img, pad, headerH + pad, cellW, cellH);
      ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
      ctx.fillRect(pad + 6, headerH + pad + 6, 72, 20);
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('ANTES', pad + 14, headerH + pad + 20);

      // Right: AFTER
      const rightX = pad * 2 + cellW;
      ctx.drawImage(afterCanvas, rightX, headerH + pad, cellW, cellH);
      ctx.fillStyle = 'rgba(2, 6, 23, 0.82)';
      ctx.fillRect(rightX + 6, headerH + pad + 6, 76, 20);
      ctx.fillStyle = '#34d399';
      ctx.fillText('DEPOIS', rightX + 14, headerH + pad + 20);

      resolve(out.toDataURL('image/jpeg', 0.85).split(',')[1]);
    };
    img.onerror = () => {
      resolve(afterCanvas.toDataURL('image/jpeg', 0.85).split(',')[1]);
    };
    img.src = beforeDataUrl.startsWith('data:') ? beforeDataUrl : `data:image/jpeg;base64,${beforeDataUrl}`;
  });
}

export function generateProceduralMaskCanvas(spec: ProceduralTextureSpec, size = 256): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;

  const half = size / 2;
  const spikes = Math.max(2, Math.min(24, spec.spikes ?? 6));
  const twist = spec.twist ?? 3.0;
  const falloff = Math.max(0.5, Math.min(4, spec.falloff ?? 1.8));
  const contrast = Math.max(0.5, Math.min(3, spec.contrast ?? 1.2));

  // Deterministic pseudo-random points for Voronoi
  const seeds: [number, number][] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i * 2.39996) % (Math.PI * 2);
    const r = 0.15 + ((i * 0.37) % 0.72);
    seeds.push([0.5 + Math.cos(a) * r * 0.45, 0.5 + Math.sin(a) * r * 0.45]);
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x - half) / half;
      const ny = (y - half) / half;
      const dist = Math.sqrt(nx * nx + ny * ny);
      const angle = Math.atan2(ny, nx);

      let val = 0;
      const radialMask = Math.max(0, 1 - Math.pow(Math.min(1, dist), falloff));

      if (spec.style === 'voronoi') {
        const ux = x / size;
        const uy = y / size;
        let d1 = 99;
        let d2 = 99;
        for (let s = 0; s < seeds.length; s++) {
          const dx = ux - seeds[s][0];
          const dy = uy - seeds[s][1];
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < d1) { d2 = d1; d1 = d; }
          else if (d < d2) { d2 = d; }
        }
        const edge = Math.min(1, (d2 - d1) * 7.5);
        val = (1 - edge) * radialMask;
      } else if (spec.style === 'spiral') {
        const wave = 0.5 + 0.5 * Math.cos(angle * spikes + dist * twist * Math.PI * 2);
        val = Math.pow(wave, contrast) * radialMask;
      } else if (spec.style === 'burst_rays') {
        const ray = Math.pow(Math.abs(Math.cos(angle * (spikes / 2))), 2.2 * contrast);
        const core = Math.max(0, 1 - dist * 2.4);
        val = Math.min(1, core + ray * radialMask);
      } else if (spec.style === 'ring_energy') {
        const ring = Math.exp(-Math.pow((dist - 0.68) * 6.5 * contrast, 2));
        const mod = 0.75 + 0.25 * Math.sin(angle * spikes + twist);
        val = ring * mod;
      } else {
        // soft_cloud
        const n1 = Math.sin(nx * 5.2 + ny * 3.1) * Math.cos(ny * 4.7 - nx * 2.3);
        const n2 = Math.sin(nx * 10.5 - ny * 8.2) * 0.45;
        const noise = 0.55 + 0.45 * (n1 + n2);
        val = Math.max(0, Math.min(1, noise)) * radialMask;
      }

      const alpha = Math.max(0, Math.min(255, Math.round(Math.pow(Math.max(0, Math.min(1, val)), 1 / contrast) * 255)));
      const idx = (y * size + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = alpha;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return c;
}

export function buildTextureCatalogBase64(
  getPresetCanvas: (preset: TexturePreset) => HTMLCanvasElement,
  customEntries: { name: string; canvas: HTMLCanvasElement }[]
): { base64: string; catalog: { index: number; id: string; tags: string[]; isCustom: boolean }[] } {
  const presets = Object.keys(TEXTURE_PRESET_ASSETS) as TexturePreset[];
  const items: { id: string; tags: string[]; canvas: HTMLCanvasElement; isCustom: boolean }[] = [
    ...presets.map((p) => ({
      id: p,
      tags: TEXTURE_PRESET_ASSETS[p].tags,
      canvas: getPresetCanvas(p),
      isCustom: false,
    })),
    ...customEntries.map((c) => ({
      id: c.name,
      tags: ['custom', 'procedural'],
      canvas: c.canvas,
      isCustom: true,
    })),
  ];

  const cols = 3;
  const rows = Math.ceil(items.length / cols);
  const cellW = 192;
  const cellH = 192;
  const pad = 10;

  const out = document.createElement('canvas');
  out.width = cols * cellW + (cols + 1) * pad;
  out.height = rows * cellH + (rows + 1) * pad;
  const ctx = out.getContext('2d')!;

  ctx.fillStyle = '#090c12';
  ctx.fillRect(0, 0, out.width, out.height);

  const catalog = items.map((item, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (cellW + pad);
    const y = pad + row * (cellH + pad);

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(x, y, cellW, cellH);
    ctx.strokeStyle = '#334155';
    ctx.strokeRect(x, y, cellW, cellH);

    ctx.drawImage(item.canvas, x + 28, y + 16, 136, 136);

    ctx.font = 'bold 12px monospace';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(`#${i + 1} ${item.id}`, x + 8, y + 170);

    ctx.font = '10px monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(item.tags.join(', '), x + 8, y + 184);

    return { index: i + 1, id: item.id, tags: item.tags, isCustom: item.isCustom };
  });

  return { base64: out.toDataURL('image/png').split(',')[1], catalog };
}

export async function buildLibraryMosaicBase64(
  assets: {
    id: string; name: string; pack: string; category: string; tags: string[]; url: string; robloxAssetId: string;
    flipbook?: { layout: string; mode: string; fps?: number };
    /** textureId a usar na camada (padrão lib:<id>; assets do pack roblox usam rbxassetid://). */
    textureRef?: string;
  }[]
): Promise<{ base64: string; catalog: {
  index: number; textureId: string; name: string; pack: string; category: string; tags: string[]; robloxAssetId: string;
  flipbook?: { layout: string; mode: string; fps?: number };
}[] }> {
  const loadImg = (url: string) =>
    new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });

  const images = await Promise.all(assets.map((a) => loadImg(a.url)));
  const cols = 4;
  const rows = Math.max(1, Math.ceil(assets.length / cols));
  const cellW = 168;
  const cellH = 176;
  const pad = 8;

  const out = document.createElement('canvas');
  out.width = cols * cellW + (cols + 1) * pad;
  out.height = rows * cellH + (rows + 1) * pad;
  const ctx = out.getContext('2d')!;

  ctx.fillStyle = '#090c12';
  ctx.fillRect(0, 0, out.width, out.height);

  const catalog = assets.map((item, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (cellW + pad);
    const y = pad + row * (cellH + pad);

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(x, y, cellW, cellH);
    ctx.strokeStyle = '#334155';
    ctx.strokeRect(x, y, cellW, cellH);

    const img = images[i];
    if (img) {
      ctx.drawImage(img, x + 22, y + 10, 124, 124);
    }

    ctx.font = 'bold 11px monospace';
    ctx.fillStyle = '#38bdf8';
    const shortId = item.id.length > 20 ? item.id.slice(0, 19) + '…' : item.id;
    ctx.fillText(`#${i + 1} ${shortId}`, x + 6, y + 150);

    ctx.font = '10px monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`${item.pack} · ${item.category}${item.flipbook ? ` · ▶${item.flipbook.layout}` : ''}`, x + 6, y + 165);

    return {
      index: i + 1,
      textureId: item.textureRef ?? `lib:${item.id}`,
      name: item.name,
      pack: item.pack,
      category: item.category,
      tags: item.tags,
      robloxAssetId: item.robloxAssetId,
      ...(item.flipbook ? { flipbook: item.flipbook } : {}),
    };
  });

  return { base64: out.toDataURL('image/png').split(',')[1], catalog };
}
