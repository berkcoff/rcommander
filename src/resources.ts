import { spawn } from 'node:child_process';
import type { OperationContext } from './operations/context.js';

export class ResourceToolError extends Error {
  public constructor(public readonly code: string) { super(code); this.name = 'ResourceToolError'; }
}

const MAX_OUTPUT = 256 * 1024;
const QUERY_TIMEOUT_MS = 15_000;
const SENSITIVE_ENV_NAME = /(PASSWORD|PASSWD|SECRET|TOKEN|API.?KEY|PRIVATE.?KEY|CREDENTIAL|AUTH|COOKIE|CERT|SIGNATURE)/i;

function ensureWindows(): void {
  if (process.platform !== 'win32') throw new ResourceToolError('WINDOWS_ONLY');
}

function encode(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64');
}

async function runPowerShell(script: string, operation: OperationContext): Promise<string> {
  ensureWindows();
  operation.throwIfAborted();
  return await new Promise<string>((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '-'], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], shell: false
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    let truncated = false;
    const finish = (error?: Error, code = 0) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      operation.signal.removeEventListener('abort', abort);
      if (error) reject(error);
      else if (truncated) reject(new ResourceToolError('RESOURCE_OUTPUT_LIMIT'));
      else if (code !== 0) reject(new ResourceToolError('RESOURCE_QUERY_FAILED'));
      else resolve(stdout.trim());
    };
    const append = (current: string, chunk: string) => {
      const remaining = MAX_OUTPUT - current.length;
      if (chunk.length > remaining) truncated = true;
      return current + chunk.slice(0, Math.max(0, remaining));
    };
    const abort = () => { child.kill(); finish(new ResourceToolError('CANCELLED')); };
    const timer = setTimeout(() => { child.kill(); finish(new ResourceToolError('RESOURCE_QUERY_TIMEOUT')); },
      Math.max(1, Math.min(QUERY_TIMEOUT_MS, operation.remainingMs())));
    operation.signal.addEventListener('abort', abort, { once: true });
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { stdout = append(stdout, chunk); });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr = append(stderr, chunk); });
    child.once('error', () => finish(new ResourceToolError('RESOURCE_QUERY_FAILED')));
    child.once('close', (code) => finish(undefined, code ?? 1));
    child.stdin.once('error', () => { /* close/error event determines the outcome */ });
    child.stdin.end("[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); $OutputEncoding = [Console]::OutputEncoding; " + script, 'utf8');
  });
}

async function runJson<T>(script: string, operation: OperationContext): Promise<T> {
  const raw = await runPowerShell(script, operation);
  if (!raw) throw new ResourceToolError('RESOURCE_QUERY_INVALID_RESPONSE');
  try { return JSON.parse(raw) as T; }
  catch { throw new ResourceToolError('RESOURCE_QUERY_INVALID_RESPONSE'); }
}

function validateLimit(limit: number): void {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new ResourceToolError('INVALID_LIMIT');
}

function validateName(name: string): void {
  if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,255}$/.test(name)) throw new ResourceToolError('INVALID_RESOURCE_NAME');
}

function validateServiceName(name: string): void {
  if (!name || name.length > 256 || [...name].some((character) => character.charCodeAt(0) < 32)) throw new ResourceToolError('INVALID_SERVICE_NAME');
}

function psEncoded(value: string, variableName: string): string {
  return '$' + variableName + "=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + encode(value) + "'))";
}

export async function getCpuResources(operation: OperationContext) {
  return await runJson<any>([
    "$ErrorActionPreference='Stop'",
    "$rows=@(Get-CimInstance -ClassName Win32_Processor | Select-Object Name,Manufacturer,NumberOfCores,NumberOfLogicalProcessors,MaxClockSpeed,LoadPercentage)",
    "$logical=($rows | Measure-Object -Property NumberOfLogicalProcessors -Sum).Sum",
    "$cores=($rows | Measure-Object -Property NumberOfCores -Sum).Sum",
    "[pscustomobject]@{processors=$rows;coreCount=[int]$cores;logicalProcessorCount=[int]$logical;sampledAt=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json -Depth 4 -Compress"
  ].join('\n'), operation);
}

export async function getMemoryResources(operation: OperationContext) {
  return await runJson<any>([
    "$ErrorActionPreference='Stop'",
    "$os=Get-CimInstance -ClassName Win32_OperatingSystem",
    "$computer=Get-CimInstance -ClassName Win32_ComputerSystem",
    "$physicalTotal=[int64]$computer.TotalPhysicalMemory",
    "$physicalFree=[int64]$os.FreePhysicalMemory*1024",
    "$virtualTotal=[int64]$os.TotalVirtualMemorySize*1024",
    "$virtualFree=[int64]$os.FreeVirtualMemory*1024",
    "[pscustomobject]@{physicalTotalBytes=$physicalTotal;physicalAvailableBytes=$physicalFree;physicalUsedBytes=($physicalTotal-$physicalFree);physicalUsedPercent=$(if($physicalTotal -gt 0){[math]::Round((($physicalTotal-$physicalFree)/$physicalTotal)*100,2)}else{$null});virtualTotalBytes=$virtualTotal;virtualAvailableBytes=$virtualFree;virtualUsedBytes=($virtualTotal-$virtualFree);sampledAt=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json -Compress"
  ].join('\n'), operation);
}

export async function getStorageResources(operation: OperationContext) {
  return await runJson<any>([
    "$ErrorActionPreference='Stop'",
    "$disks=@(Get-Disk -ErrorAction Stop | Select-Object Number,FriendlyName,BusType,PartitionStyle,OperationalStatus,HealthStatus,Size,IsBoot,IsSystem)",
    "$volumes=@(Get-Volume -ErrorAction Stop | Select-Object DriveLetter,FileSystemLabel,FileSystem,DriveType,HealthStatus,OperationalStatus,Size,SizeRemaining)",
    "[pscustomobject]@{disks=$disks;volumes=$volumes;sampledAt=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json -Depth 5 -Compress"
  ].join('\n'), operation);
}

export async function getNetworkInterfaces(operation: OperationContext) {
  return await runJson<any>([
    "$ErrorActionPreference='Stop'",
    "$adapters=@(Get-NetAdapter -IncludeHidden -ErrorAction Stop | Select-Object -First 100)",
    "$ips=@(Get-NetIPConfiguration -ErrorAction SilentlyContinue)",
    "$rows=@(foreach($a in $adapters){$ip=$ips | Where-Object {$_.InterfaceIndex -eq $a.ifIndex} | Select-Object -First 1;[pscustomobject]@{name=[string]$a.Name;interfaceDescription=[string]$a.InterfaceDescription;interfaceIndex=[int]$a.ifIndex;status=[string]$a.Status;macAddress=[string]$a.MacAddress;linkSpeed=[string]$a.LinkSpeed;ipv4Addresses=@($ip.IPv4Address | ForEach-Object {$_.IPAddress});ipv6Addresses=@($ip.IPv6Address | ForEach-Object {$_.IPAddress});dnsServers=@($ip.DNSServer.ServerAddresses)}})",
    "[pscustomobject]@{interfaces=$rows;truncated=($adapters.Count -ge 100);sampledAt=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json -Depth 6 -Compress"
  ].join('\n'), operation);
}

export async function getNetworkConnections(limit: number, operation: OperationContext) {
  validateLimit(limit);
  return await runJson<any>([
    "$ErrorActionPreference='Stop'",
    "$limit=" + limit,
    "$tcpAll=@(Get-NetTCPConnection -ErrorAction SilentlyContinue | Select-Object -First ($limit+1))",
    "$udpAll=@(Get-NetUDPEndpoint -ErrorAction SilentlyContinue | Select-Object -First ($limit+1))",
    "$tcp=@($tcpAll | Select-Object -First $limit | ForEach-Object {[pscustomobject]@{localAddress=$_.LocalAddress;localPort=$_.LocalPort;remoteAddress=$_.RemoteAddress;remotePort=$_.RemotePort;state=[string]$_.State;owningProcess=[int]$_.OwningProcess}})",
    "$udp=@($udpAll | Select-Object -First $limit | ForEach-Object {[pscustomobject]@{localAddress=$_.LocalAddress;localPort=$_.LocalPort;owningProcess=[int]$_.OwningProcess}})",
    "[pscustomobject]@{tcp=$tcp;udp=$udp;truncated=($tcpAll.Count -gt $limit -or $udpAll.Count -gt $limit);sampledAt=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json -Depth 5 -Compress"
  ].join('\n'), operation);
}

export async function listServices(nameContains: string, limit: number, operation: OperationContext) {
  validateLimit(limit);
  if (nameContains.length > 128) throw new ResourceToolError('INVALID_FILTER');
  const script = [
    "$ErrorActionPreference='Stop'",
    psEncoded(nameContains, 'needle'),
    "$limit=" + limit,
    "$all=@(Get-CimInstance -ClassName Win32_Service | Where-Object {[string]::IsNullOrEmpty($needle) -or $_.Name.IndexOf($needle,[StringComparison]::OrdinalIgnoreCase) -ge 0 -or $_.DisplayName.IndexOf($needle,[StringComparison]::OrdinalIgnoreCase) -ge 0} | Select-Object -First ($limit+1))",
    "$rows=@($all | Select-Object -First $limit | ForEach-Object {[pscustomobject]@{name=$_.Name;displayName=$_.DisplayName;state=$_.State;startMode=$_.StartMode;processId=[int]$_.ProcessId;acceptStop=[bool]$_.AcceptStop;acceptPause=[bool]$_.AcceptPause}})",
    "[pscustomobject]@{services=$rows;truncated=($all.Count -gt $limit)} | ConvertTo-Json -Depth 4 -Compress"
  ].join('\n');
  return await runJson<any>(script, operation);
}

export async function getServiceDetails(serviceName: string, operation: OperationContext) {
  validateServiceName(serviceName);
  const script = [
    "$ErrorActionPreference='Stop'",
    psEncoded(serviceName, 'needle'),
    "$s=Get-CimInstance -ClassName Win32_Service | Where-Object {$_.Name -ceq $needle} | Select-Object -First 1",
    "if($null -eq $s){Write-Output '{\"found\":false}';exit 0}",
    "$deps=@(Get-Service -Name $needle -ErrorAction Stop | Select-Object -ExpandProperty ServicesDependedOn | Select-Object -ExpandProperty Name)",
    "$dependents=@(Get-Service -Name $needle -ErrorAction Stop | Select-Object -ExpandProperty DependentServices | Select-Object -ExpandProperty Name)",
    "[pscustomobject]@{found=$true;name=$s.Name;displayName=$s.DisplayName;description=$s.Description;state=$s.State;startMode=$s.StartMode;processId=[int]$s.ProcessId;acceptStop=[bool]$s.AcceptStop;acceptPause=[bool]$s.AcceptPause;dependencies=$deps;dependentServices=$dependents} | ConvertTo-Json -Depth 4 -Compress"
  ].join('\n');
  return await runJson<any>(script, operation);
}

export type EnvironmentScope = 'process' | 'user' | 'machine';
function scopeName(scope: EnvironmentScope): string {
  if (scope === 'process') return 'Process';
  if (scope === 'user') return 'User';
  if (scope === 'machine') return 'Machine';
  throw new ResourceToolError('INVALID_SCOPE');
}
function sensitiveName(name: string): boolean { return SENSITIVE_ENV_NAME.test(name); }

export async function listEnvironment(scope: EnvironmentScope, limit: number, operation: OperationContext) {
  validateLimit(limit);
  const target = scopeName(scope);
  const script = [
    "$ErrorActionPreference='Stop'",
    "$target=[EnvironmentVariableTarget]::" + target,
    "$vars=[Environment]::GetEnvironmentVariables($target)",
    "$names=@($vars.Keys | Sort-Object)",
    "$limit=" + limit,
    "$rows=@($names | Select-Object -First ($limit+1) | Select-Object -First $limit | ForEach-Object {$n=[string]$_;$v=[string]$vars[$n];$redacted=$n -match '(?i)(PASSWORD|PASSWD|SECRET|TOKEN|API.?KEY|PRIVATE.?KEY|CREDENTIAL|AUTH|COOKIE|CERT|SIGNATURE)';[pscustomobject]@{name=$n;value=$(if($redacted){$null}else{$v.Substring(0,[math]::Min($v.Length,4096))});redacted=$redacted;valueTruncated=(!$redacted -and $v.Length -gt 4096)}})",
    "[pscustomobject]@{scope='" + target + "';variables=$rows;totalCount=$vars.Count;truncated=($names.Count -gt $limit)} | ConvertTo-Json -Depth 4 -Compress"
  ].join('\n');
  return await runJson<any>(script, operation);
}

export async function getEnvironmentVariable(scope: EnvironmentScope, name: string, operation: OperationContext) {
  const target = scopeName(scope);
  validateName(name);
  const script = [
    "$ErrorActionPreference='Stop'",
    "$target=[EnvironmentVariableTarget]::" + target,
    psEncoded(name, 'needle'),
    "$v=[Environment]::GetEnvironmentVariable($needle,$target)",
    "$redacted=$needle -match '(?i)(PASSWORD|PASSWD|SECRET|TOKEN|API.?KEY|PRIVATE.?KEY|CREDENTIAL|AUTH|COOKIE|CERT|SIGNATURE)'",
    "[pscustomobject]@{scope='" + target + "';name=$needle;found=($null -ne $v);value=$(if($null -eq $v -or $redacted){$null}else{([string]$v).Substring(0,[math]::Min(([string]$v).Length,4096))});redacted=$redacted;valueTruncated=($null -ne $v -and !$redacted -and ([string]$v).Length -gt 4096)} | ConvertTo-Json -Compress"
  ].join('\n');
  return await runJson<any>(script, operation);
}

export type ServiceAction = 'start' | 'stop' | 'restart';

export async function controlService(serviceName: string, action: ServiceAction, operation: OperationContext) {
  validateServiceName(serviceName);
  if (/(rcommander|zone.?mcp|tunnel.?client)/i.test(serviceName)) throw new ResourceToolError('PROTECTED_SERVICE');
  const current = await getServiceDetails(serviceName, operation);
  if (!current.found) throw new ResourceToolError('SERVICE_NOT_FOUND');
  if (current.processId === process.pid || current.processId === process.ppid) throw new ResourceToolError('PROTECTED_SERVICE');
  if (action === 'start' && current.state === 'Running') return { serviceName, action, changed: false, state: current.state };
  if (action === 'stop' && current.state === 'Stopped') return { serviceName, action, changed: false, state: current.state };

  const targetState = action === 'stop' ? 'Stopped' : 'Running';
  const script = [
    "$ErrorActionPreference='Stop'",
    psEncoded(serviceName, 'needle'),
    "$s=Get-CimInstance -ClassName Win32_Service | Where-Object {$_.Name -ceq $needle} | Select-Object -First 1",
    "if($null -eq $s){[pscustomobject]@{success=$false;errorCode='SERVICE_NOT_FOUND';state=$null}|ConvertTo-Json -Compress;exit 0}",
    "if([int]$s.ProcessId -eq " + process.pid + " -or [int]$s.ProcessId -eq " + process.ppid + "){[pscustomobject]@{success=$false;errorCode='PROTECTED_SERVICE';state=$s.State}|ConvertTo-Json -Compress;exit 0}",
    "try {",
    "  if('" + action + "' -eq 'start'){Start-Service -Name $needle -ErrorAction Stop}",
    "  elseif('" + action + "' -eq 'stop'){Stop-Service -Name $needle -ErrorAction Stop}",
    "  elseif($s.State -eq 'Stopped'){Start-Service -Name $needle -ErrorAction Stop}",
    "  else {Restart-Service -Name $needle -ErrorAction Stop}",
    "  $svc=Get-Service -Name $needle -ErrorAction Stop",
    "  $svc.WaitForStatus('" + targetState + "',[TimeSpan]::FromSeconds(10))",
    "  [pscustomobject]@{success=$true;errorCode=$null;state=[string]$svc.Status}|ConvertTo-Json -Compress",
    "} catch {",
    "  $svc=Get-Service -Name $needle -ErrorAction SilentlyContinue",
    "  [pscustomobject]@{success=$false;errorCode='SERVICE_CONTROL_FAILED';state=$(if($svc){[string]$svc.Status}else{$null})}|ConvertTo-Json -Compress",
    "}"
  ].join('\n');
  operation.markSideEffectStarted();
  const result = await runJson<any>(script, operation);
  operation.markSideEffectCompleted();
  if (result.success !== true) throw new ResourceToolError(typeof result.errorCode === 'string' ? result.errorCode : 'SERVICE_CONTROL_FAILED');
  return { serviceName, action, changed: true, state: result.state };
}

export async function setEnvironmentVariable(scope: EnvironmentScope, name: string, value: string, operation: OperationContext) {
  const target = scopeName(scope);
  validateName(name);
  if (value.includes('\0') || value.length > 32_767) throw new ResourceToolError('INVALID_ENVIRONMENT_VALUE');
  operation.markSideEffectStarted();
  if (scope === 'process') {
    process.env[name] = value;
    operation.markSideEffectCompleted();
    return { scope: target, name, changed: true };
  }
  const script = [
    "$ErrorActionPreference='Stop'",
    psEncoded(name, 'needle'),
    "$value=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + encode(value) + "'))",
    "try {[Environment]::SetEnvironmentVariable($needle,$value,[EnvironmentVariableTarget]::" + target + ");[pscustomobject]@{success=$true}|ConvertTo-Json -Compress} catch {[pscustomobject]@{success=$false}|ConvertTo-Json -Compress}"
  ].join('\n');
  const result = await runJson<any>(script, operation);
  operation.markSideEffectCompleted();
  if (result.success !== true) throw new ResourceToolError('ENVIRONMENT_SET_FAILED');
  return { scope: target, name, changed: true };
}

export async function deleteEnvironmentVariable(scope: EnvironmentScope, name: string, operation: OperationContext) {
  const target = scopeName(scope);
  validateName(name);
  operation.markSideEffectStarted();
  if (scope === 'process') {
    delete process.env[name];
    operation.markSideEffectCompleted();
    return { scope: target, name, deleted: true };
  }
  const script = [
    "$ErrorActionPreference='Stop'",
    psEncoded(name, 'needle'),
    "try {[Environment]::SetEnvironmentVariable($needle,$null,[EnvironmentVariableTarget]::" + target + ");[pscustomobject]@{success=$true}|ConvertTo-Json -Compress} catch {[pscustomobject]@{success=$false}|ConvertTo-Json -Compress}"
  ].join('\n');
  const result = await runJson<any>(script, operation);
  operation.markSideEffectCompleted();
  if (result.success !== true) throw new ResourceToolError('ENVIRONMENT_DELETE_FAILED');
  return { scope: target, name, deleted: true };
}

export async function getSystemConfig(operation: OperationContext) {
  return await runJson<any>([
    "$ErrorActionPreference='Stop'",
    "$os=Get-CimInstance -ClassName Win32_OperatingSystem",
    "$cs=Get-CimInstance -ClassName Win32_ComputerSystem",
    "$tz=Get-TimeZone",
    "$boot=[datetime]$os.LastBootUpTime",
    "[pscustomobject]@{computerName=$cs.Name;manufacturer=$cs.Manufacturer;model=$cs.Model;domain=$cs.Domain;partOfDomain=[bool]$cs.PartOfDomain;osCaption=$os.Caption;osVersion=$os.Version;buildNumber=$os.BuildNumber;architecture=$os.OSArchitecture;lastBootTimeUtc=$boot.ToUniversalTime().ToString('o');uptimeSeconds=[int64]([DateTime]::UtcNow-$boot.ToUniversalTime()).TotalSeconds;timeZoneId=$tz.Id;timeZoneDisplayName=$tz.DisplayName;powerShellVersion=$PSVersionTable.PSVersion.ToString();identity=[Security.Principal.WindowsIdentity]::GetCurrent().Name} | ConvertTo-Json -Compress"
  ].join('\n'), operation);
}
