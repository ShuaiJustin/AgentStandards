param(
    [Parameter(Mandatory = $true)]
    [string]$Target,
    [string]$Adapters = "claude",
    [switch]$WithDocs,
    [switch]$DryRun,
    [switch]$NoClean,
    [switch]$KeepClaudeMd,
    [switch]$NoExclude,
    [switch]$NoValidate
)
$ErrorActionPreference = "Stop"
$kit = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
& (Join-Path $kit "scripts\apply-to-project.ps1") -Target $Target -Adapters $Adapters -KitRoot $kit `
  -WithDocs:$WithDocs -DryRun:$DryRun -NoClean:$NoClean -KeepClaudeMd:$KeepClaudeMd `
  -NoExclude:$NoExclude -NoValidate:$NoValidate
exit $LASTEXITCODE
