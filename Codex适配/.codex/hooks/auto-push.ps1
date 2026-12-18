$ErrorActionPreference = 'Stop'

if ($env:CODEX_AUTO_PUSH -ne '1') {
    exit 0
}

[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
$hookInput = [Console]::In.ReadToEnd()
$commandText = if ($args.Count -gt 0) { $args[0] } else { '' }
$toolResponse = $null
$gitCommitPattern = '(?i)(^|[;&|\s])git(?:\.exe)?(?:\s+(?:(?:-C|-c|--git-dir|--work-tree|--namespace|--exec-path|--super-prefix)(?:\s+|=)("[^"]*"|''[^'']*''|\S+)|-p|--paginate|--no-pager|--bare|--no-replace-objects|--literal-pathspecs|--glob-pathspecs|--noglob-pathspecs|--icase-pathspecs|--no-optional-locks))*\s+commit(?:\s|$)'
$gitContextOverridePattern = '(?i)(^|[;&|\s])git(?:\.exe)?[^\r\n;&|]*(?:\s-C(?:\s|=)|\s--git-dir(?:\s|=)|\s--work-tree(?:\s|=))'

function Get-ResponseEvidence {
    param($Response)

    $text = ''
    $exitCode = $null
    if ($null -eq $Response) {
        return [pscustomobject]@{ ExitCode = $null; CommitHash = '' }
    }

    if ($Response -is [string]) {
        $text = [string]$Response
    }
    else {
        foreach ($name in @('exit_code', 'exitCode', 'status_code', 'statusCode')) {
            $property = $Response.PSObject.Properties[$name]
            if ($null -ne $property -and [int]::TryParse([string]$property.Value, [ref]$exitCode)) {
                break
            }
        }
        $successProperty = $Response.PSObject.Properties['success']
        if ($null -eq $exitCode -and $null -ne $successProperty) {
            $exitCode = if ([bool]$successProperty.Value) { 0 } else { 1 }
        }
        $text = $Response | ConvertTo-Json -Depth 8 -Compress
    }

    $exitMatches = [regex]::Matches($text, '(?im)(?:Process exited with code|Exit code:)\s*(-?\d+)')
    if ($exitMatches.Count -gt 0) {
        $exitCode = [int]$exitMatches[$exitMatches.Count - 1].Groups[1].Value
    }

    $commitMatch = [regex]::Match($text, '(?im)^\[[^\]\r\n]*\s+([0-9a-f]{7,40})\]\s')
    $commitHash = if ($commitMatch.Success) { $commitMatch.Groups[1].Value } else { '' }
    return [pscustomobject]@{ ExitCode = $exitCode; CommitHash = $commitHash }
}

try {
    if ($hookInput.Trim().Length -gt 0) {
        $payload = $hookInput | ConvertFrom-Json
        if ($payload.tool_input.command) {
            $commandText = [string]$payload.tool_input.command
        }
        $toolResponse = $payload.tool_response
    }
}
catch {
    $commandText = if ($args.Count -gt 0) { $args[0] } else { '' }
    $toolResponse = $null
}

if ($commandText -notmatch $gitCommitPattern -or $commandText -match $gitContextOverridePattern) {
    exit 0
}

$evidence = Get-ResponseEvidence $toolResponse
if (($null -ne $evidence.ExitCode -and $evidence.ExitCode -ne 0) -or [string]::IsNullOrWhiteSpace($evidence.CommitHash)) {
    exit 0
}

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
if ([string]::IsNullOrWhiteSpace($root)) {
    exit 0
}

Push-Location $root
try {
    $head = git rev-parse HEAD 2>$null
    if ([string]::IsNullOrWhiteSpace($head) -or -not $head.StartsWith($evidence.CommitHash, [System.StringComparison]::OrdinalIgnoreCase)) {
        exit 0
    }
    $branch = git rev-parse --abbrev-ref HEAD 2>$null
    if ([string]::IsNullOrWhiteSpace($branch) -or $branch -eq 'HEAD') {
        exit 0
    }
    if ($branch -in @('main', 'master', 'production', 'release')) {
        Write-Output "[codex hook] Protected branch, skip auto-push: $branch"
        exit 0
    }
    git push
    exit $LASTEXITCODE
}
finally {
    Pop-Location
}
