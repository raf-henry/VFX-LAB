import { EmitterLayer3D } from '../models/emitter-layer.model';

function hexToRgbTuple(hex: string): string {
  const n = parseInt(hex.replace('#', ''), 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

export function generateLuauScript(layers: EmitterLayer3D[]): string {
  const active = layers.filter((l) => l.visible);
  const blocks = active.map((layer, idx) => {
    const v = `emitter_${idx + 1}`;
    const safeName = layer.name.replace(/["\\]/g, '');
    const orient = Math.abs(layer.squash) > 0.05 ? 'VelocityParallel' : 'FacingCamera';

    return `local ${v} = Instance.new("ParticleEmitter")
${v}.Name = "${safeName}"
${v}.Rate = ${layer.rate}
${v}.Speed = NumberRange.new(${layer.speed})
${v}.SpreadAngle = Vector2.new(${layer.spreadAngle}, ${layer.spreadAngle})
${v}.Drag = ${layer.drag}
${v}.Acceleration = Vector3.new(0, ${layer.accelY}, 0)
${v}.Lifetime = NumberRange.new(${layer.lifetime})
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
\tNumberSequenceKeypoint.new(0, 0),
\tNumberSequenceKeypoint.new(0.8, 0.25),
\tNumberSequenceKeypoint.new(1, 1),
})
${v}.Texture = "rbxasset://textures/particles/sparkles_main.dds"
${v}.LightEmission = ${layer.additive ? 1 : 0}
${v}.LightInfluence = 0
${v}.LockedToPart = ${layer.lockedToPart}
${v}.Orientation = Enum.ParticleOrientation.${orient}
${v}:SetAttribute("EmitCount", ${layer.burst})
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

${blocks.join('\n\n')}`;
}
