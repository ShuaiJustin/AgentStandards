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
if ([string]::IsNullOrWhiteSpace($hookInput)) {
    exit 0
}

try {
    $payload = $hookInput | ConvertFrom-Json
}
catch {
    exit 0
}

function Get-ShellMutationText {
    param([string]$Text, [string]$Dialect = 'powershell', [int]$Depth = 0)

    # Quoted expressions are shell arguments. Explicit child-shell command
    # arguments are parsed again so their real redirects remain reviewable.
    $masked = New-Object System.Text.StringBuilder
    $word = New-Object System.Text.StringBuilder
    $words = New-Object 'System.Collections.Generic.List[string]'
    $quote = [char]0
    $wordActive = $false
    for ($i = 0; $i -lt $Text.Length; $i++) {
        $character = $Text[$i]
        $next = if ($i + 1 -lt $Text.Length) { $Text[$i + 1] } else { [char]0 }
        $escape = ($Dialect -eq 'powershell' -and $character -eq [char]96 -and $quote -ne [char]39) -or
            ($Dialect -ne 'powershell' -and $character -eq [char]92 -and $quote -ne [char]39)
        if ($escape -and $next -ne [char]0) {
            [void]$masked.Append($character)
            if ($next -eq [char]62) { [void]$masked.Append(' ') } else { [void]$masked.Append($next) }
            [void]$word.Append($next)
            $wordActive = $true
            $i++
            continue
        }
        if ($quote -ne [char]0) {
            if ($character -eq $quote) {
                if ($Dialect -eq 'powershell' -and $quote -eq [char]39 -and $next -eq [char]39) {
                    [void]$masked.Append("''")
                    [void]$word.Append([char]39)
                    $i++
                } else {
                    [void]$masked.Append($character)
                    $quote = [char]0
                }
            } else {
                if ($character -eq [char]62) { [void]$masked.Append(' ') } else { [void]$masked.Append($character) }
                [void]$word.Append($character)
            }
            continue
        }
        if ($character -eq [char]39 -or $character -eq [char]34) {
            $quote = $character
            $wordActive = $true
            [void]$masked.Append($character)
            continue
        }
        if ([char]::IsWhiteSpace($character) -or ';|&(){}<>'.Contains([string]$character)) {
            if ($wordActive) {
                [void]$words.Add($word.ToString())
                [void]$word.Clear()
                $wordActive = $false
            }
            if (-not [char]::IsWhiteSpace($character)) { [void]$words.Add([string]$character) }
            [void]$masked.Append($character)
            continue
        }
        $wordActive = $true
        [void]$word.Append($character)
        [void]$masked.Append($character)
    }
    if ($wordActive) { [void]$words.Add($word.ToString()) }
    $result = $masked.ToString()
    if ($Depth -lt 4) {
        for ($s = 0; $s -lt $words.Count; $s++) {
            $shell = ($words[$s] -replace '^.*[\\/]', '') -replace '(?i)\.exe$', ''
            if ($shell -notmatch '^(?i:powershell|pwsh|cmd|bash|sh|zsh|dash|ksh)$') { continue }
            $childDialect = if ($shell -match '^(?i:powershell|pwsh)$') { 'powershell' } elseif ($shell -eq 'cmd') { 'cmd' } else { 'bash' }
            for ($j = $s + 1; $j + 1 -lt $words.Count; $j++) {
                if ($words[$j] -match '^[;|&(){}<>]$') { break }
                $commandOption = if ($childDialect -eq 'powershell') { $words[$j] -match '^(?i)-(command|c)$' }
                    elseif ($childDialect -eq 'cmd') { $words[$j] -match '^(?i)/c$' }
                    else { $words[$j] -match '^-[a-zA-Z]*c[a-zA-Z]*$' }
                if ($commandOption) {
                    $result += "`n" + (Get-ShellMutationText -Text $words[$j + 1] -Dialect $childDialect -Depth ($Depth + 1))
                    break
                }
            }
        }
    }
    return $result -replace '(?:\d+|\*)?>&\d+(?=$|[\s;|&)\]}])', ''
}

$toolName = [string]$payload.tool_name
$commandText = [string]$payload.tool_input.command
$codePattern = '(?i)(\.(c|h|cc|hh|cpp|hpp|cxx|hxx|m|mm|swift|kt|kts|java|cs|fs|fsx|vb|go|rs|py|pyi|js|jsx|mjs|cjs|ts|tsx|vue|svelte|php|rb|scala|sc|sh|bash|zsh|fish|ps1|psm1|psd1|sql|graphql|gql|proto|css|scss|sass|less|html|htm|xml|xaml|razor|cshtml|toml|yaml|yml)(\b|$)|(^|[\s/\\])(Dockerfile|Containerfile|Makefile|CMakeLists\.txt|Jenkinsfile)(\b|$))'
$shellMutationPattern = '(?i)(sed\s+-i|perl\s+-pi|git\s+(apply|checkout|restore|reset|clean|mv|rm)|\b(move|mv|copy|cp|remove-item|set-content|add-content|out-file|tee|tee-object)\b|>>?|npm\s+run\s+(format|fix)|pnpm\s+[^\r\n]*(format|fix))'

$shouldMark = $false
if ($toolName -eq 'apply_patch') {
    $shouldMark = $commandText -match $codePattern
}
elseif ($toolName -eq 'Bash') {
    $mutationCommand = Get-ShellMutationText -Text $commandText
    $shouldMark = ($commandText -match $codePattern) -and ($mutationCommand -match $shellMutationPattern)
}

if (-not $shouldMark) {
    exit 0
}

$root = Get-RepoRoot
if ($toolName -eq 'apply_patch') {
    try {
        # Windows PowerShell can replace non-ASCII paths in a native pipeline.
        $encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($hookInput))
        $decision = $encoded | node (Join-Path $PSScriptRoot 'patch-outside-root.cjs') $root --base64 2>$null
        if ($LASTEXITCODE -eq 0 -and $decision -ceq 'outside') { exit 0 }
    } catch {
        # Keep the original review decision if Node or the helper is unavailable.
    }
}

$flag = if ($env:CODEX_REVIEW_NEEDED_FLAG) {
    $env:CODEX_REVIEW_NEEDED_FLAG
}
else {
    Join-Path $root '.codex/evolution/review-needed.flag'
}

New-Item -ItemType Directory -Force -Path (Split-Path -Parent $flag) | Out-Null
"Review required: code was written at $((Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ'))" | Set-Content -LiteralPath $flag -Encoding UTF8
