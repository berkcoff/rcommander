import { resolveUserDataLocation } from '../storage/platform.js';
import { CONFIG_FILE_NAME, readProtectedJsonAt } from '../storage/secure-json.js';
import { parseRCommanderConfig } from '../security/config.js';
import type { UserDataLocation } from '../storage/contracts.js';

export type ConfigInspection =
  | { state: 'NOT_CONFIGURED'; detail: string }
  | { state: 'READY'; detail: string }
  | { state: 'BLOCKED'; detail: string };

export async function inspectSetupConfig(): Promise<ConfigInspection> {
  try { return await inspectSetupConfigAt(await resolveUserDataLocation()); }
  catch { return { state: 'BLOCKED', detail: 'The protected configuration location could not be verified.' }; }
}

export async function inspectSetupConfigAt(location: UserDataLocation): Promise<ConfigInspection> {
  try {
    const result = await readProtectedJsonAt(location, CONFIG_FILE_NAME);
    if (result.state === 'MISSING') return { state: 'NOT_CONFIGURED', detail: 'No protected per-user security configuration exists.' };
    if (result.state === 'INVALID') return { state: 'BLOCKED', detail: 'The protected configuration is malformed, oversized or has an invalid ACL.' };
    const parsed = parseRCommanderConfig(result.value);
    if (!parsed.ok || parsed.config.server.transport !== 'http' || parsed.config.policy.defaultDecision !== 'deny' || parsed.config.policy.secretAccess.enabled ||
        parsed.config.policy.profiles.length > 0 || parsed.config.policy.pathRules.length > 0 || parsed.config.policy.commandProfiles.length > 0) {
      return { state: 'BLOCKED', detail: 'The protected configuration is not the initial deny-by-default HTTP Host template.' };
    }
    return { state: 'READY', detail: 'Strict RCommanderConfigSchema validated; HTTP Host target, default deny, empty profiles and disabled secret access verified.' };
  } catch {
    return { state: 'BLOCKED', detail: 'The protected configuration failed validation and was not changed.' };
  }
}
