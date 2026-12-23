# RCommander-Managed-Launcher: v1
[CmdletBinding()]
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$Arguments
)

$ErrorActionPreference = 'Stop'
$cli = Get-Command -Name 'rcommander' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if ($null -eq $cli) {
    Write-Error 'RCommander CLI was not found on PATH. Open a new PowerShell window or repair the global npm installation.'
    exit 1
}
& $cli.Source start @Arguments
exit $LASTEXITCODE
