import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { SecretProviderError, type SecretProvider, type SecretScope, type SecretStoreStatus } from './contracts.js';
const run = promisify(execFile);
const SCRIPT = String.raw`$ErrorActionPreference = 'Stop'
$definition = @'
using System;
using System.Runtime.InteropServices;
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct RCommanderCredential { public UInt32 Flags; public UInt32 Type; public string TargetName; public string Comment; public Int64 LastWritten; public UInt32 CredentialBlobSize; public IntPtr CredentialBlob; public UInt32 Persist; public UInt32 AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName; }
public static class RCommanderCredentialApi { [DllImport("Advapi32.dll", EntryPoint="CredReadW", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool CredRead(string target, UInt32 type, UInt32 flags, out IntPtr credential); [DllImport("Advapi32.dll", EntryPoint="CredFree")] public static extern void CredFree(IntPtr credential); }
'@
Add-Type -TypeDefinition $definition
$target = $env:RCOMMANDER_CREDENTIAL_TARGET
if ($target -ne 'ZoneMCP-OpenAI-Tunnel-RuntimeKey' -and $target -notmatch '^RCommander-MCP-[a-z0-9-]{1,32}-[A-Z_][A-Z0-9_]{0,63}$') { throw 'Credential target rejected.' }
$pointer = [IntPtr]::Zero
if (-not [RCommanderCredentialApi]::CredRead($target, 1, 0, [ref]$pointer)) { $code = [Runtime.InteropServices.Marshal]::GetLastWin32Error(); if ($code -eq 1168) { [Console]::WriteLine('MISSING'); exit 0 }; throw "Credential read failed: $code" }
try {
  $credential = [Runtime.InteropServices.Marshal]::PtrToStructure($pointer, [type][RCommanderCredential])
  if ($credential.CredentialBlobSize -lt 2 -or $credential.CredentialBlobSize -gt 2560 -or ($credential.CredentialBlobSize % 2) -ne 0) { throw 'Credential blob size rejected.' }
  $bytes = New-Object byte[] $credential.CredentialBlobSize
  [Runtime.InteropServices.Marshal]::Copy($credential.CredentialBlob, $bytes, 0, $bytes.Length)
  try { [Console]::WriteLine([Convert]::ToBase64String($bytes)) } finally { [Array]::Clear($bytes, 0, $bytes.Length) }
} finally { [RCommanderCredentialApi]::CredFree($pointer) }`;
function validate(target: string, scope: SecretScope): void {
  const valid = scope === 'runtime' ? target === 'ZoneMCP-OpenAI-Tunnel-RuntimeKey' : /^RCommander-MCP-[a-z0-9-]{1,32}-[A-Z_][A-Z0-9_]{0,63}$/.test(target);
  if (!valid) throw new SecretProviderError('SECRET_TARGET_INVALID', 'The credential target is not on the exact allowlist.');
}
export class WindowsCredentialProvider implements SecretProvider {
  async inspect(_scope: SecretScope): Promise<SecretStoreStatus> { return { state: process.platform === 'win32' ? 'available' : 'unavailable', ...(process.platform === 'win32' ? {} : { reasonCode: 'PLATFORM_MISMATCH' }), checkedAt: new Date().toISOString() }; }
  async read(target: string, scope: SecretScope, signal?: AbortSignal): Promise<string> {
    if (process.platform !== 'win32') throw new SecretProviderError('SECRET_STORE_UNAVAILABLE', 'Windows Credential Manager is unavailable.');
    validate(target, scope);
    if (signal?.aborted) throw new SecretProviderError('SECRET_OPERATION_CANCELLED', 'The secret operation was cancelled.');
    const env: NodeJS.ProcessEnv = {};
    for (const name of ['SystemRoot','WINDIR','TEMP','TMP','USERPROFILE','LOCALAPPDATA','APPDATA','ProgramData','PATH']) if (process.env[name]) env[name] = process.env[name];
    env.RCOMMANDER_CREDENTIAL_TARGET = target;
    try {
      const result = await run('powershell.exe', ['-NoLogo','-NoProfile','-NonInteractive','-Command',SCRIPT], { windowsHide:true, timeout:5000, maxBuffer:8192, env, encoding:'utf8', ...(signal ? {signal} : {}) });
      const encoded = result.stdout.trim();
      if (encoded === 'MISSING') throw new SecretProviderError('SECRET_ABSENT', 'The requested secret is absent.');
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new SecretProviderError('SECRET_READ_FAILED', 'Credential Manager returned an invalid encoding.');
      const bytes = Buffer.from(encoded,'base64');
      try { const value = bytes.toString('utf16le').replace(/\0+$/,''); if (!value) throw new SecretProviderError('SECRET_EMPTY','The requested secret is empty.'); return value; }
      finally { bytes.fill(0); }
    } catch (error) {
      if (error instanceof SecretProviderError) throw error;
      if (signal?.aborted) throw new SecretProviderError('SECRET_OPERATION_CANCELLED','The secret operation was cancelled.');
      throw new SecretProviderError('SECRET_READ_FAILED','Windows Credential Manager could not read the requested secret.');
    }
  }
  async has(target: string, scope: SecretScope, signal?: AbortSignal): Promise<boolean> {
    try { await this.read(target,scope,signal); return true; }
    catch (error) { if (error instanceof SecretProviderError && error.code === 'SECRET_ABSENT') return false; throw error; }
  }
  async store(): Promise<void> { throw new SecretProviderError('SECRET_STORE_WRITE_UNSUPPORTED','Windows credential creation remains in the existing approved setup flow.'); }
  async delete(): Promise<void> { throw new SecretProviderError('SECRET_STORE_DELETE_UNSUPPORTED','Windows credential deletion remains in the existing explicit uninstall flow.'); }
}
