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
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

const PRESET_TEXTURES: Record<string, string> = {
  glow: 'rbxasset://textures/particles/sparkles_main.dds',
  spark: 'rbxasset://textures/particles/sparkles_main.dds',
  smoke: 'rbxasset://textures/particles/smoke_main.dds',
  ring: 'rbxasset://textures/particles/fire_sparks_main.dds',
  star: 'rbxasset://textures/particles/sparkles_main.dds',
  slash: 'rbxasset://textures/particles/sparkles_main.dds',
};

const SHAPE_TOKENS: Record<string, number> = {
  box: 0,
  sphere: 1,
  cylinder: 2,
  disc: 3,
};

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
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

function buildEmitterXml(layer: ExportableLayer, index: number): string {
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
  const orientationToken = Math.abs(squash) > 0.05 ? 2 : 0;
  const rawTex = layer.textureId?.trim() || '';
  const isRbxUrl = rawTex.startsWith('rbxassetid://') || rawTex.startsWith('rbxasset://');
  const textureUrl = escapeXml(isRbxUrl ? rawTex : (PRESET_TEXTURES[layer.texturePreset ?? 'glow'] || PRESET_TEXTURES.glow));
  const shapeXml = layer.shape && layer.shape !== 'point' && SHAPE_TOKENS[layer.shape] !== undefined
    ? `\n          <token name="Shape">${SHAPE_TOKENS[layer.shape]}</token>`
    : '';

  return `      <Item class="ParticleEmitter" referent="${refEmitter}">
        <Properties>
          <string name="Name">${safeName}</string>
          <Vector3 name="Acceleration">
            <X>0</X>
            <Y>${accelY}</Y>
            <Z>0</Z>
          </Vector3>
          <ColorSequence name="Color">${colorSeq}</ColorSequence>
          <float name="Drag">${drag}</float>
          <bool name="Enabled">true</bool>
          <NumberRange name="Lifetime">${lifetime} ${lifetime} </NumberRange>
          <float name="LightEmission">${layer.additive !== false ? 1 : 0}</float>
          <float name="LightInfluence">0</float>
          <bool name="LockedToPart">${Boolean(layer.lockedToPart)}</bool>
          <token name="Orientation">${orientationToken}</token>
          <float name="Rate">${rate}</float>
          <NumberRange name="RotSpeed">${rotSpeed} ${rotSpeed} </NumberRange>
          <NumberRange name="Rotation">0 ${rotation} </NumberRange>${shapeXml}
          <NumberSequence name="Size">${sizeSeq}</NumberSequence>
          <NumberRange name="Speed">${speed} ${speed} </NumberRange>
          <Vector2 name="SpreadAngle">
            <X>${spread}</X>
            <Y>${spread}</Y>
          </Vector2>
          <NumberSequence name="Squash">${squashSeq}</NumberSequence>
          <Content name="Texture"><url>${textureUrl}</url></Content>
          <NumberSequence name="Transparency">${transparencySeq}</NumberSequence>
        </Properties>
        <Item class="IntValue" referent="${refBurst}">
          <Properties>
            <string name="Name">EmitCount</string>
            <int64 name="Value">${burst}</int64>
          </Properties>
        </Item>
        <Item class="NumberValue" referent="RBX_DELAY_${index + 1}">
          <Properties>
            <string name="Name">EmitDelay</string>
            <double name="Value">${emitDelay}</double>
          </Properties>
        </Item>
      </Item>`;
}

export function generateRbxmxXml(effectName: string, layers: ExportableLayer[]): string {
  const validation = validateLayersForRbxmx(layers);
  if (!validation.valid) {
    throw new Error(`Falha na validação RBXMX: ${validation.errors.join(' | ')}`);
  }

  const safeRootName = escapeXml((effectName || 'VFX_Export').trim());
  const visibleLayers = layers.filter((l) => l.visible !== false);
  const emittersXml = visibleLayers.map((layer, i) => buildEmitterXml(layer, i)).join('\n');

  return `<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.roblox.com/roblox.xsd" version="4">
  <External>null</External>
  <External>nil</External>
  <Item class="Part" referent="RBX_ROOT_PART">
    <Properties>
      <string name="Name">${safeRootName}</string>
      <bool name="Anchored">true</bool>
      <bool name="CanCollide">false</bool>
      <bool name="CanQuery">false</bool>
      <bool name="CanTouch">false</bool>
      <float name="Transparency">1</float>
      <Vector3 name="size">
        <X>1</X>
        <Y>1</Y>
        <Z>1</Z>
      </Vector3>
      <CoordinateFrame name="CFrame">
        <X>0</X><Y>5</Y><Z>0</Z>
        <R00>1</R00><R01>0</R01><R02>0</R02>
        <R10>0</R10><R11>1</R11><R12>0</R12>
        <R20>0</R20><R21>0</R21><R22>1</R22>
      </CoordinateFrame>
    </Properties>
    <Item class="Attachment" referent="RBX_ROOT_ATT">
      <Properties>
        <string name="Name">VFX_Root</string>
      </Properties>
${emittersXml}
    </Item>
  </Item>
</roblox>
`;
}
