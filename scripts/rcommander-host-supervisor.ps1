param(
    [Parameter(Mandatory=$true)][ValidateSet('run','status','stop')][string]$Mode,
    [Parameter(Mandatory=$true)][string]$Root,
    [Parameter(Mandatory=$true)][string]$InstallationId,
    [Parameter(Mandatory=$true)][string]$UserSid,
    [Parameter(Mandatory=$true)][string]$NodeExe,
    [Parameter(Mandatory=$true)][string]$HostScript,
    [int]$Port = 0
)
$ErrorActionPreference = 'Stop'
# These scripts run under Windows PowerShell 5.1. Do not inherit PowerShell 7
# module directories: their same-named security module can shadow the 5.1
# module and break ACL inspection (for example, Get-Acl auto-loading).
$windowsPowerShellModulePaths = @(
    (Join-Path $env:USERPROFILE 'Documents\WindowsPowerShell\Modules'),
    (Join-Path $env:ProgramFiles 'WindowsPowerShell\Modules'),
    (Join-Path $env:windir 'System32\WindowsPowerShell\v1.0\Modules')
) | Where-Object { Test-Path -LiteralPath $_ }
$env:PSModulePath = $windowsPowerShellModulePaths -join ';'
Set-Location -LiteralPath $PSScriptRoot
Add-Type -Path (Join-Path $PSScriptRoot 'RCommanderSupervisorNative.cs')

$RecordPath = Join-Path $Root 'host-rendezvous.json'
$StopPath = Join-Path $Root 'host-stop.request'
$SupervisorScriptPath = $MyInvocation.MyCommand.Path
$MutexHash = ([BitConverter]::ToString(([Security.Cryptography.SHA256]::Create()).ComputeHash([Text.Encoding]::UTF8.GetBytes($UserSid)))).Replace('-','').Substring(0,16).ToLowerInvariant()
$MutexName = 'Global\RCommander-Host-' + $InstallationId.Replace('-','') + '-' + $MutexHash

function Get-Sddl([string]$sid) { return "O:$sid" + "D:P(A;;0x001F0001;;;$sid)(A;;0x001F0001;;;SY)(A;;0x001F0001;;;BA)" }
function Test-ProtectedAcl([string]$path,[string]$kind) {
    if($kind -eq 'directory') { $acl=[IO.Directory]::GetAccessControl($path) } else { $acl=[IO.File]::GetAccessControl($path) }
    $owner=$acl.Owner
    try { $owner=([Security.Principal.NTAccount]::new($acl.Owner)).Translate([Security.Principal.SecurityIdentifier]).Value } catch {}
    $expected=@($UserSid,'S-1-5-18','S-1-5-32-544')
    $aces=@($acl.Access)
    if(-not $acl.AreAccessRulesProtected -or $owner -ne $UserSid -or $aces.Count -ne 3) { throw "Protected ACL verification failed: $path" }
    foreach($ace in $aces) {
        $aceSid=$ace.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value
        if($expected -notcontains $aceSid -or $ace.AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow -or [int]$ace.FileSystemRights -ne [int][Security.AccessControl.FileSystemRights]::FullControl -or $ace.IsInherited) { throw "Unexpected ACL ACE: $path" }
    }
    if(@($aces | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } | Select-Object -Unique).Count -ne 3) { throw "Duplicate ACL principal: $path" }
}
function Set-ProtectedFileAcl([string]$path) {
    $user=[Security.Principal.SecurityIdentifier]::new($UserSid)
    $system=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
    $admins=[Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
    $acl=[Security.AccessControl.FileSecurity]::new()
    $acl.SetAccessRuleProtection($true,$false)
    $acl.SetOwner($user)
    foreach($principal in @($user,$system,$admins)) {
        $rule=[Security.AccessControl.FileSystemAccessRule]::new($principal,[Security.AccessControl.FileSystemRights]::FullControl,[Security.AccessControl.AccessControlType]::Allow)
        [void]$acl.AddAccessRule($rule)
    }
    [IO.File]::SetAccessControl($path,$acl)
    Test-ProtectedAcl $path 'file'
}
function Verify-Root {
    if($InstallationId -notmatch '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' -or $UserSid -notmatch '^S-1-5-21-(?:\d+-){3}\d+$') { throw 'Installation or owner identity format is invalid.' }
    if([Security.Principal.WindowsIdentity]::GetCurrent().User.Value -ne $UserSid) { throw 'Windows owner SID changed between CLI and supervisor.' }
    if(-not [IO.Path]::IsPathRooted($Root) -or $Root.StartsWith('\\') -or $Root.StartsWith('\\?\')) { throw 'User data root is not a supported local path.' }
    $local=[Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
    $expected=[IO.Path]::GetFullPath((Join-Path $local 'RCommander')).TrimEnd('\')
    $actual=[IO.Path]::GetFullPath($Root).TrimEnd('\')
    if(-not [string]::Equals($actual,$expected,[StringComparison]::OrdinalIgnoreCase)) { throw 'User data root does not match the current Windows Local AppData RCommander directory.' }
    if(-not (Test-Path -LiteralPath $Root -PathType Container)) { throw 'Protected user storage is not initialized.' }
    $pathRoot=[IO.Path]::GetPathRoot($actual)
    $current=$pathRoot
    foreach($segment in $actual.Substring($pathRoot.Length).Split([char]92) | Where-Object { $_ }) { $current=Join-Path $current $segment; $part=Get-Item -LiteralPath $current -Force; if(($part.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'A reparse point exists in the protected user-data path.' } }
    foreach($executable in @($NodeExe,$HostScript,$SupervisorScriptPath,(Join-Path $PSScriptRoot 'RCommanderSupervisorNative.cs'))) { if(-not [IO.Path]::IsPathRooted($executable) -or $executable.StartsWith('\\') -or -not (Test-Path -LiteralPath $executable -PathType Leaf)) { throw 'A required local Host executable/script is missing or unsafe.' }; $binary=Get-Item -LiteralPath $executable -Force; if(($binary.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'A required Host executable/script is a reparse point.' } }
    Test-ProtectedAcl $Root 'directory'
    foreach($candidate in @($RecordPath,$StopPath)) {
        if(Test-Path -LiteralPath $candidate) {
            $item=Get-Item -LiteralPath $candidate -Force
            if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'Runtime state contains a reparse point.' }
        }
    }
}
function Get-RecordChecksum($r) {
    $canonical=@(
        [string]$r.schemaVersion,[string]$r.installationId,[string]$r.supervisorPid,
        [string]$r.supervisorCreationFileTime,[string]$r.supervisorImagePath.ToLowerInvariant(),
        [string]$r.supervisorScriptPath.ToLowerInvariant(),[string]$r.hostPid,
        [string]$r.hostCreationFileTime,[string]$r.hostImagePath.ToLowerInvariant(),
        [string]$r.nodeExePath.ToLowerInvariant(),[string]$r.hostScriptPath.ToLowerInvariant(),
        [string]$r.hostInstanceId,[string]$r.generation,[string]$r.endpoint,[string]$r.port,
        [string]$r.recordGeneration
    ) -join ([string][char]10)
    $sha=[Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($canonical)))).Replace('-','').ToLowerInvariant() }
    finally { $sha.Dispose() }
}
function Read-BoundedJson([string]$path,[int]$maxBytes) {
    Test-ProtectedAcl $path 'file'
    $info=Get-Item -LiteralPath $path
    if($info.Length -gt $maxBytes) { throw 'Protected runtime JSON exceeds its size limit.' }
    return (Get-Content -LiteralPath $path -Raw | ConvertFrom-Json)
}
function Read-Rendezvous {
    if(-not (Test-Path -LiteralPath $RecordPath -PathType Leaf)) { return $null }
    $r=Read-BoundedJson $RecordPath 16384
    $expected=@('schemaVersion','installationId','supervisorPid','supervisorCreationFileTime','supervisorImagePath','supervisorScriptPath','hostPid','hostCreationFileTime','hostImagePath','nodeExePath','hostScriptPath','hostInstanceId','generation','endpoint','port','recordGeneration','checksumSha256')
    $actual=@($r.PSObject.Properties.Name)
    if($actual.Count -ne $expected.Count -or @($actual | Where-Object { $expected -notcontains $_ }).Count -ne 0) { throw 'Rendezvous schema is not exact.' }
    if($r.schemaVersion -ne 1 -or $r.installationId -ne $InstallationId -or $r.hostInstanceId -notmatch '^[a-f0-9]{32}$' -or $r.generation -notmatch '^[a-f0-9]{32}$' -or $r.recordGeneration -notmatch '^[a-f0-9]{32}$') { throw 'Rendezvous values are invalid.' }
    if([int]$r.port -lt 1 -or [int]$r.port -gt 65535 -or $r.endpoint -ne "http://127.0.0.1:$($r.port)/mcp" -or ($Port -gt 0 -and [int]$r.port -ne $Port)) { throw 'Rendezvous endpoint mismatch.' }
    if(-not [string]::Equals([string]$r.supervisorScriptPath,$SupervisorScriptPath,[StringComparison]::OrdinalIgnoreCase) -or -not [string]::Equals([string]$r.nodeExePath,$NodeExe,[StringComparison]::OrdinalIgnoreCase) -or -not [string]::Equals([string]$r.hostScriptPath,$HostScript,[StringComparison]::OrdinalIgnoreCase)) { throw 'Rendezvous executable path mismatch.' }
    if($r.checksumSha256 -ne (Get-RecordChecksum $r)) { throw 'Rendezvous checksum mismatch.' }
    return $r
}
function Test-ProcessIdentity($pidValue,$creation,$image) {
    try {
        $actual=[RCommanderSupervisorNative]::GetProcessIdentity([uint32]$pidValue)
        if(-not $actual.IsAlive) { return $false }
        if($actual.CreationFileTime -ne [UInt64]$creation) { return $false }
        if([string]::IsNullOrWhiteSpace($actual.ImagePath)) { throw "Process image path cannot be verified for PID $pidValue." }
        if(-not [string]::Equals($actual.ImagePath,[string]$image,[StringComparison]::OrdinalIgnoreCase)) { throw "Process image path mismatch for PID $pidValue." }
        return $true
    } catch [System.ComponentModel.Win32Exception] {
        if($_.Exception.NativeErrorCode -in @(87,1168)) { return $false }
        throw
    }
}
function Write-Rendezvous($record) {
    $record.checksumSha256=Get-RecordChecksum $record
    $tmp=$RecordPath+'.'+[Guid]::NewGuid().ToString('N')+'.tmp'
    try {
        [IO.File]::WriteAllText($tmp,($record | ConvertTo-Json -Depth 4),[Text.UTF8Encoding]::new($false))
        Set-ProtectedFileAcl $tmp
        if(Test-Path -LiteralPath $RecordPath -PathType Leaf) { [RCommanderSupervisorNative]::AtomicReplaceFile($tmp,$RecordPath) } else { [IO.File]::Move($tmp,$RecordPath) }
        Test-ProtectedAcl $RecordPath 'file'
        $check=Read-Rendezvous
        if($check.hostPid -ne $record.hostPid -or $check.hostInstanceId -ne $record.hostInstanceId) { throw 'Rendezvous read-back mismatch.' }
    } finally { if(Test-Path -LiteralPath $tmp){Remove-Item -LiteralPath $tmp -Force} }
}
function Read-StopRequest {
    if(-not (Test-Path -LiteralPath $StopPath -PathType Leaf)) { return $null }
    $r=Read-BoundedJson $StopPath 4096
    $expected=@('schemaVersion','installationId','action','requestId','requestedAt')
    $actual=@($r.PSObject.Properties.Name)
    if($actual.Count -ne $expected.Count -or @($actual | Where-Object { $expected -notcontains $_ }).Count -ne 0) { throw 'Stop request schema is not exact.' }
    if($r.schemaVersion -ne 1 -or $r.installationId -ne $InstallationId -or $r.action -ne 'STOP' -or $r.requestId -notmatch '^[a-f0-9-]{36}$') { throw 'Stop request values are invalid.' }
    $requested=[DateTimeOffset]::MinValue
    if(-not [DateTimeOffset]::TryParse([string]$r.requestedAt,[ref]$requested) -or [Math]::Abs(([DateTimeOffset]::UtcNow-$requested.ToUniversalTime()).TotalMinutes) -gt 10) { throw 'Stop request timestamp is invalid or stale.' }
    return $r
}
function Get-MutexState {
    $handle=[IntPtr]::Zero
    try {
        try { $handle=[RCommanderSupervisorNative]::OpenMutexHandle($MutexName) }
        catch [System.ComponentModel.Win32Exception] { if($_.Exception.NativeErrorCode -eq 2) { return 'NONE' }; throw }
        [RCommanderSupervisorNative]::VerifyMutexDacl($handle,$UserSid)
        $wait=[RCommanderSupervisorNative]::WaitMutex($handle,0)
        if($wait -eq 258) { return 'LOCKED' }
        if($wait -eq 128) { [RCommanderSupervisorNative]::ReleaseMutexHandle($handle); return 'ABANDONED' }
        if($wait -eq 0) { [RCommanderSupervisorNative]::ReleaseMutexHandle($handle); return 'FREE' }
        throw "Unexpected mutex wait result: $wait"
    } finally { if($handle -ne [IntPtr]::Zero) { [RCommanderSupervisorNative]::Close($handle) } }
}
function Get-Status {
    Verify-Root
    $request=$null
    if(Test-Path -LiteralPath $StopPath -PathType Leaf) { $request=Read-StopRequest }
    $mutexState=Get-MutexState
    $record=Read-Rendezvous
    if($null -eq $record) {
        if($request) { return [pscustomobject]@{state='BLOCKED';detail='Stop request exists without an authoritative supervisor.'} }
        if($mutexState -eq 'LOCKED') { return [pscustomobject]@{state='STARTING'} }
        if($mutexState -eq 'NONE') { return [pscustomobject]@{state='STOPPED'} }
        return [pscustomobject]@{state='STALE';detail='A supervisor mutex exists but no rendezvous record is available.'}
    }
    $supervisorAlive=Test-ProcessIdentity $record.supervisorPid $record.supervisorCreationFileTime $record.supervisorImagePath
    $hostAlive=Test-ProcessIdentity $record.hostPid $record.hostCreationFileTime $record.hostImagePath
    if($mutexState -ne 'LOCKED') {
        if($supervisorAlive -or $hostAlive) { return [pscustomobject]@{state='BLOCKED';detail='A recorded process is alive without an owned supervisor mutex.'} }
        return [pscustomobject]@{state='STALE';detail='Rendezvous references stopped processes.'}
    }
    if(-not $supervisorAlive -or -not $hostAlive) { return [pscustomobject]@{state='STARTING'} }
    $listener=@(Get-NetTCPConnection -State Listen -LocalPort ([int]$record.port) -ErrorAction SilentlyContinue | Where-Object { $_.LocalAddress -eq '127.0.0.1' -and $_.OwningProcess -eq $record.hostPid })
    if($listener.Count -ne 1) { return [pscustomobject]@{state='STARTING'} }
    if($request) { return [pscustomobject]@{state='STOPPING';hostPid=$record.hostPid;hostInstanceId=$record.hostInstanceId;generation=$record.generation} }
    return [pscustomobject]@{state='READY';installationId=$InstallationId;supervisorPid=$record.supervisorPid;hostPid=$record.hostPid;hostInstanceId=$record.hostInstanceId;generation=$record.generation;endpoint=$record.endpoint;port=$record.port}
}
function Wait-HostReady($hostInfo) {
    for($i=0;$i -lt 200;$i++) {
        if([RCommanderSupervisorNative]::IsSignaled($hostInfo.ProcessHandle)) { throw "Host exited before readiness; PID=$($hostInfo.ProcessId), code=$([RCommanderSupervisorNative]::ExitCode($hostInfo.ProcessHandle))" }
        $listener=@(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Where-Object { $_.LocalAddress -eq '127.0.0.1' -and $_.OwningProcess -eq $hostInfo.ProcessId })
        if($listener.Count -eq 1) { return }
        Start-Sleep -Milliseconds 100
    }
    throw "Host did not bind 127.0.0.1:$Port under expected PID $($hostInfo.ProcessId)."
}
function Start-HostProcess($job) {
    $instance=[Guid]::NewGuid().ToString('N')
    $generation=[Guid]::NewGuid().ToString('N')
    $env:RCOMMANDER_HTTP_PORT=[string]$Port
    $env:RCOMMANDER_INSTALLATION_ID=$InstallationId
    $env:RCOMMANDER_HOST_INSTANCE_ID=$instance
    $env:RCOMMANDER_HOST_GENERATION=$generation
    $process=[RCommanderSupervisorNative]::StartHost($NodeExe,$HostScript,$job)
    return [pscustomobject]@{process=$process;instance=$instance;generation=$generation}
}
function New-HostRecord($hostState) {
    $supervisor=[RCommanderSupervisorNative]::CurrentProcessIdentity()
    return [pscustomobject][ordered]@{
        schemaVersion=1
        installationId=$InstallationId
        supervisorPid=$supervisor.ProcessId
        supervisorCreationFileTime=$supervisor.CreationFileTime
        supervisorImagePath=$supervisor.ImagePath
        supervisorScriptPath=$SupervisorScriptPath
        hostPid=$hostState.process.ProcessId
        hostCreationFileTime=$hostState.process.CreationFileTime
        hostImagePath=$hostState.process.ImagePath
        nodeExePath=$NodeExe
        hostScriptPath=$HostScript
        hostInstanceId=$hostState.instance
        generation=$hostState.generation
        endpoint="http://127.0.0.1:$Port/mcp"
        port=$Port
        recordGeneration=[Guid]::NewGuid().ToString('N')
        checksumSha256=''
    }
}
function Write-StopRequest {
    if(Test-Path -LiteralPath $StopPath -PathType Leaf) {
        $existing=Read-StopRequest
        if($existing) { return }
    }
    $request=[pscustomobject][ordered]@{schemaVersion=1;installationId=$InstallationId;action='STOP';requestId=[Guid]::NewGuid().ToString('D');requestedAt=[DateTimeOffset]::UtcNow.ToString('o')}
    $tmp=$StopPath+'.'+[Guid]::NewGuid().ToString('N')+'.tmp'
    try {
        [IO.File]::WriteAllText($tmp,($request | ConvertTo-Json -Depth 3),[Text.UTF8Encoding]::new($false))
        Set-ProtectedFileAcl $tmp
        [IO.File]::Move($tmp,$StopPath)
    } finally { if(Test-Path -LiteralPath $tmp){Remove-Item -LiteralPath $tmp -Force} }
}
function Start-Supervisor {
    if($Port -lt 1 -or $Port -gt 65535) { throw 'A non-zero HTTP port is required to start the Host.' }
    Verify-Root
    if(Test-Path -LiteralPath $StopPath) { throw 'A stop request is already present; automatic Host start is blocked.' }
    $mutex=[RCommanderSupervisorNative]::AcquireMutex($MutexName,(Get-Sddl $UserSid),$UserSid)
    if(-not $mutex.Acquired) { [RCommanderSupervisorNative]::Close($mutex.Handle); return 3 }
    $job=[IntPtr]::Zero
    $hostState=$null
    $cleanStop=$false
    try {
        if($mutex.Abandoned) {
            $stale=Read-Rendezvous
            if($stale) {
                $oldSupervisor=Test-ProcessIdentity $stale.supervisorPid $stale.supervisorCreationFileTime $stale.supervisorImagePath
                $oldHost=Test-ProcessIdentity $stale.hostPid $stale.hostCreationFileTime $stale.hostImagePath
                if($oldSupervisor -or $oldHost) { throw 'Abandoned mutex still has a live recorded process; fail closed.' }
            }
        }
        $existing=Read-Rendezvous
        if($existing) {
            $oldSupervisor=Test-ProcessIdentity $existing.supervisorPid $existing.supervisorCreationFileTime $existing.supervisorImagePath
            $oldHost=Test-ProcessIdentity $existing.hostPid $existing.hostCreationFileTime $existing.hostImagePath
            if($oldSupervisor -or $oldHost) { throw 'Existing rendezvous references a live process; refusing parallel Host.' }
        }
        $job=[RCommanderSupervisorNative]::CreateKillOnCloseJob()
        $restartTimes=New-Object 'System.Collections.Generic.List[DateTimeOffset]'
        $hostState=Start-HostProcess $job
        Wait-HostReady $hostState.process
        $record=New-HostRecord $hostState
        Write-Rendezvous $record
        while($true) {
            if(Test-Path -LiteralPath $StopPath -PathType Leaf) {
                $stop=Read-StopRequest
                if($null -eq $stop) { throw 'Stop request disappeared during processing.' }
                [RCommanderSupervisorNative]::Close($job);$job=[IntPtr]::Zero
                $hostStopWait=[RCommanderSupervisorNative]::WaitProcess($hostState.process.ProcessHandle,5000)
                if($hostStopWait -ne 0) { throw 'The Host process did not exit after its Job Object was closed.' }
                [RCommanderSupervisorNative]::Close($hostState.process.ProcessHandle)
                $hostState=$null
                $current=Read-Rendezvous
                if($current -and $current.supervisorPid -eq $PID -and $current.recordGeneration -eq $record.recordGeneration) { Remove-Item -LiteralPath $RecordPath -Force }
                Remove-Item -LiteralPath $StopPath -Force
                $cleanStop=$true
                return 0
            }
            if([RCommanderSupervisorNative]::IsSignaled($hostState.process.ProcessHandle)) {
                $exit=[RCommanderSupervisorNative]::ExitCode($hostState.process.ProcessHandle)
                [RCommanderSupervisorNative]::Close($hostState.process.ProcessHandle)
                $hostState=$null
                $now=[DateTimeOffset]::UtcNow
                $restartTimes.Add($now)
                while($restartTimes.Count -gt 0 -and ($now-$restartTimes[0]).TotalSeconds -gt 60) { $restartTimes.RemoveAt(0) }
                if($restartTimes.Count -gt 3) { throw 'Host restart circuit opened after repeated crashes.' }
                Start-Sleep -Milliseconds (500 * $restartTimes.Count)
                $hostState=Start-HostProcess $job
                Wait-HostReady $hostState.process
                $record=New-HostRecord $hostState
                Write-Rendezvous $record
            }
            Start-Sleep -Milliseconds 200
        }
    } finally {
        if($job -ne [IntPtr]::Zero) { [RCommanderSupervisorNative]::Close($job) }
        if($hostState -and $hostState.process.ProcessHandle -ne [IntPtr]::Zero) {
            [RCommanderSupervisorNative]::WaitProcess($hostState.process.ProcessHandle,5000) | Out-Null
            [RCommanderSupervisorNative]::Close($hostState.process.ProcessHandle)
        }
        if($mutex -and $mutex.Acquired) { [RCommanderSupervisorNative]::ReleaseMutexHandle($mutex.Handle); [RCommanderSupervisorNative]::Close($mutex.Handle) }
        if($cleanStop) {
            if(Test-Path -LiteralPath $RecordPath) { Remove-Item -LiteralPath $RecordPath -Force -ErrorAction SilentlyContinue }
            if(Test-Path -LiteralPath $StopPath) { Remove-Item -LiteralPath $StopPath -Force -ErrorAction SilentlyContinue }
        }
    }
}
function Request-Stop {
    $state=Get-Status
    if($state.state -eq 'STOPPED') { return [pscustomobject]@{state='STOPPED'} }
    if($state.state -eq 'STOPPING') { return $state }
    if($state.state -notin @('READY','STARTING')) { return [pscustomobject]@{state='BLOCKED';detail='Host state is not safe to stop automatically.'} }
    Write-StopRequest
    for($i=0;$i -lt 150;$i++) {
        Start-Sleep -Milliseconds 100
        $current=Get-Status
        if($current.state -eq 'STOPPED') { return $current }
        if($current.state -in @('STALE','BLOCKED')) { return $current }
    }
    return [pscustomobject]@{state='STOPPING';detail='Stop request accepted; supervisor has not yet confirmed shutdown.'}
}

try {
    Verify-Root
    switch($Mode) {
        'status' { $status=Get-Status; $status | ConvertTo-Json -Depth 4 -Compress; exit 0 }
        'stop' { $status=Request-Stop; $status | ConvertTo-Json -Depth 4 -Compress; if($status.state -eq 'BLOCKED'){exit 2}; exit 0 }
        'run' { $code=Start-Supervisor; exit $code }
        default { throw 'A supported supervisor mode is required.' }
    }
} catch {
    if($Mode -eq 'status' -or $Mode -eq 'stop') {
        [pscustomobject]@{state='BLOCKED';detail='Protected Host lifecycle state could not be verified.'} | ConvertTo-Json -Compress
        exit 2
    }
    Write-Error ('Host supervisor failed: ' + $_.Exception.Message)
    exit 2
}