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
$commandText = if ($args.Count -gt 0) { $args[0] } else { '' }
$gitCommitPattern = '(?i)(^|[;&|\s])git(?:\.exe)?(?:\s+(?:(?:-C|-c|--git-dir|--work-tree|--namespace|--exec-path|--super-prefix)(?:\s+|=)("[^"]*"|''[^'']*''|\S+)|-p|--paginate|--no-pager|--bare|--no-replace-objects|--literal-pathspecs|--glob-pathspecs|--noglob-pathspecs|--icase-pathspecs|--no-optional-locks))*\s+commit(?:\s|$)'

try {
    if ($hookInput.Trim().Length -gt 0) {
        $payload = $hookInput | ConvertFrom-Json
        if ($payload.tool_input.command) {
            $commandText = [string]$payload.tool_input.command
        }
    }
}
catch {
    $commandText = if ($args.Count -gt 0) { $args[0] } else { '' }
}

$root = Get-RepoRoot
Push-Location $root
try {
    $verifyCommand = $env:CODEX_VERIFY_CMD
    if ([string]::IsNullOrWhiteSpace($verifyCommand)) {
        exit 0
    }

    if ($commandText -notmatch $gitCommitPattern) {
        exit 0
    }

    Write-Output "[codex hook] Running verification before commit: $verifyCommand"
    powershell.exe -NoProfile -ExecutionPolicy Bypass -Command $verifyCommand
    $verifyExitCode = $LASTEXITCODE
    if ($verifyExitCode -ne 0) {
        [Console]::Error.WriteLine("[codex hook] Verification failed with exit code $verifyExitCode. Commit blocked.")
        exit 2
    }
    exit 0
}
finally {
    Pop-Location
}
