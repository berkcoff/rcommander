# RCommander-Managed-Launcher: v1
[CmdletBinding()]
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$Arguments
)

$ErrorActionPreference = 'Stop'
$cli = Get-Command -Name 'rcommander' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1

if ($null -eq $cli) {
    $fallback = Join-Path $env:APPDATA 'npm\rcommander.cmd'
    if (Test-Path -LiteralPath $fallback -PathType Leaf) {
        $cliPath = $fallback
    }
    else {
        Write-Error 'RCommander CLI was not found. Open a new PowerShell window or repair the global npm installation.'
        exit 1
    }
}
else {
    $cliPath = $cli.Source
}

& $cliPath restart @Arguments
exit $LASTEXITCODE
