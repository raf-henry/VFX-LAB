# Roblox VFX Lab 3D + MCP

Simulador 3D de partículas para Roblox Studio (Angular + Three.js + Tailwind)
integrado a um servidor MCP (Node.js + TypeScript) via WebSocket.

## Pré-requisitos
- Node.js 20+ (https://nodejs.org)
- npm 10+

## Instalação Automática
### Windows (PowerShell):
  .\install.ps1

### Linux / macOS:
  chmod +x install.sh && ./install.sh

## Execução
1. Inicie o Frontend:
   cd roblox-vfx-frontend && npm start
   Acesse: http://localhost:4200

2. Registre o MCP no seu cliente de IA usando o arquivo:
   roblox-vfx-mcp/mcp-config.example.json
   (Substitua os caminhos pelo diretório absoluto onde o projeto foi salvo.)

3. Reinicie o cliente de IA. O badge no topo do simulador mudará para:
   "MCP: Conectado".
