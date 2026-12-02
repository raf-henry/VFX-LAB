#!/usr/bin/env bash
set -e

echo "=== Instalando Roblox VFX Lab 3D + MCP ==="
ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
MCP_DIR="$ROOT_DIR/roblox-vfx-mcp"
FRONT_DIR="$ROOT_DIR/roblox-vfx-frontend"
EXPORT_DIR="$ROOT_DIR/exports-vfx"

mkdir -p "$EXPORT_DIR"

echo "[1/3] Instalando e compilando Servidor MCP..."
cd "$MCP_DIR"
npm install
npm run build

echo "[2/3] Instalando dependências do Frontend Angular..."
cd "$FRONT_DIR"
npm install

echo "[3/3] Gerando mcp-config.local.json..."
cat <<EOF > "$ROOT_DIR/mcp-config.local.json"
{
  "mcpServers": {
    "roblox-vfx-lab": {
      "command": "node",
      "args": ["$MCP_DIR/dist/vfx-mcp-server.js"],
      "env": {
        "VFX_EXPORT_DIR": "$EXPORT_DIR"
      }
    }
  }
}
EOF

echo "Instalação concluída! Para rodar o simulador: cd roblox-vfx-frontend && npm start"
