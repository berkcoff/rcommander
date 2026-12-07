import { execFile } from 'node:child_process';
import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { StorageError, type UserDataLocation } from './contracts.js';

const execFileAsync = promisify(execFile);
const KNOWN_FOLDER_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$local = [Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
$profile = [Environment]::GetFolderPath([Environment+SpecialFolder]::UserProfile)
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
if ([string]::IsNullOrWhiteSpace($local) -or [string]::IsNullOrWhiteSpace($profile) -or [string]::IsNullOrWhiteSpace($sid)) { throw 'Known folder or user SID unavailable' }
$acl = [System.IO.Directory]::GetAccessControl($profile)
$ownerSid = $acl.Owner
try { $ownerSid = ([System.Security.Principal.NTAccount]::new($acl.Owner)).Translate([System.Security.Principal.SecurityIdentifier]).Value } catch { }
$expected = @($sid, 'S-1-5-18', 'S-1-5-32-544')
$full = [int][System.Security.AccessControl.FileSystemRights]::FullControl
$writeMask = [int]([System.Security.AccessControl.FileSystemRights]::WriteData -bor [System.Security.AccessControl.FileSystemRights]::AppendData -bor [System.Security.AccessControl.FileSystemRights]::WriteExtendedAttributes -bor [System.Security.AccessControl.FileSystemRights]::WriteAttributes -bor [System.Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [System.Security.AccessControl.FileSystemRights]::Delete -bor [System.Security.AccessControl.FileSystemRights]::ChangePermissions -bor [System.Security.AccessControl.FileSystemRights]::TakeOwnership)
$aces = @($acl.Access | ForEach-Object {
  [pscustomobject]@{
    sid = $_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value
    rights = [int]$_.FileSystemRights
    allow = $_.AccessControlType -eq [System.Security.AccessControl.AccessControlType]::Allow
    inheritance = [int]$_.InheritanceFlags
    propagation = [int]$_.PropagationFlags
  }
})
$valid = $acl.AreAccessRulesProtected -and ($expected -contains $ownerSid) -and $aces.Count -eq 3 -and @($aces | Where-Object { $_.sid -notin $expected -or -not $_.allow -or $_.rights -ne $full -or $_.inheritance -ne 3 -or $_.propagation -ne 0 }).Count -eq 0
foreach ($principal in $expected) {
  if (@($aces | Where-Object { $_.sid -eq $principal -and $_.allow -and $_.rights -eq $full }).Count -lt 1) { $valid = $false }
}
foreach ($ace in $aces) {
  if ($ace.sid -in $expected -and -not $ace.allow -and (($ace.rights -band $writeMask) -ne 0)) { $valid = $false }
  if ($ace.sid -notin $expected -and $ace.allow -and (($ace.propagation -band 2) -eq 0) -and (($ace.rights -band $writeMask) -ne 0)) { $valid = $false }
}
[pscustomobject]@{ path = $local; profile = $profile; sid = $sid; parentAclValid = $valid } | ConvertTo-Json -Compress
`;
const ACL_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$target = $env:RCOMMANDER_ACL_TARGET
$userSid = $env:RCOMMANDER_ACL_USER_SID
$kind = $env:RCOMMANDER_ACL_KIND
$operation = $env:RCOMMANDER_ACL_OPERATION
if ([string]::IsNullOrWhiteSpace($target) -or [string]::IsNullOrWhiteSpace($userSid)) { throw 'ACL parameters missing' }
$user = [System.Security.Principal.SecurityIdentifier]::new($userSid)
$system = [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$admins = [System.Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
$full = [System.Security.AccessControl.FileSystemRights]::FullControl
$allow = [System.Security.AccessControl.AccessControlType]::Allow
if ($operation -eq 'set') {
  if ($kind -eq 'directory') {
    $acl = [System.Security.AccessControl.DirectorySecurity]::new()
    $inherit = [System.Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [System.Security.AccessControl.InheritanceFlags]::ObjectInherit
    $acl.SetAccessRuleProtection($true, $false)
    $acl.SetOwner($user)
    foreach ($sid in @($user, $system, $admins)) {
      $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($sid, $full, $inherit, [System.Security.AccessControl.PropagationFlags]::None, $allow)
      $acl.AddAccessRule($rule)
    }
    [System.IO.Directory]::SetAccessControl($target, $acl)
    $acl = [System.IO.Directory]::GetAccessControl($target)
  } elseif ($kind -eq 'file') {
    $acl = [System.Security.AccessControl.FileSecurity]::new()
    $acl.SetAccessRuleProtection($true, $false)
    $acl.SetOwner($user)
    foreach ($sid in @($user, $system, $admins)) {
      $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($sid, $full, $allow)
      $acl.AddAccessRule($rule)
    }
    [System.IO.File]::SetAccessControl($target, $acl)
    $acl = [System.IO.File]::GetAccessControl($target)
  } else { throw 'ACL object kind invalid' }
} elseif ($kind -eq 'directory') {
  $acl = [System.IO.Directory]::GetAccessControl($target)
} elseif ($kind -eq 'file') {
  $acl = [System.IO.File]::GetAccessControl($target)
} else { throw 'ACL object kind invalid' }
$ownerSid = $acl.Owner
try { $ownerSid = ([System.Security.Principal.NTAccount]::new($acl.Owner)).Translate([System.Security.Principal.SecurityIdentifier]).Value } catch { }
$aces = @($acl.Access | ForEach-Object {
  $aceSid = $_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value
  [pscustomobject]@{
    sid = $aceSid
    rights = [int]$_.FileSystemRights
    allow = $_.AccessControlType -eq [System.Security.AccessControl.AccessControlType]::Allow
    inherited = $_.IsInherited
    inheritance = [int]$_.InheritanceFlags
    propagation = [int]$_.PropagationFlags
  }
})
$expected = @($user.Value, $system.Value, $admins.Value)
$expectedInheritance = if ($kind -eq 'directory') { [int]([System.Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [System.Security.AccessControl.InheritanceFlags]::ObjectInherit) } else { 0 }
$fullValue = [int]$full
$valid = $acl.AreAccessRulesProtected -and $ownerSid -eq $userSid -and $aces.Count -eq 3
foreach ($ace in $aces) {
  if (($expected -notcontains $ace.sid) -or $ace.rights -ne $fullValue -or -not $ace.allow -or $ace.inherited -or $ace.inheritance -ne $expectedInheritance -or $ace.propagation -ne 0) { $valid = $false }
}
if (@($aces | Select-Object -ExpandProperty sid -Unique).Count -ne 3) { $valid = $false }
[pscustomobject]@{ valid = $valid; ownerSid = $ownerSid; protected = $acl.AreAccessRulesProtected; aceCount = $aces.Count; aces = $aces } | ConvertTo-Json -Depth 5 -Compress
`;
const PARENT_ACL_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$target = $env:RCOMMANDER_ACL_TARGET
$userSid = $env:RCOMMANDER_ACL_USER_SID
$acl = [System.IO.Directory]::GetAccessControl($target)
$ownerSid = $acl.Owner
try { $ownerSid = ([System.Security.Principal.NTAccount]::new($acl.Owner)).Translate([System.Security.Principal.SecurityIdentifier]).Value } catch { }
$expected = @($userSid, 'S-1-5-18', 'S-1-5-32-544')
$full = [int][System.Security.AccessControl.FileSystemRights]::FullControl
$writeMask = [int]([System.Security.AccessControl.FileSystemRights]::WriteData -bor [System.Security.AccessControl.FileSystemRights]::AppendData -bor [System.Security.AccessControl.FileSystemRights]::WriteExtendedAttributes -bor [System.Security.AccessControl.FileSystemRights]::WriteAttributes -bor [System.Security.AccessControl.FileSystemRights]::DeleteSubdirectoriesAndFiles -bor [System.Security.AccessControl.FileSystemRights]::Delete -bor [System.Security.AccessControl.FileSystemRights]::ChangePermissions -bor [System.Security.AccessControl.FileSystemRights]::TakeOwnership)
$aces = @($acl.Access | ForEach-Object {
  [pscustomobject]@{
    sid = $_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value
    rights = [int]$_.FileSystemRights
    allow = $_.AccessControlType -eq [System.Security.AccessControl.AccessControlType]::Allow
    inheritance = [int]$_.InheritanceFlags
    propagation = [int]$_.PropagationFlags
  }
})
$valid = $acl.AreAccessRulesProtected -and ($expected -contains $ownerSid) -and $aces.Count -eq 3 -and @($aces | Where-Object { $_.sid -notin $expected -or -not $_.allow -or $_.rights -ne $full -or $_.inheritance -ne 3 -or $_.propagation -ne 0 }).Count -eq 0
foreach ($sid in $expected) {
  if (@($aces | Where-Object { $_.sid -eq $sid -and $_.allow -and $_.rights -eq $full }).Count -lt 1) { $valid = $false }
}
foreach ($ace in $aces) {
  if ($ace.sid -in $expected -and -not $ace.allow -and (($ace.rights -band $writeMask) -ne 0)) { $valid = $false }
  if ($ace.sid -notin $expected -and $ace.allow -and (($ace.propagation -band 2) -eq 0) -and (($ace.rights -band $writeMask) -ne 0)) { $valid = $false }
}
[pscustomobject]@{ valid = $valid; ownerSid = $ownerSid } | ConvertTo-Json -Compress
`;
const BATCH_ACL_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$targets = ConvertFrom-Json $env:RCOMMANDER_ACL_TARGETS
$userSid = $env:RCOMMANDER_ACL_USER_SID
$user = [System.Security.Principal.SecurityIdentifier]::new($userSid)
$system = [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$admins = [System.Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
$expected = @($user.Value, $system.Value, $admins.Value)
$full = [int][System.Security.AccessControl.FileSystemRights]::FullControl
$operation = $env:RCOMMANDER_ACL_OPERATION
foreach ($item in $targets) {
  if ($operation -eq 'set') {
    if ($item.kind -eq 'directory') {
      $acl = [System.Security.AccessControl.DirectorySecurity]::new()
      $inherit = [System.Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [System.Security.AccessControl.InheritanceFlags]::ObjectInherit
      $acl.SetAccessRuleProtection($true, $false)
      $acl.SetOwner($user)
      foreach ($sid in @($user, $system, $admins)) {
        $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($sid, $full, $inherit, [System.Security.AccessControl.PropagationFlags]::None, [System.Security.AccessControl.AccessControlType]::Allow)
        $acl.AddAccessRule($rule)
      }
      [System.IO.Directory]::SetAccessControl($item.path, $acl)
    } elseif ($item.kind -eq 'file') {
      $acl = [System.Security.AccessControl.FileSecurity]::new()
      $acl.SetAccessRuleProtection($true, $false)
      $acl.SetOwner($user)
      foreach ($sid in @($user, $system, $admins)) {
        $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($sid, $full, [System.Security.AccessControl.AccessControlType]::Allow)
        $acl.AddAccessRule($rule)
      }
      [System.IO.File]::SetAccessControl($item.path, $acl)
    } else { throw 'ACL object kind invalid' }
  }
  if ($item.kind -eq 'directory') { $acl = [System.IO.Directory]::GetAccessControl($item.path); $expectedInheritance = 3 }
  elseif ($item.kind -eq 'file') { $acl = [System.IO.File]::GetAccessControl($item.path); $expectedInheritance = 0 }
  else { throw 'ACL object kind invalid' }
  $ownerSid = $acl.Owner
  try { $ownerSid = ([System.Security.Principal.NTAccount]::new($acl.Owner)).Translate([System.Security.Principal.SecurityIdentifier]).Value } catch { }
  $aces = @($acl.Access | ForEach-Object {
    [pscustomobject]@{
      sid = $_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value
      rights = [int]$_.FileSystemRights
      allow = $_.AccessControlType -eq [System.Security.AccessControl.AccessControlType]::Allow
      inherited = $_.IsInherited
      inheritance = [int]$_.InheritanceFlags
    propagation = [int]$_.PropagationFlags
    }
  })
  $valid = $acl.AreAccessRulesProtected -and $ownerSid -eq $userSid -and $aces.Count -eq 3
  foreach ($ace in $aces) {
    if (($expected -notcontains $ace.sid) -or $ace.rights -ne $full -or -not $ace.allow -or $ace.inherited -or $ace.inheritance -ne $expectedInheritance -or $ace.propagation -ne 0) { $valid = $false }
  }
  if (@($aces | Select-Object -ExpandProperty sid -Unique).Count -ne 3) { $valid = $false }
  if (-not $valid) { throw 'ACL verification failed' }
}
[pscustomobject]@{ valid = $true; count = @($targets).Count } | ConvertTo-Json -Compress
`;
function getPowerShellPath(): string {
  if (process.platform !== 'win32') throw new StorageError('STORAGE_UNAVAILABLE', 'Protected user storage is supported only on Windows.');
  const systemRoot = process.env.SystemRoot;
  if (systemRoot === undefined || !path.win32.isAbsolute(systemRoot) || /^\\\\/.test(systemRoot)) {
    throw new StorageError('STORAGE_PLATFORM_INVALID', 'Windows system directory could not be verified.');
  }
  return path.win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

async function runPowerShell(script: string, extraEnvironment: NodeJS.ProcessEnv = {}): Promise<string> {
  const executable = getPowerShellPath();
  try {
    const binary = await lstat(executable);
    if (!binary.isFile() || binary.isSymbolicLink()) throw new Error('binary type');
    const result = await execFileAsync(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      timeout: 60000,
      maxBuffer: 16 * 1024,
      encoding: 'utf8',
      env: { ...process.env, ...extraEnvironment }
    });
    return String(result.stdout).trim();
  } catch {
    throw new StorageError('STORAGE_WINDOWS_API_FAILED', 'Windows storage security operation failed; no state was accepted.');
  }
}

export async function copyManagedDirectoryTreeWithRobocopy(source: string, destination: string): Promise<void> {
  const systemRoot = process.env.SystemRoot;
  if (systemRoot === undefined || !path.win32.isAbsolute(systemRoot) || /^\\\\/.test(systemRoot)) {
    throw new StorageError('STORAGE_PLATFORM_INVALID', 'Windows system directory could not be verified for the legacy data copy.');
  }
  const executable = path.win32.join(systemRoot, 'System32', 'robocopy.exe');
  try {
    const binary = await lstat(executable);
    if (!binary.isFile() || binary.isSymbolicLink()) throw new Error('binary type');
    await execFileAsync(executable, [
      source, destination, '/E', '/COPY:DAT', '/DCOPY:DAT', '/R:0', '/W:0', '/XJ',
      '/NP', '/NFL', '/NDL', '/NJH', '/NJS'
    ], {
      windowsHide: true,
      timeout: 120000,
      maxBuffer: 1024 * 1024,
      encoding: 'utf8'
    });
  } catch (error) {
    const exitCode = (error as NodeJS.ErrnoException).code;
    if (typeof exitCode === 'number' && exitCode >= 0 && exitCode < 8) return;
    throw new StorageError('STORAGE_LEGACY_COPY_FAILED', 'Windows could not copy the legacy data tree; the original data remains in place.');
  }
}

export async function assertNoReparsePoints(targetPath: string): Promise<void> {
  const parsed = path.win32.parse(targetPath);
  if (!parsed.root || !path.win32.isAbsolute(targetPath) || /^\\\\/.test(targetPath) || /^\\\\\?\\/.test(targetPath)) {
    throw new StorageError('STORAGE_PATH_INVALID', 'The user-data path is not a supported local Windows path.');
  }
  const relative = targetPath.slice(parsed.root.length).split(/[\\/]+/).filter(Boolean);
  let current = parsed.root;
  for (const segment of relative) {
    current = path.win32.join(current, segment);
    let info;
    try { info = await lstat(current); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw new StorageError('STORAGE_PATH_UNSAFE', 'A user-data path component could not be inspected.');
    }
    if (info.isSymbolicLink()) throw new StorageError('STORAGE_REPARSE_POINT', 'A reparse point or symbolic link exists in the user-data path.');
  }
}

export async function resolveUserDataLocation(): Promise<UserDataLocation> {
  const output = await runPowerShell(KNOWN_FOLDER_SCRIPT);
  let value: { path?: unknown; profile?: unknown; sid?: unknown; parentAclValid?: unknown };
  try { value = JSON.parse(output) as { path?: unknown; profile?: unknown; sid?: unknown; parentAclValid?: unknown }; }
  catch { throw new StorageError('STORAGE_KNOWN_FOLDER_INVALID', 'Windows did not return a valid Local AppData location.'); }
  if (typeof value.path !== 'string' || typeof value.profile !== 'string' || typeof value.sid !== 'string' || !/^S-1-5-21-(?:\d+-){3}\d+$/.test(value.sid)) {
    throw new StorageError('STORAGE_KNOWN_FOLDER_INVALID', 'Windows returned invalid user-data location metadata.');
  }
  const localAppData = path.win32.normalize(value.path);
  if (!path.win32.isAbsolute(localAppData) || /^\\\\/.test(localAppData) || /^\\\\\?\\/.test(localAppData)) {
    throw new StorageError('STORAGE_PATH_INVALID', 'Local AppData must resolve to a local drive path.');
  }
  await assertNoReparsePoints(localAppData);
  const canonical = await realpath(localAppData);
  if (path.win32.normalize(canonical).toLowerCase() !== localAppData.toLowerCase()) {
    throw new StorageError('STORAGE_PATH_REDIRECTED', 'Local AppData resolves through a redirected or non-canonical path.');
  }
  if (value.parentAclValid !== true) throw new StorageError('STORAGE_PARENT_ACL_UNSAFE', 'Windows user-profile permissions do not satisfy the protected parent-directory ACL policy.');
  const userProfile = path.win32.normalize(value.profile);
  if (!path.win32.isAbsolute(userProfile) || /^\\\\/.test(userProfile) || /^\\\\\?\\/.test(userProfile)) {
    throw new StorageError('STORAGE_PATH_INVALID', 'The user profile must resolve to a local drive path.');
  }
  await assertNoReparsePoints(userProfile);
  const canonicalProfile = await realpath(userProfile);
  if (path.win32.normalize(canonicalProfile).toLowerCase() !== userProfile.toLowerCase()) {
    throw new StorageError('STORAGE_PATH_REDIRECTED', 'The user profile resolves through a redirected or non-canonical path.');
  }
  const root = path.win32.join(userProfile, '.RCommander');
  return { root, localAppData, userSid: value.sid, userProfile };
}

export async function verifyParentAcl(targetPath: string, userSid: string): Promise<void> {
  await assertNoReparsePoints(targetPath);
  const output = await runPowerShell(PARENT_ACL_SCRIPT, {
    RCOMMANDER_ACL_TARGET: targetPath,
    RCOMMANDER_ACL_USER_SID: userSid
  });
  let result: { valid?: unknown };
  try { result = JSON.parse(output) as { valid?: unknown }; }
  catch { throw new StorageError('STORAGE_PARENT_ACL_INVALID', 'Windows Local AppData ACL verification returned an invalid result.'); }
  if (result.valid !== true) throw new StorageError('STORAGE_PARENT_ACL_UNSAFE', 'Windows user-profile permissions do not satisfy the protected parent-directory ACL policy.');
}
export async function applyAndVerifyAcl(targetPath: string, kind: 'directory' | 'file', userSid: string): Promise<void> {
  await assertNoReparsePoints(targetPath);
  const output = await runPowerShell(ACL_SCRIPT, {
    RCOMMANDER_ACL_TARGET: targetPath,
    RCOMMANDER_ACL_USER_SID: userSid,
    RCOMMANDER_ACL_KIND: kind,
    RCOMMANDER_ACL_OPERATION: 'set'
  });
  let result: { valid?: unknown };
  try { result = JSON.parse(output) as { valid?: unknown }; }
  catch { throw new StorageError('STORAGE_ACL_VERIFY_FAILED', 'Windows ACL verification returned an invalid result.'); }
  if (result.valid !== true) throw new StorageError('STORAGE_ACL_VERIFY_FAILED', 'The user-data ACL does not match the required restricted access list.');
}

export async function verifyAcl(targetPath: string, kind: 'directory' | 'file', userSid: string): Promise<void> {
  await assertNoReparsePoints(targetPath);
  const output = await runPowerShell(ACL_SCRIPT, {
    RCOMMANDER_ACL_TARGET: targetPath,
    RCOMMANDER_ACL_USER_SID: userSid,
    RCOMMANDER_ACL_KIND: kind,
    RCOMMANDER_ACL_OPERATION: 'verify'
  });
  let result: { valid?: unknown };
  try { result = JSON.parse(output) as { valid?: unknown }; }
  catch { throw new StorageError('STORAGE_ACL_VERIFY_FAILED', 'Windows ACL verification returned an invalid result.'); }
  if (result.valid !== true) throw new StorageError('STORAGE_ACL_VERIFY_FAILED', 'The user-data ACL does not match the required restricted access list.');
}
export async function applyAndVerifyAcls(
  targets: readonly { path: string; kind: 'directory' | 'file' }[],
  userSid: string
): Promise<void> {
  if (targets.length === 0) return;
  for (const target of targets) await assertNoReparsePoints(target.path);
  const output = await runPowerShell(BATCH_ACL_SCRIPT, {
    RCOMMANDER_ACL_TARGETS: JSON.stringify(targets),
    RCOMMANDER_ACL_USER_SID: userSid,
    RCOMMANDER_ACL_OPERATION: 'set'
  });
  let result: { valid?: unknown; count?: unknown };
  try { result = JSON.parse(output) as { valid?: unknown; count?: unknown }; }
  catch { throw new StorageError('STORAGE_ACL_VERIFY_FAILED', 'Windows batch ACL application returned an invalid result.'); }
  if (result.valid !== true || result.count !== targets.length) {
    throw new StorageError('STORAGE_ACL_VERIFY_FAILED', 'One or more user-data ACLs could not be applied and verified.');
  }
}

export async function verifyAcls(
  targets: readonly { path: string; kind: 'directory' | 'file' }[],
  userSid: string
): Promise<void> {
  if (targets.length === 0) return;
  for (const target of targets) await assertNoReparsePoints(target.path);
  const output = await runPowerShell(BATCH_ACL_SCRIPT, {
    RCOMMANDER_ACL_TARGETS: JSON.stringify(targets),
    RCOMMANDER_ACL_USER_SID: userSid
  });
  let result: { valid?: unknown; count?: unknown };
  try { result = JSON.parse(output) as { valid?: unknown; count?: unknown }; }
  catch { throw new StorageError('STORAGE_ACL_VERIFY_FAILED', 'Windows batch ACL verification returned an invalid result.'); }
  if (result.valid !== true || result.count !== targets.length) {
    throw new StorageError('STORAGE_ACL_VERIFY_FAILED', 'One or more user-data ACLs do not match the required restricted access list.');
  }
}
