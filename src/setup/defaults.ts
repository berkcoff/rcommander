import { parseRCommanderConfig, type RCommanderConfig } from '../security/config.js';
import { SetupError } from './contracts.js';

/** A deny-by-default HTTP Host template only; the current Host does not load this file. */
export function createDefaultRCommanderConfig(): RCommanderConfig {
  const candidate = {
    schemaVersion: 1,
    server: {
      name: 'rcommander',
      transport: 'http',
      http: { host: '127.0.0.1', port: 32145 }
    },
    policy: {
      defaultDecision: 'deny',
      profiles: [],
      pathRules: [],
      commandProfiles: [],
      secretAccess: { enabled: false, approvalTtlSeconds: 60 }
    },
    limits: {
      maxConcurrentTasks: 2,
      maxSearchResults: 100,
      maxReadBytes: 1048576,
      maxTaskOutputBytes: 1048576
    },
    audit: { enabled: true, directory: 'audit', redactSecrets: true }
  };
  const parsed = parseRCommanderConfig(candidate);
  if (!parsed.ok) throw new SetupError('SETUP_DEFAULT_CONFIG_INVALID', 'The built-in deny-by-default configuration failed its own schema validation.');
  return parsed.config;
}
