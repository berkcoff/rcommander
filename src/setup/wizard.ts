import { randomUUID } from 'node:crypto';
import { initializeUserStorageAt, loadSetupJournalAt, persistSetupJournalAt } from '../storage/journal.js';
import { CONFIG_FILE_NAME, createProtectedJsonAt, readProtectedJsonAt } from '../storage/secure-json.js';
import { parseRCommanderConfig } from '../security/config.js';
import { SetupError, type SetupPromptPort, type SetupResult } from './contracts.js';
import { createDefaultRCommanderConfig } from './defaults.js';
import type { UserDataLocation } from '../storage/contracts.js';

function parseConfig(value: unknown): void {
  const result = parseRCommanderConfig(value);
  if (!result.ok) throw new SetupError('SETUP_CONFIG_INVALID', 'The existing protected configuration is malformed or incompatible; it was preserved.');
  if (result.config.server.transport !== 'http' || result.config.policy.defaultDecision !== 'deny' || result.config.policy.secretAccess.enabled !== false ||
      result.config.policy.profiles.length !== 0 || result.config.policy.pathRules.length !== 0 || result.config.policy.commandProfiles.length !== 0) {
    throw new SetupError('SETUP_CONFIG_UNSAFE', 'The existing security configuration is not the initial deny-by-default HTTP Host template; it was preserved for review.');
  }
}

async function advanceJournal(location: UserDataLocation): Promise<void> {
  const loaded = await loadSetupJournalAt(location);
  if (loaded.state !== 'VALID') throw new SetupError('SETUP_JOURNAL_NOT_READY', 'A valid protected setup journal is required to complete setup.');
  const timestamp = new Date().toISOString();
  const journal = {
    ...loaded.journal,
    runId: randomUUID(),
    updatedAt: timestamp,
    currentStep: 'CONFIG_READY' as const,
    steps: {
      ...loaded.journal.steps,
      PREFLIGHT: { state: 'COMPLETED' as const, verifiedAt: timestamp },
      USER_DATA_READY: { state: 'COMPLETED' as const, verifiedAt: timestamp },
      CONFIG_READY: { state: 'COMPLETED' as const, verifiedAt: timestamp }
    }
  };
  await persistSetupJournalAt(location, journal);
}

/**
 * Local-only first-run wizard. Capability categories are configured only in the
 * connected ChatGPT plugin settings; this wizard never selects or stores them.
 * No local owner-consent or capability-category selection is performed.
 */
export async function runSetupWizardAt(
  location: UserDataLocation,
  prompts: SetupPromptPort
): Promise<SetupResult> {
  await initializeUserStorageAt(location);
  const journal = await loadSetupJournalAt(location);
  if (journal.state !== 'VALID') throw new SetupError('SETUP_JOURNAL_NOT_READY', 'The protected setup journal could not be verified.');

  const configRead = await readProtectedJsonAt(location, CONFIG_FILE_NAME);
  if (configRead.state === 'INVALID') throw new SetupError('SETUP_CONFIG_INVALID', 'The existing protected configuration is unreadable, malformed or unsafe; it was preserved.');
  if (configRead.state === 'VALID_JSON') {
    parseConfig(configRead.value);
    if (journal.journal.currentStep !== 'CONFIG_READY' || journal.journal.steps.CONFIG_READY?.state !== 'COMPLETED') await advanceJournal(location);
    return { state: 'ALREADY_CONFIGURED', root: location.root };
  }

  const confirmation = await prompts.ask(
    'Create the protected deny-by-default RCommander Host configuration? Capability categories are configured separately in ChatGPT plugin settings. Local Windows setup does not ask for a separate owner-consent step. [y/N]'
  );
  if (!/^(y|yes)$/i.test(confirmation.trim())) return { state: 'CANCELLED', root: location.root };

  await createProtectedJsonAt(location, CONFIG_FILE_NAME, createDefaultRCommanderConfig());
  await advanceJournal(location);
  return { state: 'COMPLETED', root: location.root, createdConfig: true };
}
