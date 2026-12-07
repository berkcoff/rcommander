[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('start', 'stop', 'restart', 'status', 'doctor', 'install', 'rollback')]
    [string]$Mode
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
$root = Join-Path $env:USERPROFILE '.RCommander'
$stateDirectory = Join-Path $root 'state'
$logDirectory = Join-Path $root 'logs'
$cacheDirectory = Join-Path $root 'cache'
$componentRoot = Join-Path $root 'components\tunnel-client'
$profileDirectory = Join-Path $root 'config\tunnel-client'
$profileName = 'zone-mcp-local'
$profilePath = Join-Path $profileDirectory ($profileName + '.yaml')
$statePath = Join-Path $stateDirectory 'tunnel-client.json'
$pidPath = Join-Path $stateDirectory 'tunnel-client.pid'
$logPath = Join-Path $logDirectory 'tunnel-client.log'
$credentialTarget = 'ZoneMCP-OpenAI-Tunnel-RuntimeKey'

$nativeDefinition = @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class RCommanderTunnelNative {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct STARTUPINFO {
    public int cb;
    public string lpReserved;
    public string lpDesktop;
    public string lpTitle;
    public int dwX;
    public int dwY;
    public int dwXSize;
    public int dwYSize;
    public int dwXCountChars;
    public int dwYCountChars;
    public int dwFillAttribute;
    public int dwFlags;
    public short wShowWindow;
    public short cbReserved2;
    public IntPtr lpReserved2;
    public IntPtr hStdInput;
    public IntPtr hStdOutput;
    public IntPtr hStdError;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct PROCESS_INFORMATION {
    public IntPtr hProcess;
    public IntPtr hThread;
    public int dwProcessId;
    public int dwThreadId;
  }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDENTIAL {
    public UInt32 Flags;
    public UInt32 Type;
    public IntPtr TargetName;
    public IntPtr Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public UInt32 CredentialBlobSize;
    public IntPtr CredentialBlob;
    public UInt32 Persist;
    public UInt32 AttributeCount;
    public IntPtr Attributes;
    public IntPtr TargetAlias;
    public IntPtr UserName;
  }
  [DllImport("Advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredRead(string target, UInt32 type, UInt32 flags, out IntPtr credential);
  [DllImport("Advapi32.dll", EntryPoint = "CredFree", SetLastError = false)]
  public static extern void CredFree(IntPtr buffer);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern bool CreateProcess(string application, StringBuilder commandLine, IntPtr processAttributes, IntPtr threadAttributes, bool inheritHandles, UInt32 creationFlags, IntPtr environment, string currentDirectory, ref STARTUPINFO startupInfo, out PROCESS_INFORMATION processInformation);
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool FreeConsole();
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool AttachConsole(UInt32 processId);
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool GenerateConsoleCtrlEvent(UInt32 controlEvent, UInt32 processGroupId);
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool SetConsoleCtrlHandler(IntPtr handler, bool add);
  public static string ReadCredentialBase64(string target) {
    IntPtr pointer = IntPtr.Zero;
    if (!CredRead(target, 1, 0, out pointer)) {
      int error = Marshal.GetLastWin32Error();
      throw new Win32Exception(error, "Credential Manager lookup failed.");
    }
    try {
      CREDENTIAL credential = (CREDENTIAL)Marshal.PtrToStructure(pointer, typeof(CREDENTIAL));
      if (credential.Type != 1 || credential.CredentialBlob == IntPtr.Zero ||
          credential.CredentialBlobSize < 2 || credential.CredentialBlobSize > 4096 ||
          (credential.CredentialBlobSize % 2) != 0) {
        throw new InvalidOperationException("Credential Manager returned an invalid generic credential.");
      }
      byte[] bytes = new byte[credential.CredentialBlobSize];
      try {
        Marshal.Copy(credential.CredentialBlob, bytes, 0, bytes.Length);
        return Convert.ToBase64String(bytes);
      } finally {
        Array.Clear(bytes, 0, bytes.Length);
      }
    } finally {
      CredFree(pointer);
    }
  }
  public static int StartHiddenProcess(string application, string commandLine, string currentDirectory) {
    STARTUPINFO startup = new STARTUPINFO();
    startup.cb = Marshal.SizeOf(typeof(STARTUPINFO));
    startup.dwFlags = 1;
    startup.wShowWindow = 0;
    PROCESS_INFORMATION process;
    StringBuilder mutableCommandLine = new StringBuilder(commandLine);
    const UInt32 CREATE_NEW_CONSOLE = 0x00000010;
    const UInt32 CREATE_NEW_PROCESS_GROUP = 0x00000200;
    if (!CreateProcess(application, mutableCommandLine, IntPtr.Zero, IntPtr.Zero, false,
      CREATE_NEW_CONSOLE | CREATE_NEW_PROCESS_GROUP, IntPtr.Zero, currentDirectory, ref startup, out process)) {
      throw new Win32Exception(Marshal.GetLastWin32Error(), "Tunnel Client process creation failed.");
    }
    try {
      return process.dwProcessId;
    } finally {
      CloseHandle(process.hThread);
      CloseHandle(process.hProcess);
    }
  }
  public static bool SendControlBreak(UInt32 processId, out int errorCode) {
    FreeConsole();
    bool attached = false;
    try {
      if (!AttachConsole(processId)) {
        errorCode = Marshal.GetLastWin32Error();
        return false;
      }
      attached = true;
      SetConsoleCtrlHandler(IntPtr.Zero, true);
      bool sent = GenerateConsoleCtrlEvent(1, processId);
      errorCode = sent ? 0 : Marshal.GetLastWin32Error();
      Thread.Sleep(150);
      return sent;
    } finally {
      if (attached) FreeConsole();
      AttachConsole(UInt32.MaxValue);
    }
  }
}
'@

if (-not ('RCommanderTunnelNative' -as [type])) {
    Add-Type -TypeDefinition $nativeDefinition
}

function Assert-ManagedPath([string]$Path, [string]$Kind) {
    if (-not (Test-Path -LiteralPath $Path)) {
        throw "Required managed $Kind is missing."
    }
    $item = Get-Item -LiteralPath $Path -Force
    if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "Managed $Kind is a reparse point; refusing to use it."
    }
    if ($Kind -eq 'directory' -and -not $item.PSIsContainer) {
        throw 'Managed directory path is not a directory.'
    }
    if ($Kind -eq 'file' -and $item.PSIsContainer) {
        throw 'Managed file path is not a file.'
    }
}

function Get-FileSha256([string]$Path) {
    $stream = [IO.File]::OpenRead($Path)
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $hash = $sha.ComputeHash($stream)
        return ([BitConverter]::ToString($hash)).Replace('-', '').ToLowerInvariant()
    } finally {
        $stream.Dispose()
        $sha.Dispose()
    }
}

function Get-CurrentInstall {
    Assert-ManagedPath $root 'directory'
    Assert-ManagedPath $stateDirectory 'directory'
    Assert-ManagedPath $logDirectory 'directory'
    Assert-ManagedPath $componentRoot 'directory'
    Assert-ManagedPath $profileDirectory 'directory'
    $pointerPath = Join-Path $componentRoot 'current.json'
    Assert-ManagedPath $pointerPath 'file'
    $pointerText = [IO.File]::ReadAllText($pointerPath).TrimStart([char]0xFEFF)
    $pointer = $pointerText | ConvertFrom-Json
    if ($pointer.schemaVersion -ne 1 -or $pointer.version -notmatch '^\d+\.\d+\.\d+$' -or
        $pointer.platform -ne 'windows-amd64' -or
        $pointer.executable -ne ($pointer.version + '/windows-amd64/tunnel-client.exe')) {
        throw 'Tunnel Client current pointer failed strict validation.'
    }
    $installDirectory = Join-Path $componentRoot ($pointer.version + '\windows-amd64')
    $executable = Join-Path $installDirectory 'tunnel-client.exe'
    $cloudflared = Join-Path $installDirectory 'cloudflared.exe'
    $manifestPath = Join-Path $installDirectory 'zone-mcp-install-manifest.json'
    Assert-ManagedPath $installDirectory 'directory'
    Assert-ManagedPath $executable 'file'
    Assert-ManagedPath $cloudflared 'file'
    Assert-ManagedPath $manifestPath 'file'
    $manifest = ([IO.File]::ReadAllText($manifestPath).TrimStart([char]0xFEFF)) | ConvertFrom-Json
    if ($manifest.schemaVersion -ne 1 -or $manifest.version -ne $pointer.version -or
        $manifest.platform -ne $pointer.platform -or
        $manifest.archiveSha256 -notmatch '^[a-fA-F0-9]{64}$' -or
        $manifest.provenance -notmatch 'verified' -or $manifest.provenanceVerified -ne $true -or
        $manifest.binarySha256 -notmatch '^[a-fA-F0-9]{64}$' -or
        $manifest.cloudflaredSha256 -notmatch '^[a-fA-F0-9]{64}$') {
        throw 'Tunnel Client install manifest failed strict provenance or binary-hash validation.'
    }
    if ((Get-FileSha256 $executable) -ne $manifest.binarySha256 -or (Get-FileSha256 $cloudflared) -ne $manifest.cloudflaredSha256) {
        throw 'Tunnel Client executable SHA-256 does not match the protected install manifest.'
    }
    $versionOutput = (& $executable --version | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $versionOutput -notmatch ('^' + [regex]::Escape([string]$pointer.version) + '(?:\+|$)')) {
        throw 'Tunnel Client executable version does not match the protected current pointer.'
    }
    return [pscustomobject]@{
        Version = [string]$pointer.version
        InstallDirectory = $installDirectory
        Executable = $executable
        Cloudflared = $cloudflared
        Manifest = $manifest
    }
}

function Assert-Profile {
    Assert-ManagedPath $profilePath 'file'
    $text = [IO.File]::ReadAllText($profilePath)
    $apiLines = @($text -split '\r?\n' | Where-Object { $_ -match '^\s*api_key\s*:' })
    $commandLines = @($text -split '\r?\n' | Where-Object { $_ -match '^\s*command\s*:' })
    if ($apiLines.Count -ne 1 -or $apiLines[0] -notmatch '^\s*api_key\s*:\s*["'']?env:CONTROL_PLANE_API_KEY["'']?\s*$') {
        throw 'Tunnel profile must reference CONTROL_PLANE_API_KEY; literal or ambiguous credentials are rejected.'
    }
    if ($commandLines.Count -ne 1 -or $commandLines[0] -notmatch '^\s*command\s*:\s*"node [^"]*dist/index\.js"\s*$') {
        throw 'Tunnel profile must launch the packaged RCommander stdio entrypoint.'
    }
    $legacyEntrypointPattern = '(?i)(node_modules[\\/]+)zone-mcp([\\/]+dist[\\/]+index\.js)'
    if ($commandLines[0] -match $legacyEntrypointPattern) {
        $updatedCommandLine = [regex]::Replace($commandLines[0], $legacyEntrypointPattern, '$1rcommander$2')
        $updatedText = $text.Replace($commandLines[0], $updatedCommandLine)
        $tempPath = $profilePath + '.' + [guid]::NewGuid().ToString('N') + '.tmp'
        $backupPath = $profilePath + '.' + [guid]::NewGuid().ToString('N') + '.bak'
        $originalAcl = [System.IO.File]::GetAccessControl($profilePath)
        $sections = [System.Security.AccessControl.AccessControlSections]::Owner -bor [System.Security.AccessControl.AccessControlSections]::Group -bor [System.Security.AccessControl.AccessControlSections]::Access
        $expectedSddl = $originalAcl.GetSecurityDescriptorSddlForm($sections)
        $userSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
        $originalOwner = $originalAcl.GetOwner([System.Security.Principal.SecurityIdentifier])
        if ($originalOwner.Value -ne $userSid.Value) {
            throw 'Tunnel profile owner does not match the current Windows account; the profile was not changed.'
        }
        $profileAcl = [System.Security.AccessControl.FileSecurity]::new()
        $profileAcl.SetAccessRuleProtection($true, $false)
        $profileAcl.SetOwner($userSid)
        $profileAcl.SetGroup($originalAcl.GetGroup([System.Security.Principal.SecurityIdentifier]))
        $fullControl = [System.Security.AccessControl.FileSystemRights]::FullControl
        foreach ($sid in @(
            $userSid,
            [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18'),
            [System.Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
        )) {
            $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($sid, $fullControl, [System.Security.AccessControl.AccessControlType]::Allow)
            $profileAcl.AddAccessRule($rule)
        }
        try {
            [IO.File]::WriteAllText($tempPath, $updatedText, [Text.UTF8Encoding]::new($false))
            [System.IO.File]::SetAccessControl($tempPath, $profileAcl)
            Assert-ManagedPath $tempPath 'file'
            [IO.File]::Replace($tempPath, $profilePath, $backupPath)
            $actualAcl = [System.IO.File]::GetAccessControl($profilePath)
            $actualSddl = $actualAcl.GetSecurityDescriptorSddlForm($sections)
            if ($actualSddl -ne $expectedSddl) {
                [IO.File]::Replace($backupPath, $profilePath, $null)
                throw 'Tunnel profile ACL changed during the RCommander entrypoint migration; the original profile was restored.'
            }
            Remove-Item -LiteralPath $backupPath -Force
            Assert-ManagedPath $profilePath 'file'
        } finally {
            if (Test-Path -LiteralPath $tempPath) { Remove-Item -LiteralPath $tempPath -Force }
        }
    }
}

function Get-RuntimeCredential {
    $encoded = [RCommanderTunnelNative]::ReadCredentialBase64($credentialTarget)
    $bytes = [Convert]::FromBase64String($encoded)
    try {
        $value = [Text.Encoding]::Unicode.GetString($bytes).TrimEnd([char]0)
        if ([string]::IsNullOrWhiteSpace($value)) {
            throw 'Runtime credential is empty.'
        }
        return $value
    } finally {
        [Array]::Clear($bytes, 0, $bytes.Length)
        $encoded = $null
    }
}

function Get-ProcessIdentity([int]$ProcessId) {
    $process = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $ProcessId) -ErrorAction SilentlyContinue
    if ($null -eq $process) { return $null }
    $created = $process.CreationDate
    if ($created -is [string]) { $created = [Management.ManagementDateTimeConverter]::ToDateTime($created) }
    return [pscustomobject]@{
        ProcessId = [int]$process.ProcessId
        ParentProcessId = [int]$process.ParentProcessId
        Name = [string]$process.Name
        CreationTime = $created.ToUniversalTime().ToString('o')
        ExecutablePath = [string]$process.ExecutablePath
        CommandLine = [string]$process.CommandLine
    }
}

function Get-MatchingTunnelProcesses([string]$Executable, [string]$ProfileDir) {
    return @(Get-CimInstance Win32_Process | Where-Object {
        $_.Name -ieq 'tunnel-client.exe' -and
        $_.ExecutablePath -ieq $Executable -and
        $_.CommandLine -and
        $_.CommandLine.IndexOf($ProfileDir, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and
        $_.CommandLine -match '\brun\b'
    })
}

function Test-StateIdentity($Process, $State, [string]$Executable) {
    if ($null -eq $Process -or $null -eq $State) { return $false }
    return $Process.ProcessId -eq [int]$State.pid -and
        $Process.CreationTime -eq [string]$State.creationTime -and
        $Process.ExecutablePath -ieq $Executable -and
        $Process.CommandLine.IndexOf($profileDirectory, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and
        $Process.CommandLine.IndexOf($pidPath, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and
        $Process.CommandLine -match '\brun\b'
}

function Read-State {
    if (-not (Test-Path -LiteralPath $statePath -PathType Leaf)) { return $null }
    Assert-ManagedPath $statePath 'file'
    try {
        $text = [IO.File]::ReadAllText($statePath).TrimStart([char]0xFEFF)
        $state = $text | ConvertFrom-Json
        if ($state.schemaVersion -ne 1 -or $state.pid -isnot [ValueType] -or
            [int]$state.pid -le 0 -or [string]::IsNullOrWhiteSpace([string]$state.creationTime) -or
            [string]::IsNullOrWhiteSpace([string]$state.executablePath) -or
            [string]::IsNullOrWhiteSpace([string]$state.profileDirectory)) {
            throw 'State schema invalid.'
        }
        return $state
    } catch {
        throw 'Managed Tunnel Client state is malformed; it was preserved for manual inspection.'
    }
}

function Write-State($State) {
    $temporary = $statePath + '.' + [guid]::NewGuid().ToString('N') + '.tmp'
    $json = $State | ConvertTo-Json -Depth 4
    [IO.File]::WriteAllText($temporary, $json, [Text.UTF8Encoding]::new($false))
    if (Test-Path -LiteralPath $statePath) {
        [IO.File]::Replace($temporary, $statePath, $null)
    } else {
        [IO.File]::Move($temporary, $statePath)
    }
}

function Remove-StateFiles {
    foreach ($path in @($statePath, $pidPath)) {
        if (Test-Path -LiteralPath $path) {
            Assert-ManagedPath $path 'file'
            Remove-Item -LiteralPath $path -Force
        }
    }
}

function Get-Status($Install) {
    $state = Read-State
    if ($null -eq $state) {
        $matches = Get-MatchingTunnelProcesses $Install.Executable $profileDirectory
        if ($matches.Count -gt 0) {
            return [pscustomobject]@{ State = 'UNMANAGED'; Pid = [int]$matches[0].ProcessId; Version = $Install.Version }
        }
        return [pscustomobject]@{ State = 'STOPPED'; Pid = $null; Version = $Install.Version }
    }
    if ($state.executablePath -ine $Install.Executable -or $state.profileDirectory -ine $profileDirectory -or $state.version -ne $Install.Version) {
        throw 'Tunnel Client state belongs to a different executable/profile/version; refusing to control it.'
    }
    $process = Get-ProcessIdentity ([int]$state.pid)
    if ($null -eq $process) {
        return [pscustomobject]@{ State = 'STOPPED_STALE'; Pid = [int]$state.pid; Version = $Install.Version }
    }
    if (-not (Test-StateIdentity $process $state $Install.Executable)) {
        throw 'Tunnel Client PID identity does not match the protected state record; refusing to control it.'
    }
    return [pscustomobject]@{ State = 'RUNNING'; Pid = [int]$state.pid; Version = $Install.Version }
}

function Start-Tunnel($Install) {
    Assert-Profile
    $current = Get-Status $Install
    if ($current.State -eq 'RUNNING') {
        Write-Output ('Tunnel Client: RUNNING; PID=' + $current.Pid + '; version=' + $current.Version + '.')
        return
    }
    if ($current.State -eq 'UNMANAGED') {
        throw ('An unmanaged Tunnel Client instance already uses the managed executable/profile (PID ' + $current.Pid + '); it was not changed.')
    }
    if ($current.State -eq 'STOPPED_STALE') { Remove-StateFiles }
    if (Test-Path -LiteralPath $pidPath) {
        Assert-ManagedPath $pidPath 'file'
        $oldPidText = [IO.File]::ReadAllText($pidPath).Trim()
        $oldPid = 0
        if ([int]::TryParse($oldPidText, [ref]$oldPid) -and $oldPid -gt 0) {
            $oldProcess = Get-ProcessIdentity $oldPid
            if ($null -ne $oldProcess -and $oldProcess.ExecutablePath -ieq $Install.Executable) {
                throw 'Tunnel Client PID file refers to a live process without a matching managed state record; refusing to start a duplicate.'
            }
        }
        Remove-Item -LiteralPath $pidPath -Force
    }

    $processId = 0
    try {
        $credential = Get-RuntimeCredential
        try {
            $env:CONTROL_PLANE_API_KEY = $credential
            $arguments = '"' + $Install.Executable + '" run --profile "' + $profileName + '" --profile-dir "' + $profileDirectory + '" --pid.file "' + $pidPath + '" --log.file "' + $logPath + '" --log.format json'
            $processId = [RCommanderTunnelNative]::StartHiddenProcess($Install.Executable, $arguments, $Install.InstallDirectory)
        } finally {
            Remove-Item Env:\CONTROL_PLANE_API_KEY -ErrorAction SilentlyContinue
            $credential = $null
        }

        $process = $null
        $pidValue = 0
        $deadline = [DateTime]::UtcNow.AddSeconds(15)
        while ([DateTime]::UtcNow -lt $deadline) {
            $process = Get-ProcessIdentity $processId
            if ($null -eq $process) {
                throw 'Tunnel Client exited during startup; inspect the managed log file.'
            }
            if (Test-Path -LiteralPath $pidPath -PathType Leaf) {
                $pidText = [IO.File]::ReadAllText($pidPath).Trim()
                if ([int]::TryParse($pidText, [ref]$pidValue) -and $pidValue -eq $processId) { break }
            }
            Start-Sleep -Milliseconds 200
        }
        if ($null -eq $process -or $pidValue -ne $processId) {
            throw 'Tunnel Client did not publish its verified PID file before the startup deadline.'
        }
        if ($process.ExecutablePath -ine $Install.Executable -or
            $process.CommandLine.IndexOf($profileDirectory, [StringComparison]::OrdinalIgnoreCase) -lt 0 -or
            $process.CommandLine.IndexOf($pidPath, [StringComparison]::OrdinalIgnoreCase) -lt 0) {
            throw 'Started Tunnel Client process identity did not match the managed executable and profile.'
        }

        $state = [ordered]@{
            schemaVersion = 1
            pid = $processId
            creationTime = $process.CreationTime
            executablePath = $Install.Executable
            profileDirectory = $profileDirectory
            version = $Install.Version
            pidFile = $pidPath
            startedAt = [DateTime]::UtcNow.ToString('o')
        }
        Write-State $state
        Write-Output ('Tunnel Client: RUNNING; PID=' + $processId + '; version=' + $Install.Version + '.')
        Write-Output ('Logs: ' + $logPath)
    } catch {
        if ($processId -gt 0) {
            $candidate = Get-ProcessIdentity $processId
            if ($null -ne $candidate -and $candidate.ExecutablePath -ieq $Install.Executable -and
                $candidate.CommandLine -and
                ($candidate.CommandLine.IndexOf($profileDirectory, [StringComparison]::OrdinalIgnoreCase) -ge 0 -or
                 $candidate.CommandLine.IndexOf($pidPath, [StringComparison]::OrdinalIgnoreCase) -ge 0)) {
                $ignoredError = 0
                [RCommanderTunnelNative]::SendControlBreak([uint32]$processId, [ref]$ignoredError) | Out-Null
                $cleanupDeadline = [DateTime]::UtcNow.AddSeconds(5)
                do {
                    Start-Sleep -Milliseconds 200
                    $candidate = Get-ProcessIdentity $processId
                } while ($null -ne $candidate -and [DateTime]::UtcNow -lt $cleanupDeadline)
                if ($null -ne $candidate -and $candidate.ExecutablePath -ieq $Install.Executable -and
                    $candidate.CommandLine -and $candidate.CommandLine.IndexOf($profileDirectory, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
                    Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
                }
            }
            if ($null -eq (Get-ProcessIdentity $processId)) {
                Remove-StateFiles
            }
        }
        throw
    }
}

function Stop-Tunnel($Install) {
    $current = Get-Status $Install
    if ($current.State -eq 'STOPPED') {
        Write-Output 'Tunnel Client: STOPPED.'
        return
    }
    if ($current.State -eq 'UNMANAGED') {
        throw ('An unmanaged Tunnel Client instance is running (PID ' + $current.Pid + '); it was not stopped.')
    }
    if ($current.State -eq 'STOPPED_STALE') {
        Remove-StateFiles
        Write-Output 'Tunnel Client: STOPPED (stale state cleaned).'
        return
    }
    $state = Read-State
    $process = Get-ProcessIdentity ([int]$state.pid)
    if (-not (Test-StateIdentity $process $state $Install.Executable)) {
        throw 'Tunnel Client identity changed before stop; no process was signalled.'
    }
    $signalError = 0
    if (-not [RCommanderTunnelNative]::SendControlBreak([uint32]$state.pid, [ref]$signalError)) {
        throw ('Graceful Tunnel Client stop signal failed (Win32 ' + $signalError + '). State was preserved.')
    }

    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    do {
        Start-Sleep -Milliseconds 250
        $process = Get-ProcessIdentity ([int]$state.pid)
    } while ($null -ne $process -and [DateTime]::UtcNow -lt $deadline)

    if ($null -ne $process) {
        if (-not (Test-StateIdentity $process $state $Install.Executable)) {
            throw 'Tunnel Client identity changed during stop; refusing force fallback.'
        }
        Stop-Process -Id ([int]$state.pid) -Force -ErrorAction Stop
        Wait-Process -Id ([int]$state.pid) -Timeout 10 -ErrorAction SilentlyContinue
    }

    $stdioEntry = ([regex]::Match([IO.File]::ReadAllText($profilePath), 'command\s*:\s*"node ([^"]*dist/index\.js)"')).Groups[1].Value
    $nodePath = (Get-Command node.exe -ErrorAction Stop).Source
    $children = @(Get-CimInstance Win32_Process | Where-Object {
        $_.Name -ieq 'node.exe' -and $_.ExecutablePath -ieq $nodePath -and
        $_.CommandLine -and $_.CommandLine.IndexOf($stdioEntry, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and
        $_.ParentProcessId -eq [int]$state.pid
    })
    foreach ($child in $children) {
        $identity = Get-ProcessIdentity ([int]$child.ProcessId)
        if ($null -ne $identity -and $identity.ExecutablePath -ieq $nodePath -and
            $identity.ParentProcessId -eq [int]$state.pid -and
            $identity.CommandLine.IndexOf($stdioEntry, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
            Stop-Process -Id ([int]$identity.ProcessId) -Force -ErrorAction SilentlyContinue
        }
    }
    Remove-StateFiles
    Write-Output 'Tunnel Client: STOPPED.'
}

function Show-Status($Install) {
    $result = Get-Status $Install
    Write-Output ('Tunnel Client: ' + $result.State + '.')
    Write-Output ('Version: ' + $result.Version + '.')
    if ($null -ne $result.Pid) { Write-Output ('PID: ' + $result.Pid + '.') }
    if ($result.State -eq 'UNMANAGED') { throw 'A matching process exists without a protected RCommander state record; it was not changed.' }
    if ($result.State -eq 'STOPPED_STALE') { throw 'A stale state record exists; run rcommander stop to reconcile it.' }
}

function Invoke-TunnelDoctor($Install) {
    Assert-Profile
    $current = Get-Status $Install
    if ($current.State -eq 'RUNNING') {
        $listeners = @(Get-NetTCPConnection -State Listen -LocalAddress '127.0.0.1' -LocalPort 8080 -ErrorAction SilentlyContinue)
        if ($listeners.Count -eq 0) { throw 'Managed Tunnel Client is running but its configured health listener is not bound.' }
        $owners = @($listeners | Select-Object -ExpandProperty OwningProcess -Unique)
        if ($owners.Count -ne 1 -or [int]$owners[0] -ne [int]$current.Pid) {
            throw 'The configured health listener is not owned exclusively by the identity-verified managed Tunnel Client.'
        }
        Write-Output ('CHECK managed_process PASS PID=' + $current.Pid)
        Write-Output ('CHECK health_listener PASS 127.0.0.1:8080 owned by managed PID ' + $current.Pid)
        Write-Output 'RESULT ok (live managed instance)'
        return
    }
    if ($current.State -eq 'UNMANAGED') { throw ('An unmanaged Tunnel Client process exists (PID ' + $current.Pid + '); refusing to run doctor against it.') }
    if ($current.State -eq 'STOPPED_STALE') { throw 'A stale managed Tunnel Client state exists; run rcommander stop to reconcile it before doctor.' }
    $credential = Get-RuntimeCredential
    try {
        $env:CONTROL_PLANE_API_KEY = $credential
        & $Install.Executable doctor --profile $profileName --profile-dir $profileDirectory
        $result = $LASTEXITCODE
    } finally {
        Remove-Item Env:\CONTROL_PLANE_API_KEY -ErrorAction SilentlyContinue
        $credential = $null
    }
    if ($result -ne 0) { exit $result }
}

function Write-AtomicJson([string]$Path, $Value) {
    $suffix = [guid]::NewGuid().ToString('N')
    $temporary = $Path + '.' + $suffix + '.tmp'
    $backup = $Path + '.' + $suffix + '.bak'
    try {
        $json = $Value | ConvertTo-Json -Depth 6
        [IO.File]::WriteAllText($temporary, $json, [Text.UTF8Encoding]::new($false))
        if (Test-Path -LiteralPath $Path) {
            [IO.File]::Replace($temporary, $Path, $backup)
        } else {
            [IO.File]::Move($temporary, $Path)
        }
    } finally {
        if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force -ErrorAction SilentlyContinue }
        if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Force -ErrorAction SilentlyContinue }
    }
}

function Get-VerifiedVersion([string]$Version) {
    if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw 'Tunnel Client version format is invalid.' }
    $directory = Join-Path $componentRoot ($Version + '\windows-amd64')
    $executable = Join-Path $directory 'tunnel-client.exe'
    $cloudflared = Join-Path $directory 'cloudflared.exe'
    $manifestPath = Join-Path $directory 'zone-mcp-install-manifest.json'
    Assert-ManagedPath $directory 'directory'
    Assert-ManagedPath $executable 'file'
    Assert-ManagedPath $cloudflared 'file'
    Assert-ManagedPath $manifestPath 'file'
    $manifest = ([IO.File]::ReadAllText($manifestPath).TrimStart([char]0xFEFF)) | ConvertFrom-Json
    if ($manifest.schemaVersion -ne 1 -or $manifest.version -ne $Version -or
        $manifest.platform -ne 'windows-amd64' -or $manifest.provenanceVerified -ne $true -or
        $manifest.archiveSha256 -notmatch '^[a-fA-F0-9]{64}$' -or
        $manifest.binarySha256 -notmatch '^[a-fA-F0-9]{64}$' -or
        $manifest.cloudflaredSha256 -notmatch '^[a-fA-F0-9]{64}$') {
        throw 'Installed Tunnel Client version failed protected manifest validation.'
    }
    if ((Get-FileSha256 $executable) -ne $manifest.binarySha256 -or
        (Get-FileSha256 $cloudflared) -ne $manifest.cloudflaredSha256) {
        throw 'Installed Tunnel Client executable hash mismatch.'
    }
    return [pscustomobject]@{ Version = $Version; InstallDirectory = $directory; Executable = $executable; Manifest = $manifest }
}

function Install-TunnelClient {
    Assert-ManagedPath $root 'directory'
    Assert-ManagedPath $cacheDirectory 'directory'
    Assert-ManagedPath $componentRoot 'directory'
    $currentPath = Join-Path $componentRoot 'current.json'
    if (Test-Path -LiteralPath $currentPath) {
        $currentInstall = Get-CurrentInstall
        $currentStatus = Get-Status $currentInstall
        if ($currentStatus.State -eq 'RUNNING' -or $currentStatus.State -eq 'UNMANAGED') {
            throw 'Stop the managed or unmanaged Tunnel Client before installing or changing its version.'
        }
        if ($currentStatus.State -eq 'STOPPED_STALE') { Remove-StateFiles }
    } else {
        $existingProcesses = @(Get-CimInstance Win32_Process | Where-Object {
            $_.Name -ieq 'tunnel-client.exe' -and $_.CommandLine -and
            $_.CommandLine.IndexOf($profileDirectory, [StringComparison]::OrdinalIgnoreCase) -ge 0
        })
        if ($existingProcesses.Count -gt 0) { throw 'A Tunnel Client using the managed profile is running without a current pointer; refusing installation.' }
    }

    $gh = Get-Command gh.exe -ErrorAction Stop
    $release = (& $gh.Source api repos/openai/tunnel-client/releases/latest | Out-String) | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or $release.tag_name -notmatch '^v\d+\.\d+\.\d+$') {
        throw 'Unable to resolve a valid latest official Tunnel Client release.'
    }
    $tag = [string]$release.tag_name
    $version = $tag.Substring(1)
    $sourceCommit = (& $gh.Source api ('repos/openai/tunnel-client/commits/' + $tag) --jq .sha | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $sourceCommit -notmatch '^[a-fA-F0-9]{40}$') {
        throw 'Unable to resolve the official release source commit.'
    }

    $archiveName = 'tunnel-client-' + $tag + '-windows-amd64.zip'
    $sbomName = 'tunnel-client-' + $tag + '-windows-amd64.spdx.json'
    $licenseName = 'tunnel-client-' + $tag + '-windows-amd64-licenses.txt'
    $checksumsName = 'SHA256SUMS.txt'
    $bundleName = 'tunnel-client-' + $tag + '-provenance.sigstore.json'
    $assetNames = @($release.assets | Select-Object -ExpandProperty name)
    foreach ($required in @($archiveName, $sbomName, $licenseName, $checksumsName, $bundleName)) {
        if ($assetNames -notcontains $required) { throw ('Official release is missing required verification asset: ' + $required) }
    }

    $work = Join-Path $cacheDirectory ('tunnel-client-install-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $work | Out-Null
    try {
        & $gh.Source release download $tag --repo openai/tunnel-client --dir $work --pattern $archiveName --pattern $sbomName --pattern $licenseName --pattern $checksumsName --pattern $bundleName
        if ($LASTEXITCODE -ne 0) { throw 'Official Tunnel Client release asset download failed.' }

        $bundlePath = Join-Path $work $bundleName
        foreach ($asset in @($archiveName, $sbomName, $licenseName, $checksumsName)) {
            & $gh.Source attestation verify (Join-Path $work $asset) --repo openai/tunnel-client --bundle $bundlePath --signer-workflow 'openai/tunnel-client/.github/workflows/release.yml' --source-ref ('refs/tags/' + $tag) --source-digest $sourceCommit --signer-digest $sourceCommit --predicate-type 'https://slsa.dev/provenance/v1' --deny-self-hosted-runners | Out-Null
            if ($LASTEXITCODE -ne 0) { throw ('Official provenance verification failed for ' + $asset) }
        }

        $archivePath = Join-Path $work $archiveName
        $checksumLine = Get-Content -LiteralPath (Join-Path $work $checksumsName) | Where-Object { $_ -match [regex]::Escape($archiveName) } | Select-Object -First 1
        if ($null -eq $checksumLine) { throw 'Official checksum manifest does not contain the Windows AMD64 archive.' }
        $expectedArchiveHash = (($checksumLine.Trim() -split '\s+')[0]).TrimStart('*').ToLowerInvariant()
        $actualArchiveHash = Get-FileSha256 $archivePath
        if ($expectedArchiveHash -notmatch '^[a-f0-9]{64}$' -or $actualArchiveHash -ne $expectedArchiveHash) {
            throw 'Tunnel Client archive SHA-256 does not match the official checksum manifest.'
        }

        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $zip = [IO.Compression.ZipFile]::OpenRead($archivePath)
        try {
            $embeddedEntry = $zip.Entries | Where-Object { $_.Name -eq $sbomName } | Select-Object -First 1
            if ($null -eq $embeddedEntry) { throw 'Tunnel Client archive does not contain its SPDX document.' }
            $reader = [IO.StreamReader]::new($embeddedEntry.Open())
            try { $embeddedSbom = $reader.ReadToEnd() } finally { $reader.Dispose() }
            $externalSbom = [IO.File]::ReadAllText((Join-Path $work $sbomName))
            if ($embeddedSbom -cne $externalSbom) { throw 'Embedded SPDX document does not match the signed release asset.' }
        } finally { $zip.Dispose() }

        $extractDirectory = Join-Path $work 'extracted'
        [IO.Compression.ZipFile]::ExtractToDirectory($archivePath, $extractDirectory)
        $binaryCandidates = @(Get-ChildItem -LiteralPath $extractDirectory -Filter 'tunnel-client.exe' -File -Recurse)
        if ($binaryCandidates.Count -ne 1) { throw 'Expected exactly one tunnel-client.exe in the verified archive.' }
        $sourceDirectory = $binaryCandidates[0].Directory.FullName
        $sourceExecutable = Join-Path $sourceDirectory 'tunnel-client.exe'
        $sourceCloudflared = Join-Path $sourceDirectory 'cloudflared.exe'
        Assert-ManagedPath $sourceExecutable 'file'
        Assert-ManagedPath $sourceCloudflared 'file'
        $binaryHash = Get-FileSha256 $sourceExecutable
        $cloudflaredHash = Get-FileSha256 $sourceCloudflared

        $versionDirectory = Join-Path $componentRoot $version
        if (Test-Path -LiteralPath $versionDirectory) {
            $existing = Get-VerifiedVersion $version
            if ($existing.Manifest.archiveSha256 -ne $actualArchiveHash -or
                $existing.Manifest.binarySha256 -ne $binaryHash -or
                $existing.Manifest.cloudflaredSha256 -ne $cloudflaredHash) {
                throw 'A different or modified installation already exists for this release version; it was preserved.'
            }
        } else {
            $stagingDirectory = Join-Path $componentRoot ('.staging-' + [guid]::NewGuid().ToString('N'))
            $stagingInstall = Join-Path $stagingDirectory 'windows-amd64'
            New-Item -ItemType Directory -Path $stagingInstall -Force | Out-Null
            try {
                Copy-Item -Path (Join-Path $sourceDirectory '*') -Destination $stagingInstall -Recurse -Force
                $verificationDirectory = Join-Path $stagingInstall 'verification'
                New-Item -ItemType Directory -Path $verificationDirectory | Out-Null
                foreach ($asset in @($checksumsName, $sbomName, $licenseName, $bundleName)) {
                    Copy-Item -LiteralPath (Join-Path $work $asset) -Destination (Join-Path $verificationDirectory $asset)
                }
                $manifest = [ordered]@{
                    schemaVersion = 1
                    version = $version
                    platform = 'windows-amd64'
                    sourceRepository = 'openai/tunnel-client'
                    sourceTag = $tag
                    sourceCommit = $sourceCommit
                    archiveSha256 = $actualArchiveHash
                    binarySha256 = $binaryHash
                    cloudflaredSha256 = $cloudflaredHash
                    provenance = 'verified by GitHub CLI attestation verify'
                    provenanceVerified = $true
                    verifiedAt = [DateTime]::UtcNow.ToString('o')
                }
                [IO.File]::WriteAllText((Join-Path $stagingInstall 'zone-mcp-install-manifest.json'), ($manifest | ConvertTo-Json -Depth 6), [Text.UTF8Encoding]::new($false))
                [IO.Directory]::Move($stagingDirectory, $versionDirectory)
            } catch {
                if (Test-Path -LiteralPath $stagingDirectory) { Remove-Item -LiteralPath $stagingDirectory -Recurse -Force -ErrorAction SilentlyContinue }
                throw
            }
        }

        $newPointer = [ordered]@{
            schemaVersion = 1
            version = $version
            platform = 'windows-amd64'
            executable = $version + '/windows-amd64/tunnel-client.exe'
            updatedAt = [DateTime]::UtcNow.ToString('o')
        }
        if (Test-Path -LiteralPath $currentPath) {
            $oldPointer = ([IO.File]::ReadAllText($currentPath).TrimStart([char]0xFEFF)) | ConvertFrom-Json
            if ($oldPointer.version -ne $version) {
                Write-AtomicJson (Join-Path $componentRoot 'previous.json') $oldPointer
                Write-AtomicJson $currentPath $newPointer
                Write-Output ('Tunnel Client updated to verified version ' + $version + '; previous version retained for rollback.')
            } else {
                Write-Output ('Tunnel Client ' + $version + ' is already installed, verified and selected as current.')
            }
        } else {
            Write-AtomicJson $currentPath $newPointer
            Write-Output ('Tunnel Client ' + $version + ' installed and verified as the current version.')
        }
    } finally {
        if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }
    }
}

function Rollback-TunnelClient {
    $currentPath = Join-Path $componentRoot 'current.json'
    $previousPath = Join-Path $componentRoot 'previous.json'
    Assert-ManagedPath $currentPath 'file'
    Assert-ManagedPath $previousPath 'file'
    $current = ([IO.File]::ReadAllText($currentPath).TrimStart([char]0xFEFF)) | ConvertFrom-Json
    $previous = ([IO.File]::ReadAllText($previousPath).TrimStart([char]0xFEFF)) | ConvertFrom-Json
    $currentInstall = Get-CurrentInstall
    $status = Get-Status $currentInstall
    if ($status.State -eq 'RUNNING' -or $status.State -eq 'UNMANAGED') {
        throw 'Stop Tunnel Client before rollback.'
    }
    if ($status.State -eq 'STOPPED_STALE') { Remove-StateFiles }
    $target = Get-VerifiedVersion ([string]$previous.version)
    $newCurrent = [ordered]@{
        schemaVersion = 1
        version = $target.Version
        platform = 'windows-amd64'
        executable = $target.Version + '/windows-amd64/tunnel-client.exe'
        updatedAt = [DateTime]::UtcNow.ToString('o')
    }
    Write-AtomicJson $previousPath $current
    Write-AtomicJson $currentPath $newCurrent
    Write-Output ('Tunnel Client rolled back to verified version ' + $target.Version + '.')
}

$mutex = $null
$mutexHeld = $false
try {
    if ($Mode -in @('start', 'stop', 'restart', 'install', 'rollback')) {
        $mutex = [Threading.Mutex]::new($false, 'Local\RCommander-TunnelClient-Lifecycle')
        try { $mutexHeld = $mutex.WaitOne(0) }
        catch [Threading.AbandonedMutexException] { $mutexHeld = $true }
        if (-not $mutexHeld) { throw 'Another RCommander Tunnel Client lifecycle operation is already in progress.' }
    }
    if ($Mode -eq 'install') {
        Install-TunnelClient
    } elseif ($Mode -eq 'rollback') {
        Rollback-TunnelClient
    } else {
        $install = Get-CurrentInstall
        switch ($Mode) {
            'start' { Start-Tunnel $install }
            'stop' { Stop-Tunnel $install }
            'restart' { Stop-Tunnel $install; Start-Tunnel $install }
            'status' { Show-Status $install }
            'doctor' { Invoke-TunnelDoctor $install }
        }
    }
} finally {
    if ($mutexHeld -and $null -ne $mutex) { $mutex.ReleaseMutex() }
    if ($null -ne $mutex) { $mutex.Dispose() }
}
