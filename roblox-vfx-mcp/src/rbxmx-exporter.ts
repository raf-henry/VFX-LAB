export interface ExportableLayer {
  id?: string;
  name: string;
  visible?: boolean;
  rate: number;
  burst: number;
  emitDelay?: number;
  speed: number;
  spreadAngle: number;
  drag: number;
  accelY: number;
  lifetime: number;
  squash: number;
  rotation?: number;
  rotSpeed?: number;
  texturePreset?: 'glow' | 'spark' | 'smoke' | 'ring' | 'star' | 'slash';
  textureId?: string;
  shape?: 'point' | 'sphere' | 'box' | 'disc' | 'cylinder';
  shapeRadius?: number;
  color: { start: string; end: string };
  size: { start: number; mid: number; end: number };
  transparency?: { start: number; mid: number; end: number };
  additive?: boolean;
  lockedToPart?: boolean;
  flipbookLayout?: 'none' | '2x2' | '4x4' | '8x8';
  flipbookMode?: 'loop' | 'oneshot' | 'pingpong' | 'random';
  flipbookFps?: number;
  flipbookStartRandom?: boolean;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export interface ExportOptions {
  /**
   * Mapa de texturas do lab para assets do Roblox.
   * Chave: o textureId usado no lab (ex.: "lib:kenney_smoke_04", "custom:minha_mascara")
   * ou "preset:<nome>" (ex.: "preset:smoke"). Valor: "rbxassetid://123" ou só "123".
   */
  textureAssetIds?: Record<string, string>;
}

export interface TextureFallback {
  layer: string;
  requested: string;
  usedTexture: string;
}

export interface ExportResult {
  xml: string;
  emitterCount: number;
  /** Camadas com forma (sphere/box/disc/cylinder) que ganharam um Part próprio dimensionado. */
  shapedLayers: string[];
  /** Camadas cuja textura não tinha asset do Roblox e caíram na textura genérica. */
  textureFallbacks: TextureFallback[];
}

const PRESET_TEXTURES: Record<string, string> = {
  glow: 'rbxasset://textures/particles/sparkles_main.dds',
  spark: 'rbxasset://textures/particles/sparkles_main.dds',
  smoke: 'rbxasset://textures/particles/smoke_main.dds',
  ring: 'rbxasset://textures/particles/fire_sparks_main.dds',
  star: 'rbxasset://textures/particles/sparkles_main.dds',
  slash: 'rbxasset://textures/particles/sparkles_main.dds',
};

/** Enum.ParticleFlipbookLayout / Enum.ParticleFlipbookMode */
const FLIPBOOK_LAYOUT_TOKENS: Record<string, number> = { none: 0, '2x2': 1, '4x4': 2, '8x8': 3 };
const FLIPBOOK_MODE_TOKENS: Record<string, number> = { loop: 0, oneshot: 1, pingpong: 2, random: 3 };

/** Enum.ParticleEmitterShape */
const SHAPE_TOKENS: Record<string, number> = {
  box: 0,
  sphere: 1,
  cylinder: 2,
  disc: 3,
};

/**
 * Variação aleatória aplicada pelo simulador em spawn()
 * (particle-engine-3d.ts): speed × [0,8; 1,2] e lifetime × [0,85; 1,15].
 * O export usa as mesmas faixas para o Studio reproduzir o que foi aprovado no lab.
 */
const SPEED_VARIATION = { min: 0.8, max: 1.2 };
const LIFETIME_VARIATION = { min: 0.85, max: 1.15 };

const ROOT_REF = 'RBX_ROOT_PART';
const ROOT_Y = 5;

const PLAY_MODULE_SOURCE = `-- Gerado pelo Roblox VFX Lab.
-- Uso: require(efeito.PlayVfx)(efeito)
-- Dispara cada ParticleEmitter com EmitCount partículas depois de EmitDelay segundos.
-- Emitters com Rate > 0 também emitem continuamente enquanto Enabled = true.
return function(root: Instance)
	for _, emitter in root:GetDescendants() do
		if emitter:IsA("ParticleEmitter") then
			local count = emitter:FindFirstChild("EmitCount")
			local delay = emitter:FindFirstChild("EmitDelay")
			task.delay(if delay then delay.Value else 0, function()
				emitter:Emit(if count then count.Value else 10)
			end)
		end
	end
end
`;

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits = 4): number {
  return Number(value.toFixed(digits));
}

function isValidHex(hex: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(hex);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hexToFloatRgb(hex: string): [string, string, string] {
  const safeHex = isValidHex(hex) ? hex : '#ffffff';
  const n = parseInt(safeHex.slice(1), 16);
  const r = (((n >> 16) & 255) / 255).toFixed(4);
  const g = (((n >> 8) & 255) / 255).toFixed(4);
  const b = ((n & 255) / 255).toFixed(4);
  return [r, g, b];
}

function isRobloxTextureUrl(value: string): boolean {
  return value.startsWith('rbxassetid://') || value.startsWith('rbxasset://');
}

function normalizeAssetValue(value: string | undefined): string | null {
  const v = value?.trim();
  if (!v) return null;
  if (isRobloxTextureUrl(v)) return v;
  if (/^\d+$/.test(v)) return `rbxassetid://${v}`;
  return null;
}

function resolveTexture(
  layer: ExportableLayer,
  map: Record<string, string>
): { url: string; fallback: TextureFallback | null } {
  const raw = layer.textureId?.trim() || '';
  const preset = layer.texturePreset ?? 'glow';

  if (raw && isRobloxTextureUrl(raw)) return { url: raw, fallback: null };

  const requested = raw || `preset:${preset}`;
  const mapped = normalizeAssetValue(map[requested]);
  if (mapped) return { url: mapped, fallback: null };

  const usedTexture = PRESET_TEXTURES[preset] || PRESET_TEXTURES.glow;
  return { url: usedTexture, fallback: { layer: layer.name, requested, usedTexture } };
}

function cframeXml(name: string, y: number): string {
  return `<CoordinateFrame name="${name}">
          <X>0</X><Y>${y}</Y><Z>0</Z>
          <R00>1</R00><R01>0</R01><R02>0</R02>
          <R10>0</R10><R11>1</R11><R12>0</R12>
          <R20>0</R20><R21>0</R21><R22>1</R22>
        </CoordinateFrame>`;
}

function identityCFrameXml(name: string): string {
  return cframeXml(name, 0);
}

export function validateLayersForRbxmx(layers: ExportableLayer[]): ValidationResult {
  const errors: string[] = [];
  if (!Array.isArray(layers) || layers.length === 0) {
    errors.push('A lista de camadas está vazia.');
    return { valid: false, errors };
  }

  const visible = layers.filter((l) => l.visible !== false);
  if (visible.length === 0) {
    errors.push('Nenhuma camada visível disponível para exportação.');
  }

  visible.forEach((layer, idx) => {
    const label = layer.name || `Camada_${idx + 1}`;
    if (!Number.isFinite(layer.lifetime) || layer.lifetime <= 0) {
      errors.push(`[${label}] Lifetime deve ser maior que 0.`);
    }
    if (!layer.color || !isValidHex(layer.color.start) || !isValidHex(layer.color.end)) {
      errors.push(`[${label}] ColorSequence deve usar formato hex válido (#RRGGBB).`);
    }
    if (!layer.size || !Number.isFinite(layer.size.start) || !Number.isFinite(layer.size.mid) || !Number.isFinite(layer.size.end)) {
      errors.push(`[${label}] SizeSequence possui valores numéricos inválidos.`);
    }
  });

  return { valid: errors.length === 0, errors };
}

function buildEmitterXml(layer: ExportableLayer, index: number, textureUrl: string, indent: string): string {
  const safeName = escapeXml((layer.name || `Emitter_${index + 1}`).trim());
  const refEmitter = `RBX_EMITTER_${index + 1}`;
  const refBurst = `RBX_BURST_${index + 1}`;
  const [r1, g1, b1] = hexToFloatRgb(layer.color?.start ?? '#ffffff');
  const [r2, g2, b2] = hexToFloatRgb(layer.color?.end ?? '#ffffff');

  const rate = clamp(layer.rate, 0, 500, 20);
  const burst = Math.round(clamp(layer.burst, 1, 500, 20));
  const emitDelay = clamp(layer.emitDelay ?? 0, 0, 10, 0);
  const speed = clamp(layer.speed, 0, 200, 10);
  const spread = clamp(layer.spreadAngle, 0, 180, 30);
  const drag = clamp(layer.drag, 0, 50, 0);
  const accelY = clamp(layer.accelY, -200, 200, 0);
  const lifetime = clamp(layer.lifetime, 0.05, 20, 1);
  const squash = clamp(layer.squash, -3, 3, 0);
  const rotation = clamp(layer.rotation ?? 0, 0, 360, 0);
  const rotSpeed = clamp(layer.rotSpeed ?? 0, -720, 720, 0);

  const speedMin = round(speed * SPEED_VARIATION.min);
  const speedMax = round(speed * SPEED_VARIATION.max);
  const lifeMin = round(Math.max(0.05, lifetime * LIFETIME_VARIATION.min));
  const lifeMax = round(lifetime * LIFETIME_VARIATION.max);

  const s0 = clamp(layer.size?.start ?? 0.5, 0, 20, 0.5);
  const s1 = clamp(layer.size?.mid ?? 1.0, 0, 20, 1.0);
  const s2 = clamp(layer.size?.end ?? 0.0, 0, 20, 0.0);

  const t0 = clamp(layer.transparency?.start ?? 0, 0, 1, 0);
  const t1 = clamp(layer.transparency?.mid ?? 0.25, 0, 1, 0.25);
  const t2 = clamp(layer.transparency?.end ?? 1, 0, 1, 1);

  const colorSeq = `0 ${r1} ${g1} ${b1} 0 1 ${r2} ${g2} ${b2} 0 `;
  const sizeSeq = `0 ${s0} 0 0.5 ${s1} 0 1 ${s2} 0 `;
  const squashSeq = `0 ${squash} 0 1 ${squash} 0 `;
  const transparencySeq = `0 ${t0} 0 0.5 ${t1} 0 1 ${t2} 0 `;

  // Enum.ParticleOrientation: 0 = FacingCamera, 2 = VelocityParallel
  const orientationToken = Math.abs(squash) > 0.05 ? 2 : 0;
  const flipLayout = FLIPBOOK_LAYOUT_TOKENS[layer.flipbookLayout ?? 'none'] ?? 0;
  const flipFps = Math.round(clamp(layer.flipbookFps ?? 30, 1, 60, 30));
  const flipbookXml = flipLayout > 0
    ? `\n${indent}    <token name="FlipbookLayout">${flipLayout}</token>`
      + `\n${indent}    <token name="FlipbookMode">${FLIPBOOK_MODE_TOKENS[layer.flipbookMode ?? 'loop'] ?? 0}</token>`
      + `\n${indent}    <NumberRange name="FlipbookFramerate">${flipFps} ${flipFps} </NumberRange>`
      + `\n${indent}    <bool name="FlipbookStartRandom">${Boolean(layer.flipbookStartRandom)}</bool>`
    : '';
  const shapeXml = layer.shape && layer.shape !== 'point' && SHAPE_TOKENS[layer.shape] !== undefined
    ? `\n${indent}    <token name="Shape">${SHAPE_TOKENS[layer.shape]}</token>`
    : '';
  // Camadas só de burst ficam desligadas: Emit() funciona com Enabled = false
  // e assim o efeito não dispara sozinho ao entrar no workspace.
  const enabled = rate > 0;

  const i = indent;
  return `${i}<Item class="ParticleEmitter" referent="${refEmitter}">
${i}  <Properties>
${i}    <string name="Name">${safeName}</string>
${i}    <Vector3 name="Acceleration">
${i}      <X>0</X>
${i}      <Y>${accelY}</Y>
${i}      <Z>0</Z>
${i}    </Vector3>
${i}    <ColorSequence name="Color">${colorSeq}</ColorSequence>
${i}    <float name="Drag">${drag}</float>
${i}    <bool name="Enabled">${enabled}</bool>
${i}    <NumberRange name="Lifetime">${lifeMin} ${lifeMax} </NumberRange>
${i}    <float name="LightEmission">${layer.additive !== false ? 1 : 0}</float>
${i}    <float name="LightInfluence">0</float>
${i}    <bool name="LockedToPart">${Boolean(layer.lockedToPart)}</bool>
${i}    <token name="Orientation">${orientationToken}</token>
${i}    <float name="Rate">${rate}</float>
${i}    <NumberRange name="RotSpeed">${rotSpeed} ${rotSpeed} </NumberRange>
${i}    <NumberRange name="Rotation">0 ${rotation} </NumberRange>${shapeXml}${flipbookXml}
${i}    <NumberSequence name="Size">${sizeSeq}</NumberSequence>
${i}    <NumberRange name="Speed">${speedMin} ${speedMax} </NumberRange>
${i}    <Vector2 name="SpreadAngle">
${i}      <X>${spread}</X>
${i}      <Y>${spread}</Y>
${i}    </Vector2>
${i}    <NumberSequence name="Squash">${squashSeq}</NumberSequence>
${i}    <Content name="Texture"><url>${escapeXml(textureUrl)}</url></Content>
${i}    <NumberSequence name="Transparency">${transparencySeq}</NumberSequence>
${i}  </Properties>
${i}  <Item class="IntValue" referent="${refBurst}">
${i}    <Properties>
${i}      <string name="Name">EmitCount</string>
${i}      <int64 name="Value">${burst}</int64>
${i}    </Properties>
${i}  </Item>
${i}  <Item class="NumberValue" referent="RBX_DELAY_${index + 1}">
${i}    <Properties>
${i}      <string name="Name">EmitDelay</string>
${i}      <double name="Value">${emitDelay}</double>
${i}    </Properties>
${i}  </Item>
${i}</Item>`;
}

/**
 * Emitters com forma precisam de um BasePart como pai: o volume de emissão
 * vem do tamanho do Part. Cada camada com forma ganha um Part invisível de
 * lado 2 × shapeRadius, soldado (Weld) ao Part raiz para acompanhar o efeito.
 */
function buildShapePartXml(layer: ExportableLayer, index: number, emitterXml: string): string {
  const safeName = escapeXml(`${(layer.name || `Emitter_${index + 1}`).trim()}_Shape`);
  const ref = `RBX_SHAPE_${index + 1}`;
  const side = round(Math.max(0.05, 2 * clamp(layer.shapeRadius ?? 1.5, 0.05, 50, 1.5)));
  return `    <Item class="Part" referent="${ref}">
      <Properties>
        <string name="Name">${safeName}</string>
        <bool name="Anchored">false</bool>
        <bool name="Massless">true</bool>
        <bool name="CanCollide">false</bool>
        <bool name="CanQuery">false</bool>
        <bool name="CanTouch">false</bool>
        <bool name="CastShadow">false</bool>
        <float name="Transparency">1</float>
        <Vector3 name="size">
          <X>${side}</X>
          <Y>${side}</Y>
          <Z>${side}</Z>
        </Vector3>
        ${cframeXml('CFrame', ROOT_Y)}
      </Properties>
      <Item class="Weld" referent="${ref}_WELD">
        <Properties>
          <string name="Name">ShapeWeld</string>
          <Ref name="Part0">${ROOT_REF}</Ref>
          <Ref name="Part1">${ref}</Ref>
          ${identityCFrameXml('C0')}
          ${identityCFrameXml('C1')}
        </Properties>
      </Item>
${emitterXml}
    </Item>`;
}

export function generateRbxmx(effectName: string, layers: ExportableLayer[], options: ExportOptions = {}): ExportResult {
  const validation = validateLayersForRbxmx(layers);
  if (!validation.valid) {
    throw new Error(`Falha na validação RBXMX: ${validation.errors.join(' | ')}`);
  }

  const map = options.textureAssetIds ?? {};
  const safeRootName = escapeXml((effectName || 'VFX_Export').trim());
  const visibleLayers = layers.filter((l) => l.visible !== false);

  const attachmentEmitters: string[] = [];
  const shapeParts: string[] = [];
  const shapedLayers: string[] = [];
  const textureFallbacks: TextureFallback[] = [];

  visibleLayers.forEach((layer, i) => {
    const { url, fallback } = resolveTexture(layer, map);
    if (fallback) textureFallbacks.push(fallback);

    const hasShape = Boolean(layer.shape && layer.shape !== 'point' && SHAPE_TOKENS[layer.shape] !== undefined);
    if (hasShape) {
      shapedLayers.push(layer.name);
      shapeParts.push(buildShapePartXml(layer, i, buildEmitterXml(layer, i, url, '      ')));
    } else {
      attachmentEmitters.push(buildEmitterXml(layer, i, url, '      '));
    }
  });

  const xml = `<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.roblox.com/roblox.xsd" version="4">
  <External>null</External>
  <External>nil</External>
  <Item class="Part" referent="${ROOT_REF}">
    <Properties>
      <string name="Name">${safeRootName}</string>
      <bool name="Anchored">true</bool>
      <bool name="CanCollide">false</bool>
      <bool name="CanQuery">false</bool>
      <bool name="CanTouch">false</bool>
      <bool name="CastShadow">false</bool>
      <float name="Transparency">1</float>
      <Vector3 name="size">
        <X>1</X>
        <Y>1</Y>
        <Z>1</Z>
      </Vector3>
      ${cframeXml('CFrame', ROOT_Y)}
    </Properties>
    <Item class="ModuleScript" referent="RBX_PLAY_MODULE">
      <Properties>
        <string name="Name">PlayVfx</string>
        <ProtectedString name="Source"><![CDATA[${PLAY_MODULE_SOURCE}]]></ProtectedString>
      </Properties>
    </Item>
    <Item class="Attachment" referent="RBX_ROOT_ATT">
      <Properties>
        <string name="Name">VFX_Root</string>
      </Properties>
${attachmentEmitters.join('\n')}
    </Item>
${shapeParts.join('\n')}
  </Item>
</roblox>
`;

  return {
    xml,
    emitterCount: visibleLayers.length,
    shapedLayers,
    textureFallbacks,
  };
}

/** Mantido por compatibilidade: devolve só o XML. */
export function generateRbxmxXml(effectName: string, layers: ExportableLayer[], options: ExportOptions = {}): string {
  return generateRbxmx(effectName, layers, options).xml;
}
