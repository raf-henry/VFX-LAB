import { ExportableLayer } from './rbxmx-exporter.js';

export const DESIGN_RULES_DOC = `# Roblox VFX Design Rules (Direção de Arte)

## 0. Regra de Ouro — Biblioteca Padrão (Kenney + SyphoDev)
- **SEMPRE consulte \`get_texture_catalog(category)\` antes de criar um efeito** e aplique texturas reais da biblioteca usando \`textureId: "lib:<id>"\` (ex: \`lib:sypho_rings_ring_cel_00\`, \`lib:sypho_slashes_claw_cel_00\`, \`lib:kenney_smoke_04\`, \`lib:kenney_spark_01\`).
- Evite usar as texturas procedurais genéricas (\`textureId: ""\`) a menos que o usuário peça explicitamente.

## 1. Anatomia de um Bom Efeito (4 Fases)
1. **Antecipação (0.00s - 0.08s):** Carga curta ou contração opcional antes do golpe.
2. **Flash de Impacto (0.00s - 0.15s):** 1 a 3 partículas de alto brilho (\`additive: true\`, \`lifetime: 0.18..0.35s\`, \`size\` cresce rápido e some).
3. **Corpo / Silhueta (0.04s - 0.60s):** Anéis de choque (\`ring\`), cortes (\`slash\`) e faíscas direcionais (\`spark\`, \`squash: 1.2..2.0\`, \`drag: 3..6\`).
4. **Dissipação / Brasas (0.10s - 1.50s):** Fumaça não-aditiva (\`additive: false\`, \`texturePreset: "smoke"\`, \`rotSpeed: 30..60\`) e brasas leves.

## 2. Regra de Contraste e Clipping
- **Evite a "bola branca estourada":** Mantenha \`clippingPct < 8%\`. Se ultrapassar, reduza \`rate\`, diminua \`size.mid\`, troque camadas secundárias para \`additive: false\` ou escureça \`color.end\`.
- **Hierarquia 60-30-10:** 60% cor primária saturada (corpo), 30% cor escura/fumaça para contraste, 10% núcleo quente/claro (core).
- **Legibilidade no Tema Dia:** Pelo menos 1 camada deve usar \`additive: false\` com cor média/escura para manter silhueta sob céu claro.

## 3. Escala em Studs (Referência R15)
- Personagem R15 tem **5,3 studs** de altura.
- Punho/Golpe melee: \`bbox\` de **3 a 6 studs**.
- Explosão média / Habilidade AoE: \`bbox\` de **8 a 15 studs**.
- Ultimate / Mapa: **16+ studs**.
`;

export const MOBILE_BUDGETS_DOC = `# Roblox Mobile Performance Budgets

## Limites Práticos para 60 FPS em Mobile
- **Camadas visíveis simultâneas (ParticleEmitters):** ideal <= 5, máximo recomendado <= 8.
- **Partículas simultâneas no pico (todas as camadas somadas):**
  - Efeito comum (hit/aura): <= 120 partículas.
  - Ultimate / Explosão: <= 250 partículas.
- **Índice de Overdraw / Fill-Rate (\`sum(peakParticles * avgSize^2)\`):**
  - **Ótimo (A):** <= 250
  - **Bom (B):** 251 a 550
  - **Atenção (C):** 551 a 950 (risco de queda de FPS em mobile quando câmera está perto)
  - **Crítico (D):** > 950 (reduza \`size\`, \`rate\` ou \`lifetime\`)
- **Dica de Ouro:** Poucas partículas médias/grandes com boa textura e curva de transparência consomem muito menos GPU do que 150 partículas gigantes empilhadas.
`;

export const ARCHETYPES_DOC = `# Arquétipos de VFX para Roblox

## Impacto / Explosão (3-4 camadas)
- \`CoreFlash\`: rate 0, burst 3, emitDelay 0, lifetime 0.25, size 1.0 -> 3.8 -> 0, texture \`glow\`, additive true
- \`ShockwaveRing\`: rate 0, burst 2, emitDelay 0.04, lifetime 0.4, size 0.6 -> 4.5 -> 6.0, texture \`ring\`, additive true
- \`Sparks\`: rate 0, burst 40, emitDelay 0, speed 26, drag 5, accelY -14, squash 1.5, texture \`spark\`, additive true
- \`Smoke\`: rate 0, burst 14, emitDelay 0.1, speed 7, drag 3.5, accelY 3, lifetime 1.3, rotation 360, rotSpeed 40, texture \`smoke\`, additive false

## Aura Speedster / Energia Contínua (2-3 camadas)
- \`CoreAura\`: rate 24, speed 2.5, spreadAngle 180, shape \`sphere\`, shapeRadius 0.9, lockedToPart true, texture \`glow\`
- \`LightningStreaks\`: rate 45, speed 16, spreadAngle 35, squash 1.6, drag 1.5, texture \`spark\`

## Corte / Slash Melee (2-3 camadas)
- \`ArcSlash\`: rate 0, burst 4, speed 3, lifetime 0.25, squash 0.6, texture \`slash\`, additive true
- \`HitGlint\`: rate 0, burst 2, lifetime 0.2, texture \`star\`, additive true
- \`EdgeSparks\`: rate 0, burst 25, speed 20, drag 4.5, squash 1.4, texture \`spark\`
`;

export interface AuditReport {
  grade: 'A' | 'B' | 'C' | 'D';
  visibleLayers: number;
  estimatedPeakParticles: number;
  overdrawIndex: number;
  warnings: string[];
  suggestions: string[];
  perLayer: {
    name: string;
    peakParticles: number;
    avgSize: number;
    overdraw: number;
  }[];
}

export function auditVfxLayers(
  layers: ExportableLayer[],
  latestTelemetry?: {
    clippingPct?: number;
    coveragePct?: number;
    contrastWarning?: boolean;
    framingAlert?: string;
    bboxStuds?: { width: number; height: number; depth: number };
  } | null
): AuditReport {
  const visible = layers.filter((l) => l.visible !== false);
  const warnings: string[] = [];
  const suggestions: string[] = [];

  let totalPeak = 0;
  let totalOverdraw = 0;
  let additiveCount = 0;

  const perLayer = visible.map((l) => {
    const peak = Math.round(l.rate * l.lifetime + l.burst);
    const avgSize = Number((((l.size.start + l.size.mid + l.size.end) / 3) || 0.5).toFixed(2));
    const overdraw = Number((peak * avgSize * avgSize).toFixed(1));
    totalPeak += peak;
    totalOverdraw += overdraw;
    if (l.additive !== false) additiveCount++;
    return { name: l.name, peakParticles: peak, avgSize, overdraw };
  });

  if (visible.length === 0) {
    warnings.push('Nenhuma camada visível ativa.');
  }
  if (visible.length > 6) {
    warnings.push(`Muitas camadas simultâneas (${visible.length}). Ideal para mobile é <= 5.`);
    suggestions.push('Combine camadas semelhantes ou oculte camadas redundantes.');
  }
  if (totalPeak > 250) {
    warnings.push(`Pico estimado de partículas alto (${totalPeak} > 250).`);
    suggestions.push('Reduza rate/burst ou diminua lifetime das camadas secundárias.');
  }
  if (totalOverdraw > 550) {
    warnings.push(`Índice de overdraw/fill-rate elevado (${totalOverdraw.toFixed(0)}). Pode causar queda de FPS no Roblox mobile.`);
    suggestions.push('Use scale_vfx(0.8) ou diminua size.mid e burst nas camadas com maior overdraw.');
  }
  if (visible.length >= 2 && additiveCount === visible.length) {
    warnings.push('Todas as camadas usam AdditiveBlending (LightEmission=1), aumentando risco de bola branca e baixa leitura no tema Dia.');
    suggestions.push('Considere adicionar 1 camada de contraste/fumaça com additive: false.');
  }

  if (latestTelemetry) {
    if ((latestTelemetry.clippingPct ?? 0) > 8) {
      warnings.push(`Estouro de brilho/clipping branco detectado (${latestTelemetry.clippingPct}% > 8%).`);
      suggestions.push('Escureça color.end, reduza size.mid ou diminua rate nas camadas aditivas.');
    }
    if (latestTelemetry.contrastWarning) {
      warnings.push('Alerta de contraste no tema Dia: partículas claras somem contra o fundo claro.');
      suggestions.push('Adicione camada escura com additive: false para ancorar a silhueta.');
    }
    if (latestTelemetry.framingAlert === 'too_small') {
      warnings.push(`Cobertura de tela muito baixa (${latestTelemetry.coveragePct}%).`);
      suggestions.push('Use scale_vfx(1.4) ou aproxime a câmera com set_camera_angle.');
    } else if (latestTelemetry.framingAlert === 'clipped_edges') {
      warnings.push('O efeito está vazando para fora das bordas da câmera.');
      suggestions.push('Afaste a câmera ou reduza a escala com scale_vfx(0.75).');
    }
  }

  let grade: 'A' | 'B' | 'C' | 'D' = 'A';
  if (totalOverdraw > 950 || totalPeak > 400 || warnings.length >= 4) grade = 'D';
  else if (totalOverdraw > 550 || totalPeak > 250 || warnings.length >= 2) grade = 'C';
  else if (totalOverdraw > 250 || warnings.length >= 1) grade = 'B';

  return {
    grade,
    visibleLayers: visible.length,
    estimatedPeakParticles: totalPeak,
    overdrawIndex: Number(totalOverdraw.toFixed(1)),
    warnings,
    suggestions,
    perLayer,
  };
}
