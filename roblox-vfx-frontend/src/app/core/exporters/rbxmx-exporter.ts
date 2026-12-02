/**
 * O exportador .rbxmx tem uma única implementação, em roblox-vfx-mcp/src/rbxmx-exporter.ts,
 * usada tanto pela ferramenta export_rbxmx_file da MCP quanto pelo botão da interface.
 * Aqui só reexportamos, para a interface e a MCP nunca divergirem (formas, variação,
 * PlayVfx, flipbook, mapa de texturas).
 */
export {
  generateRbxmx,
  generateRbxmxXml,
  validateLayersForRbxmx,
} from '../../../../../roblox-vfx-mcp/src/rbxmx-exporter';
export type {
  ExportableLayer,
  ExportOptions,
  ExportResult,
  TextureFallback,
} from '../../../../../roblox-vfx-mcp/src/rbxmx-exporter';
