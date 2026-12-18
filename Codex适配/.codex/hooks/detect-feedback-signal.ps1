$ErrorActionPreference = 'Stop'

function Get-RepoRoot {
    # Prefer nearest harness project root over parent monorepo git root.
    $start = $null
    if ($env:CODEX_WORKSPACE_ROOT) { $start = $env:CODEX_WORKSPACE_ROOT }
    elseif ($env:GROK_WORKSPACE_ROOT) { $start = $env:GROK_WORKSPACE_ROOT }
    elseif ($env:CLAUDE_PROJECT_DIR) { $start = $env:CLAUDE_PROJECT_DIR }
    elseif ($env:ROOT_HYGIENE_ROOT) { $start = $env:ROOT_HYGIENE_ROOT }
    else { $start = (Get-Location).Path }
    $start = [System.IO.Path]::GetFullPath($start)
    $dir = $start
    for ($i = 0; $i -lt 16; $i++) {
        $hasGrok = (Test-Path -LiteralPath (Join-Path $dir 'AGENTS.md')) -and (Test-Path -LiteralPath (Join-Path $dir '.grok\hooks'))
        $hasAgents = (Test-Path -LiteralPath (Join-Path $dir 'AGENTS.md')) -and (Test-Path -LiteralPath (Join-Path $dir '.agents'))
        $hasClaude = (Test-Path -LiteralPath (Join-Path $dir 'CLAUDE.md')) -and (Test-Path -LiteralPath (Join-Path $dir '.claude'))
        $hasCodex = (Test-Path -LiteralPath (Join-Path $dir 'AGENTS.md')) -and (Test-Path -LiteralPath (Join-Path $dir '.codex'))
        if ($hasGrok -or $hasAgents -or $hasClaude -or $hasCodex) { return $dir }
        $parent = Split-Path -Parent $dir
        if (-not $parent -or $parent -eq $dir) { break }
        $dir = $parent
    }
    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'SilentlyContinue'
    $root = git -C $start rev-parse --show-toplevel 2>$null
    $exitCode = $LASTEXITCODE
    $ErrorActionPreference = $previousPreference
    if ($exitCode -eq 0 -and -not [string]::IsNullOrWhiteSpace($root)) {
        return [string]$root
    }
    return $start
}


[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
$hookInput = [Console]::In.ReadToEnd()
$message = $env:CODEX_USER_MESSAGE
if ([string]::IsNullOrWhiteSpace($message) -and $args.Count -gt 0) {
    $message = $args[0]
}

try {
    if ([string]::IsNullOrWhiteSpace($message) -and $hookInput.Trim().Length -gt 0) {
        $payload = $hookInput | ConvertFrom-Json
        if (-not [string]::IsNullOrWhiteSpace([string]$payload.prompt)) {
            $message = [string]$payload.prompt
        }
    }
}
catch {
    $message = $message
}

if ([string]::IsNullOrWhiteSpace($message)) {
    exit 0
}

$message = ($message -replace '[\r\n\t\x00-\x1f]+', ' ' -replace '\s+', ' ').Trim()
if ($message.Length -gt 500) {
    $message = $message.Substring(0, 500)
}

$feedbackPattern = '\u4e0d\u5bf9|\u4e0d\u662f\u8fd9\u6837|\u4f60\u6ca1\u770b|\u9519\u4e86|\u6f0f\u4e86|\u4ee5\u540e\u8981|\u4e0b\u6b21|\u6ca1\u6709\u6309\u89c4\u5219|\u6ca1\u6309\u89c4\u5219|\u6839\u672c\u6ca1\u6709|\u4e0d\u8d77\u4f5c\u7528|\u6ca1\u8d77\u4f5c\u7528'
if ($message -match $feedbackPattern) {
    $root = Get-RepoRoot
    $signals = if ($env:CODEX_EVOLUTION_SIGNALS) {
        $env:CODEX_EVOLUTION_SIGNALS
    }
    else {
        Join-Path $root '.codex/evolution/signals.jsonl'
    }
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $signals) | Out-Null
    $entry = [ordered]@{
        time = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
        source = 'user'
        message = $message
    } | ConvertTo-Json -Compress
    Add-Content -LiteralPath $signals -Value $entry -Encoding UTF8
}
