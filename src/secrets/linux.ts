import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { SecretProviderError, type SecretProvider, type SecretScope, type SecretStoreStatus } from './contracts.js';
const TIMEOUT = 5000;
const MAX_BYTES = 16 * 1024;
const execFileAsync = promisify(execFile);
function validate(target: string, scope: SecretScope): void {
  const valid = scope === 'runtime' ? target === 'ZoneMCP-OpenAI-Tunnel-RuntimeKey' : /^RCommander-MCP-[a-z0-9-]{1,32}-[A-Z_][A-Z0-9_]{0,63}$/.test(target);
  if (!valid) throw new SecretProviderError('SECRET_TARGET_INVALID','The Secret Service target is not on the exact allowlist.');
}
function attrs(target: string, scope: SecretScope): string[] { return ['application','rcommander','scope',scope,'target',target]; }
interface Result { code: number | null; stdout: Buffer; stderr: string; }
function execute(args: string[], input?: string, signal?: AbortSignal): Promise<Result> {
  return new Promise((resolve,reject) => {
    if (signal?.aborted) return reject(new SecretProviderError('SECRET_OPERATION_CANCELLED','The secret operation was cancelled.'));
    const child = spawn('secret-tool',args,{shell:false,stdio:['pipe','pipe','pipe'],env:{PATH:process.env.PATH ?? '/usr/bin:/bin',...(process.env.DBUS_SESSION_BUS_ADDRESS ? {DBUS_SESSION_BUS_ADDRESS:process.env.DBUS_SESSION_BUS_ADDRESS}:{}),...(process.env.XDG_RUNTIME_DIR ? {XDG_RUNTIME_DIR:process.env.XDG_RUNTIME_DIR}:{})}});
    const out: Buffer[]=[]; const err: Buffer[]=[]; let size=0; let settled=false;
    const finish=(error?:Error,result?:Result)=>{if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);if(error)reject(error);else resolve(result!);};
    const abort=()=>{child.kill('SIGTERM');finish(new SecretProviderError('SECRET_OPERATION_CANCELLED','The secret operation was cancelled.'));};
    const timer=setTimeout(()=>{child.kill('SIGKILL');finish(new SecretProviderError('SECRET_OPERATION_TIMEOUT','Secret Service timed out.'));},TIMEOUT);
    signal?.addEventListener('abort',abort,{once:true});
    child.stdout.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>MAX_BYTES){child.kill('SIGKILL');finish(new SecretProviderError('SECRET_OUTPUT_TOO_LARGE','Secret Service output exceeded its limit.'));}else out.push(Buffer.from(chunk));});
    child.stderr.on('data',(chunk:Buffer)=>{if(err.reduce((n,b)=>n+b.length,0)<2048)err.push(Buffer.from(chunk));});
    child.on('error',()=>finish(new SecretProviderError('SECRET_TOOL_UNAVAILABLE','libsecret secret-tool is not installed or executable.')));
    child.on('close',code=>finish(undefined,{code,stdout:Buffer.concat(out),stderr:Buffer.concat(err).toString('utf8').toLowerCase()}));
    if(input===undefined)child.stdin.end();else child.stdin.end(input,'utf8');
  });
}
function failure(r:Result): SecretProviderError {
  if (r.code === 1 && !r.stderr.trim()) return new SecretProviderError('SECRET_ABSENT','The requested secret is absent.');
  if (/locked|unlock|prompt/.test(r.stderr)) return new SecretProviderError('SECRET_STORE_LOCKED','The default Secret Service collection is locked or requires an unavailable unlock prompt.');
  if (/no such secret|not found|no matching/.test(r.stderr)) return new SecretProviderError('SECRET_ABSENT','The requested secret is absent.');
  return new SecretProviderError('SECRET_STORE_UNAVAILABLE','Secret Service failed; no plaintext fallback was used.');
}
export function parseSecretCollectionLockedProperty(output: string): 'locked' | 'unlocked' | 'unknown' {
  if (/\(\s*<true>\s*,?\s*\)/i.test(output)) return 'locked';
  if (/\(\s*<false>\s*,?\s*\)/i.test(output)) return 'unlocked';
  return 'unknown';
}

async function defaultCollectionState(): Promise<'unlocked' | 'locked' | 'unknown' | 'unavailable'> {
  const busAddress = process.env.DBUS_SESSION_BUS_ADDRESS;
  if (!busAddress) return 'unavailable';
  const env = { PATH: process.env.PATH ?? '/usr/bin:/bin', DBUS_SESSION_BUS_ADDRESS: busAddress };
  try {
    const alias = await execFileAsync('gdbus', ['call','--session','--dest','org.freedesktop.secrets','--object-path','/org/freedesktop/secrets','--method','org.freedesktop.Secret.Service.ReadAlias','default'], { env, timeout: 2000, maxBuffer: 4096, encoding: 'utf8' });
    const match = /objectpath '([^']+)'/.exec(alias.stdout);
    const collectionPath = match?.[1];
    if (!collectionPath || collectionPath === '/') return 'unknown';
    const property = await execFileAsync('gdbus', ['call','--session','--dest','org.freedesktop.secrets','--object-path',collectionPath,'--method','org.freedesktop.DBus.Properties.Get','org.freedesktop.Secret.Collection','Locked'], { env, timeout: 2000, maxBuffer: 4096, encoding: 'utf8' });
    return parseSecretCollectionLockedProperty(property.stdout);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'unknown';
    return 'unavailable';
  }
}

export class LinuxSecretServiceProvider implements SecretProvider {
  constructor(private readonly collectionState: () => Promise<'unlocked' | 'locked' | 'unknown' | 'unavailable'> = defaultCollectionState) {}
  async inspect(_scope: SecretScope): Promise<SecretStoreStatus> {
    const checkedAt=new Date().toISOString();
    if(process.platform!=='linux')return {state:'unavailable',reasonCode:'PLATFORM_MISMATCH',checkedAt};
    if(!process.env.DBUS_SESSION_BUS_ADDRESS)return {state:'unavailable',reasonCode:'DBUS_SESSION_BUS_UNAVAILABLE',checkedAt};
    const collection = await this.collectionState();
    if (collection === 'locked') return { state: 'locked', reasonCode: 'SECRET_STORE_LOCKED', checkedAt };
    if (collection === 'unavailable') return { state: 'unavailable', reasonCode: 'SECRET_SERVICE_UNAVAILABLE', checkedAt };
    if (collection === 'unknown') return { state: 'unknown', reasonCode: 'SECRET_COLLECTION_STATE_UNKNOWN', checkedAt };
    try {
      const r=await execute(['lookup',...attrs('RCommander-probe-not-a-real-secret','runtime')]);
      if(r.code===0 || (r.code===1 && !/locked|unlock|error|failed/.test(r.stderr)))return {state:'available',checkedAt};
      const e=failure(r);return {state:e.code==='SECRET_STORE_LOCKED'?'locked':'unavailable',reasonCode:e.code,checkedAt};
    } catch(e) { return {state:'unavailable',reasonCode:e instanceof SecretProviderError?e.code:'SECRET_SERVICE_PROBE_FAILED',checkedAt}; }
  }
  async read(target:string,scope:SecretScope,signal?:AbortSignal):Promise<string>{
    if(process.platform!=='linux')throw new SecretProviderError('SECRET_STORE_UNAVAILABLE','Freedesktop Secret Service is Linux-only.');
    validate(target,scope);
    if(!process.env.DBUS_SESSION_BUS_ADDRESS)throw new SecretProviderError('SECRET_STORE_UNAVAILABLE','A user D-Bus session bus is required; plaintext fallback is disabled.');
    const collection = await this.collectionState();
    if (collection === 'locked') throw new SecretProviderError('SECRET_STORE_LOCKED','The default Secret Service collection is locked.');
    if (collection === 'unavailable') throw new SecretProviderError('SECRET_STORE_UNAVAILABLE','The Secret Service D-Bus provider is unavailable.');
    if (collection === 'unknown') throw new SecretProviderError('SECRET_STORE_STATE_UNKNOWN','The default Secret Service collection state could not be verified; operation blocked.');
    const r=await execute(['lookup',...attrs(target,scope)],undefined,signal);
    if(r.code!==0)throw failure(r);
    const value=r.stdout.toString('utf8').replace(/\r?\n$/,'');r.stdout.fill(0);
    if(!value)throw new SecretProviderError('SECRET_EMPTY','The requested secret is empty.');
    return value;
  }
  async has(target:string,scope:SecretScope,signal?:AbortSignal):Promise<boolean>{
    try{await this.read(target,scope,signal);return true;}catch(e){if(e instanceof SecretProviderError&&e.code==='SECRET_ABSENT')return false;throw e;}
  }
  async store(target:string,scope:SecretScope,secret:string,signal?:AbortSignal):Promise<void>{
    if(process.platform!=='linux')throw new SecretProviderError('SECRET_STORE_UNAVAILABLE','Freedesktop Secret Service is Linux-only.');
    validate(target,scope);
    if(!secret||Buffer.byteLength(secret,'utf8')>MAX_BYTES)throw new SecretProviderError('SECRET_VALUE_INVALID','Secret is empty or too large.');
    if(!process.env.DBUS_SESSION_BUS_ADDRESS)throw new SecretProviderError('SECRET_STORE_UNAVAILABLE','A user D-Bus session bus is required; plaintext fallback is disabled.');
    const collection = await this.collectionState();
    if (collection === 'locked') throw new SecretProviderError('SECRET_STORE_LOCKED','The default Secret Service collection is locked.');
    if (collection === 'unavailable') throw new SecretProviderError('SECRET_STORE_UNAVAILABLE','The Secret Service D-Bus provider is unavailable.');
    if (collection === 'unknown') throw new SecretProviderError('SECRET_STORE_STATE_UNKNOWN','The default Secret Service collection state could not be verified; operation blocked.');
    const label=scope==='runtime'?'RCommander runtime secret':'RCommander MCP server secret';
    const r=await execute(['store',`--label=${label}`,...attrs(target,scope)],secret,signal);
    if(r.code!==0)throw failure(r);r.stdout.fill(0);
  }
  async delete(target:string,scope:SecretScope,signal?:AbortSignal):Promise<void>{
    if(process.platform!=='linux')throw new SecretProviderError('SECRET_STORE_UNAVAILABLE','Freedesktop Secret Service is Linux-only.');
    validate(target,scope);
    if(!process.env.DBUS_SESSION_BUS_ADDRESS)throw new SecretProviderError('SECRET_STORE_UNAVAILABLE','A user D-Bus session bus is required; plaintext fallback is disabled.');
    const collection = await this.collectionState();
    if (collection === 'locked') throw new SecretProviderError('SECRET_STORE_LOCKED','The default Secret Service collection is locked.');
    if (collection === 'unavailable') throw new SecretProviderError('SECRET_STORE_UNAVAILABLE','The Secret Service D-Bus provider is unavailable.');
    if (collection === 'unknown') throw new SecretProviderError('SECRET_STORE_STATE_UNKNOWN','The default Secret Service collection state could not be verified; operation blocked.');
    const r=await execute(['clear',...attrs(target,scope)],undefined,signal);
    if(r.code!==0)throw failure(r);
  }
}
