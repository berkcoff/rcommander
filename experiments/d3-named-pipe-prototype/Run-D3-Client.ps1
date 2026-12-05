param([Parameter(Mandatory=$true)][string]$AssemblyPath,[string]$Payload,[string]$ProbePipeName,[string]$ProbeInstallId)
$ErrorActionPreference = 'Stop'
Add-Type -Path $AssemblyPath -ReferencedAssemblies 'System.Web.Extensions.dll'
if ($ProbePipeName) { $exit = [D3Client]::RunLogonSessionAccessCheck($ProbePipeName,$ProbeInstallId) } else { if (-not $Payload) { throw 'Payload or ProbePipeName is required.' }; $exit = [D3Client]::Run($Payload) }
exit $exit
