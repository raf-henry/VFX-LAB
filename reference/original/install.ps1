$ErrorActionPreference = "Stop"
Write-Host "=== Instalando Roblox VFX Lab 3D + MCP ===" -ForegroundColor Cyan

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Error "Node.js não encontrado. Instale o Node.js 20+ primeiro."
    exit 1
}

$rootDir = Get-Location
$mcpDir = Join-Path $rootDir "roblox-vfx-mcp"
$frontDir = Join-Path $rootDir "roblox-vfx-frontend"
$exportDir = Join-Path $rootDir "exports-vfx"

New-Item -ItemType Directory -Force -Path $exportDir | Out-Null

Write-Host "`n[1/3] Instalando e compilando Servidor MCP..." -ForegroundColor Yellow
Set-Location $mcpDir
npm install
npm run build

Write-Host "`n[2/3] Instalando dependências do Frontend Angular..." -ForegroundColor Yellow
Set-Location $frontDir
npm install

Write-Host "`n[3/3] Gerando mcp-config.local.json com caminhos absolutos..." -ForegroundColor Yellow
$serverJs = (Join-Path $mcpDir "dist/vfx-mcp-server.js") -replace '\\', '/'
$exportPath = $exportDir -replace '\\', '/'

$mcpConfig = @{
    mcpServers = @{
        "roblox-vfx-lab" = @{
            command = "node"
            args = @($serverJs)
            env = @{
                VFX_EXPORT_DIR = $exportPath
            }
        }
    }
} | ConvertTo-Json -Depth 5

$configFile = Join-Path $rootDir "mcp-config.local.json"
$mcpConfig | Out-File -FilePath $configFile -Encoding utf8

Set-Location $rootDir
Write-Host "`nInstalação concluída com sucesso!" -ForegroundColor Green
Write-Host "Configuração MCP gerada em: $configFile"
Write-Host "Para iniciar o simulador: cd roblox-vfx-frontend && npm start"
