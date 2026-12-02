$ErrorActionPreference = "Stop"
$rootDir = $PSScriptRoot
function Invoke-Npm {
    param([string[]]$NpmArgs)
    & npm.cmd @NpmArgs
    if ($LASTEXITCODE -ne 0) { throw "npm falhou: $NpmArgs" }
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Instale Node.js 22 LTS." }
try {
    foreach ($project in @("roblox-vfx-mcp", "roblox-vfx-frontend")) {
        Set-Location (Join-Path $rootDir $project)
        if (Test-Path package-lock.json) { Invoke-Npm -NpmArgs @("ci") }
        else { Invoke-Npm -NpmArgs @("install") }
        Invoke-Npm -NpmArgs @("run", "build")
    }
    $exportDir = Join-Path $rootDir "exports-vfx"
    New-Item -ItemType Directory -Force -Path $exportDir | Out-Null
    $configFile = Join-Path $rootDir "mcp-config.local.json"
    if (-not (Test-Path -LiteralPath $configFile)) {
        $config = @{ mcpServers = @{ "roblox-vfx-lab" = @{
            command = "node"
            args = @((Join-Path $rootDir "roblox-vfx-mcp/dist/vfx-mcp-server.js"))
            env = @{ VFX_EXPORT_DIR = $exportDir }
        } } } | ConvertTo-Json -Depth 6
        [System.IO.File]::WriteAllText($configFile, $config, [System.Text.UTF8Encoding]::new($false))
    }
    Write-Host "Instalacao e builds concluidos. Execute npm start em roblox-vfx-frontend."
} finally { Set-Location $rootDir }
