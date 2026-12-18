$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
    exit 0
}

$OutputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = $OutputEncoding
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
$hookInput = [Console]::In.ReadToEnd()
$hookInput | & $node.Source (Join-Path $PSScriptRoot 'task-state.cjs')
exit $LASTEXITCODE
