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


$root = Get-RepoRoot

$signals = if ($env:CODEX_EVOLUTION_SIGNALS) {
    $env:CODEX_EVOLUTION_SIGNALS
}
else {
    Join-Path $root '.codex/evolution/signals.jsonl'
}

if ((Test-Path -LiteralPath $signals -PathType Leaf) -and ((Get-Item -LiteralPath $signals).Length -gt 0)) {
    $count = (Get-Content -LiteralPath $signals -Encoding UTF8 | Measure-Object -Line).Lines
    [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
    $notice = "[codex hook] Pending evolution signals: $count. Review with evolution-engine."
    @{ continue = $true; hookSpecificOutput = @{ hookEventName = 'SessionStart'; additionalContext = $notice } } | ConvertTo-Json -Depth 4 -Compress
}
