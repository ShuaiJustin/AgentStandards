# Unified slim apply/update for Grok + Codex + Claude-Code + WorkBuddy + DeepSeek Harness + Antigravity.
# Usage:
#   .\scripts\apply-to-project.ps1 -Target "<PROJECT_ROOT>"
#   .\scripts\apply-to-project.ps1 -Target "<PROJECT_ROOT>" -Adapters grok
#   .\scripts\apply-to-project.ps1 -Target "<PROJECT_ROOT>" -Adapters all -WithDocs
#   .\scripts\apply-to-project.ps1 -Target "<PROJECT_ROOT>" -DryRun
param(
    [Parameter(Mandatory = $true)]
    [string]$Target,
    [string]$Adapters = "all",
    [string]$KitRoot = "",
    [switch]$WithDocs,
    [switch]$DryRun,
    [switch]$NoClean,
    [switch]$KeepAgentsMd,
    [switch]$KeepClaudeMd,
    [switch]$NoExclude,
    [switch]$NoValidate
)

$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $KitRoot) { $KitRoot = Split-Path -Parent $here }

$script = Join-Path $here "apply-to-project.cjs"
if (-not (Test-Path -LiteralPath $script)) {
    throw "Missing $script"
}

$prevKitRoot = $env:HARNESS_KIT_ROOT
try {
    $env:HARNESS_KIT_ROOT = $KitRoot
    $nodeArgs = @(
        $script,
        "--target", $Target,
        "--adapters", $Adapters
    )
    if ($WithDocs) { $nodeArgs += "--with-docs" }
    if ($DryRun) { $nodeArgs += "--dry-run" }
    if ($NoClean) { $nodeArgs += "--no-clean" }
    if ($KeepAgentsMd) { $nodeArgs += "--keep-agents-md" }
    if ($KeepClaudeMd) { $nodeArgs += "--keep-claude-md" }
    if ($NoExclude) { $nodeArgs += "--no-exclude" }
    if ($NoValidate) { $nodeArgs += "--no-validate" }

    Write-Host "[apply-to-project] kit=$KitRoot"
    Write-Host "[apply-to-project] node $($nodeArgs -join ' ')"
    & node @nodeArgs
    exit $LASTEXITCODE
} finally {
    if ($null -eq $prevKitRoot) {
        Remove-Item Env:HARNESS_KIT_ROOT -ErrorAction SilentlyContinue
    } else {
        $env:HARNESS_KIT_ROOT = $prevKitRoot
    }
}
