import type { SecretProvider } from './contracts.js';
import { LinuxSecretServiceProvider } from './linux.js';
import { WindowsCredentialProvider } from './windows.js';
const windowsProvider=new WindowsCredentialProvider();
const linuxProvider=new LinuxSecretServiceProvider();
export function getSecretProvider():SecretProvider {
  if(process.platform==='win32')return windowsProvider;
  if(process.platform==='linux')return linuxProvider;
  throw new Error('No supported secret provider is available on this operating system.');
}
export * from './contracts.js';
