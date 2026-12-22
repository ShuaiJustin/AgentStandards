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
$stopHookActive = $false
try {
    if ($hookInput.Trim().Length -gt 0) {
        $payload = $hookInput | ConvertFrom-Json
        $stopHookActive = [bool]$payload.stop_hook_active
    }
}
catch {
    $stopHookActive = $false
}

$root = Get-RepoRoot

$flag = if ($env:CODEX_REVIEW_NEEDED_FLAG) {
    $env:CODEX_REVIEW_NEEDED_FLAG
}
else {
    Join-Path $root '.codex/evolution/review-needed.flag'
}

if (-not (Test-Path -LiteralPath $flag -PathType Leaf)) {
    exit 0
}

# Notify once per flag content so follow-up turns are not repeatedly blocked.
if (-not $stopHookActive) {
    $seen = "$flag.notified"
    $current = [IO.File]::ReadAllText($flag)
    if ((Test-Path -LiteralPath $seen) -and ([IO.File]::ReadAllText($seen) -ceq $current)) { exit 0 }
    [IO.File]::WriteAllText($seen, $current)
}

if ($stopHookActive) {
    [ordered]@{
        continue = $true
        systemMessage = "Review is still required: $flag"
    } | ConvertTo-Json -Compress
    exit 0
}

[ordered]@{
    decision = 'block'
    reason = "Complete the required code review, then remove $flag only after both review stages pass."
} | ConvertTo-Json -Compress
