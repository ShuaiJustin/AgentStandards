# Sync shared .agents kernel from sibling Codex适配 into this Grok适配 directory.
# Run from Grok适配 root or with -TargetRoot.
param(
    [string]$SourceRoot = "",
    [string]$TargetRoot = ""
)

$ErrorActionPreference = "Stop"

function Resolve-RepoRoot {
    param([string]$Hint)
    if ($Hint -and (Test-Path -LiteralPath $Hint)) {
        return (Resolve-Path -LiteralPath $Hint).Path
    }
    $here = $PSScriptRoot
    if (-not $here) { $here = (Get-Location).Path }
    # scripts/ -> Grok适配
    return (Resolve-Path -LiteralPath (Join-Path $here "..")).Path
}

$target = Resolve-RepoRoot $TargetRoot
if (-not (Test-Path -LiteralPath (Join-Path $target "AGENTS.md"))) {
    throw "Target does not look like Grok适配 root: $target"
}

if (-not $SourceRoot) {
    $parent = Split-Path -Parent $target
    $SourceRoot = Join-Path $parent "Codex适配"
}

if (-not (Test-Path -LiteralPath (Join-Path $SourceRoot ".agents"))) {
    throw "Source .agents not found: $SourceRoot"
}

$src = Join-Path $SourceRoot ".agents"
$dst = Join-Path $target ".agents"

# Preserve Grok-only scripts after sync
$preserve = @(
    "scripts\check-grok-harness.cjs",
    "scripts\validate-grok-template.mjs"
)
$tmpPreserve = Join-Path $env:TEMP ("grok-agents-preserve-" + [guid]::NewGuid().ToString("n"))
New-Item -ItemType Directory -Force -Path $tmpPreserve | Out-Null
foreach ($rel in $preserve) {
    $p = Join-Path $dst $rel
    if (Test-Path -LiteralPath $p) {
        $out = Join-Path $tmpPreserve $rel
        New-Item -ItemType Directory -Force -Path (Split-Path $out) | Out-Null
        Copy-Item -LiteralPath $p -Destination $out -Force
    }
}

Write-Host "Syncing .agents from:" $src
Write-Host "                 to:" $dst
if (Test-Path -LiteralPath $dst) {
    Remove-Item -LiteralPath $dst -Recurse -Force
}
$robolog = Join-Path $env:TEMP ("robocopy-agents-" + [guid]::NewGuid().ToString("n") + ".log")
& robocopy $src $dst /E /NFL /NDL /NJH /NJS /nc /ns /np /LOG:$robolog | Out-Null
$code = $LASTEXITCODE
if ($code -ge 8) {
    throw "robocopy failed with code $code (log: $robolog)"
}

foreach ($rel in $preserve) {
    $p = Join-Path $tmpPreserve $rel
    if (Test-Path -LiteralPath $p) {
        $out = Join-Path $dst $rel
        New-Item -ItemType Directory -Force -Path (Split-Path $out) | Out-Null
        Copy-Item -LiteralPath $p -Destination $out -Force
    }
}
Remove-Item -LiteralPath $tmpPreserve -Recurse -Force -ErrorAction SilentlyContinue

# Ensure Grok harness script exists (re-create if missing after first bootstrap)
$harness = Join-Path $dst "scripts\check-grok-harness.cjs"
if (-not (Test-Path -LiteralPath $harness)) {
    Write-Warning "check-grok-harness.cjs missing after sync; re-copy from template if needed."
}

Write-Host "Done. Run: node .agents/scripts/check-grok-harness.cjs"
Write-Host "Skills:" (Get-ChildItem (Join-Path $dst "skills") -Directory | Measure-Object).Count
