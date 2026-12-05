$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

$mainSource = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'D3Prototype.cs') -Raw
$t3Source = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'D3T3Prototype.cs') -Raw
$t3WithoutUsings = (Get-Content -LiteralPath (Join-Path $PSScriptRoot 'D3T3Prototype.cs') | Where-Object { $_ -notmatch '^\s*using\s+' }) -join "`r`n"
$clientSource = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'D3Client.cs') -Raw
$clientAssembly = Join-Path $env:TEMP ('zone-mcp-d3-client-' + [Guid]::NewGuid().ToString('N') + '.dll')
$clientScript = Join-Path $PSScriptRoot 'Run-D3-Client.ps1'

try {
    Add-Type -TypeDefinition ($t3Source + "`r`n" + $clientSource) -ReferencedAssemblies 'System.Web.Extensions.dll' -OutputAssembly $clientAssembly
    Add-Type -TypeDefinition ($mainSource + "`r`n" + $t3WithoutUsings) -ReferencedAssemblies 'System.Web.Extensions.dll'

    $t3Exit = [D3T3Prototype]::Main()
    if ($t3Exit -ne 0) { exit $t3Exit }

    $exit = [D3Prototype]::Run($clientScript, $clientAssembly)
    if ($exit -ne 0) { exit $exit }
}
finally {
    if (Test-Path -LiteralPath $clientAssembly) {
        Remove-Item -LiteralPath $clientAssembly -Force -ErrorAction SilentlyContinue
    }
}
