import {
  EmitterLayer3D,
  ROBLOX_FLIPBOOK_LAYOUT,
  ROBLOX_FLIPBOOK_MODE,
  TEXTURE_PRESET_ASSETS,
} from '../models/emitter-layer.model';

function luauFlipbookLines(v: string, layer: EmitterLayer3D): string {
  if (!layer.flipbookLayout || layer.flipbookLayout === 'none') return '';
  const fps = Math.max(1, Math.round(layer.flipbookFps ?? 30));
  return `
${v}.FlipbookLayout = Enum.ParticleFlipbookLayout.${ROBLOX_FLIPBOOK_LAYOUT[layer.flipbookLayout].name}
${v}.FlipbookMode = Enum.ParticleFlipbookMode.${ROBLOX_FLIPBOOK_MODE[layer.flipbookMode ?? 'loop'].name}
${v}.FlipbookFramerate = NumberRange.new(${fps})
${v}.FlipbookStartRandom = ${Boolean(layer.flipbookStartRandom)}`;
}

function hexToRgbTuple(hex: string): string {
  const n = parseInt(hex.replace('#', ''), 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

const SHAPE_TO_ROBLOX: Record<string, string> = {
  box: 'Box',
  sphere: 'Sphere',
  cylinder: 'Cylinder',
  disc: 'Disc',
};

export function generateLuauScript(layers: EmitterLayer3D[]): string {
  const active = layers.filter((l) => l.visible);
  const blocks = active.map((layer, idx) => {
    const v = `emitter_${idx + 1}`;
    const safeName = layer.name.replace(/["\\]/g, '');
    const orient = Math.abs(layer.squash) > 0.05 ? 'VelocityParallel' : 'FacingCamera';
    const textureUrl = (layer.textureId?.trim() || TEXTURE_PRESET_ASSETS[layer.texturePreset ?? 'glow'].rbxAsset).replace(/["\\]/g, '');
    const tr = layer.transparency ?? { start: 0, mid: 0.25, end: 1 };
    const shapeLine = layer.shape && layer.shape !== 'point' && SHAPE_TO_ROBLOX[layer.shape]
      ? `\n${v}.Shape = Enum.ParticleEmitterShape.${SHAPE_TO_ROBLOX[layer.shape]}`
      : '';

    // Mesmas faixas de variação do simulador e do exportador .rbxmx.
    const r4 = (n: number) => Number(n.toFixed(4));
    return `local ${v} = Instance.new("ParticleEmitter")
${v}.Name = "${safeName}"
${v}.Enabled = ${layer.rate > 0}
${v}.Rate = ${layer.rate}
${v}.Speed = NumberRange.new(${r4(layer.speed * 0.8)}, ${r4(layer.speed * 1.2)})
${v}.SpreadAngle = Vector2.new(${layer.spreadAngle}, ${layer.spreadAngle})
${v}.Drag = ${layer.drag}
${v}.Acceleration = Vector3.new(0, ${layer.accelY}, 0)
${v}.Lifetime = NumberRange.new(${r4(Math.max(0.05, layer.lifetime * 0.85))}, ${r4(layer.lifetime * 1.15)})
${v}.Rotation = NumberRange.new(0, ${layer.rotation ?? 0})
${v}.RotSpeed = NumberRange.new(${layer.rotSpeed ?? 0})
${v}.Squash = NumberSequence.new(${layer.squash})
${v}.Color = ColorSequence.new({
\tColorSequenceKeypoint.new(0, Color3.fromRGB(${hexToRgbTuple(layer.color.start)})),
\tColorSequenceKeypoint.new(1, Color3.fromRGB(${hexToRgbTuple(layer.color.end)})),
})
${v}.Size = NumberSequence.new({
\tNumberSequenceKeypoint.new(0, ${layer.size.start}),
\tNumberSequenceKeypoint.new(0.5, ${layer.size.mid}),
\tNumberSequenceKeypoint.new(1, ${layer.size.end}),
})
${v}.Transparency = NumberSequence.new({
\tNumberSequenceKeypoint.new(0, ${tr.start}),
\tNumberSequenceKeypoint.new(0.5, ${tr.mid}),
\tNumberSequenceKeypoint.new(1, ${tr.end}),
})
${v}.Texture = "${textureUrl}"
${v}.LightEmission = ${layer.additive ? 1 : 0}
${v}.LightInfluence = 0
${v}.LockedToPart = ${layer.lockedToPart}
${v}.Orientation = Enum.ParticleOrientation.${orient}${shapeLine}${luauFlipbookLines(v, layer)}
${v}:SetAttribute("EmitCount", ${layer.burst})
${v}:SetAttribute("EmitDelay", ${layer.emitDelay ?? 0})
${v}.Parent = vfxAttachment`;
  });

  return `local vfxPart = Instance.new("Part")
vfxPart.Name = "VFX_Container"
vfxPart.Anchored = true
vfxPart.CanCollide = false
vfxPart.CanTouch = false
vfxPart.CanQuery = false
vfxPart.Transparency = 1
vfxPart.Position = Vector3.new(0, 5, 0)
vfxPart.Parent = workspace

local vfxAttachment = Instance.new("Attachment")
vfxAttachment.Name = "VFX_Root"
vfxAttachment.Parent = vfxPart

${blocks.join('\n\n')}

-- Dispara os bursts uma vez (EmitCount após EmitDelay), como o PlayVfx do .rbxmx.
-- Emitters com Rate > 0 já ficam emitindo continuamente.
for _, emitter in vfxAttachment:GetChildren() do
\tif emitter:IsA("ParticleEmitter") then
\t\ttask.delay(emitter:GetAttribute("EmitDelay") or 0, function()
\t\t\temitter:Emit(emitter:GetAttribute("EmitCount") or 10)
\t\tend)
\tend
end`;
}
