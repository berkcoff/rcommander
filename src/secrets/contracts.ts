export type SecretScope = 'runtime' | 'mcp-server';
export type SecretStoreState = 'available' | 'unavailable' | 'locked' | 'unknown';
export interface SecretStoreStatus { readonly state: SecretStoreState; readonly reasonCode?: string; readonly checkedAt: string; }
export class SecretProviderError extends Error {
  constructor(public readonly code: string, message: string) { super(message); this.name = 'SecretProviderError'; }
}
export interface SecretProvider {
  inspect(scope: SecretScope): Promise<SecretStoreStatus>;
  read(target: string, scope: SecretScope, signal?: AbortSignal): Promise<string>;
  has(target: string, scope: SecretScope, signal?: AbortSignal): Promise<boolean>;
  store(target: string, scope: SecretScope, secret: string, signal?: AbortSignal): Promise<void>;
  delete(target: string, scope: SecretScope, signal?: AbortSignal): Promise<void>;
}
