import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSetupJournalAt, initializeUserStorageAt } from '../src/storage/journal.js';
import { CONFIG_FILE_NAME, createProtectedJsonAt, readProtectedJsonAt } from '../src/storage/secure-json.js';
import { resolveUserDataLocation } from '../src/storage/windows.js';
import type { UserDataLocation } from '../src/storage/contracts.js';
import { getBootstrapStatus } from '../src/health.js';
import { inspectSetupConfigAt } from '../src/setup/inspect.js';
import { createDefaultZoneConfig } from '../src/setup/defaults.js';
import { runSetupWizardAt } from '../src/setup/index.js';

const temporaryRoots: string[] = [];
async function createLocation(): Promise<UserDataLocation> {
  const identity = await resolveUserDataLocation();
  const parent = await mkdtemp(path.join(tmpdir(), 'zone-mcp-setup-test-'));
  temporaryRoots.push(parent);
  return { root: path.join(parent, 'ZoneMCP'), localAppData: parent, userSid: identity.userSid };
}
afterEach(async () => {
  for (const root of temporaryRoots.splice(0)) await rm(root, { recursive: true, force: true });
});

const prompts = (answers: string[]) => ({ ask: vi.fn(async (_question: string) => answers.shift() ?? '') });

describe.runIf(process.platform === 'win32')('CLI-3 protected setup wizard', () => {
  it('creates only a protected deny-by-default HTTP Host config and never asks for capability categories', async () => {
    const location = await createLocation();
    const prompt = prompts(['yes']);
    const result = await runSetupWizardAt(location, prompt);
    expect(result).toEqual({ state: 'COMPLETED', root: location.root, createdConfig: true });
    expect(prompt.ask).toHaveBeenCalledTimes(1);
    const question = String(prompt.ask.mock.calls[0]?.[0] ?? '');
    expect(question).not.toMatch(/filesystem|commands|processes|desktop|git/i);
    expect(question).toMatch(/ChatGPT plugin settings/i);

    const config = await readProtectedJsonAt(location, CONFIG_FILE_NAME);
    expect(config.state).toBe('VALID_JSON');
    if (config.state !== 'VALID_JSON') return;
    expect(config.value).toMatchObject({
      schemaVersion: 1,
      server: { transport: 'http', http: { host: '127.0.0.1', port: 32145 } },
      policy: { defaultDecision: 'deny', profiles: [], pathRules: [], commandProfiles: [], secretAccess: { enabled: false } }
    });
    expect(await inspectSetupConfigAt(location)).toMatchObject({ state: 'READY' });
    expect(Object.values(getBootstrapStatus().capabilities).every((enabled) => enabled === false)).toBe(true);

    const journal = await loadSetupJournalAt(location);
    expect(journal.state).toBe('VALID');
    if (journal.state === 'VALID') {
      expect(journal.journal.currentStep).toBe('CONFIG_READY');
      expect(journal.journal.steps.CONFIG_READY?.state).toBe('COMPLETED');
    }
  }, 30000);

  it('cancels without writing config and can resume later', async () => {
    const location = await createLocation();
    const cancelled = await runSetupWizardAt(location, prompts(['no']));
    expect(cancelled.state).toBe('CANCELLED');
    expect((await readProtectedJsonAt(location, CONFIG_FILE_NAME)).state).toBe('MISSING');
    const journalBefore = await loadSetupJournalAt(location);
    expect(journalBefore.state).toBe('VALID');
    if (journalBefore.state === 'VALID') expect(journalBefore.journal.currentStep).toBe('USER_DATA_READY');

    const resumed = await runSetupWizardAt(location, prompts(['yes']));
    expect(resumed).toEqual({ state: 'COMPLETED', root: location.root, createdConfig: true });
  }, 30000);

  it('recognizes an existing valid config and repairs only the journal checkpoint', async () => {
    const location = await createLocation();
    await initializeUserStorageAt(location);
    await createProtectedJsonAt(location, CONFIG_FILE_NAME, createDefaultZoneConfig());
    const result = await runSetupWizardAt(location, prompts([]));
    expect(result).toEqual({ state: 'ALREADY_CONFIGURED', root: location.root });
    const journal = await loadSetupJournalAt(location);
    expect(journal.state).toBe('VALID');
    if (journal.state === 'VALID') expect(journal.journal.currentStep).toBe('CONFIG_READY');
  }, 30000);

  it('preserves an existing unsafe config and never overwrites it', async () => {
    const location = await createLocation();
    await initializeUserStorageAt(location);
    const unsafe = { ...createDefaultZoneConfig(), server: { ...createDefaultZoneConfig().server, transport: 'stdio' as const } };
    await createProtectedJsonAt(location, CONFIG_FILE_NAME, unsafe);
    const original = await readFile(path.join(location.root, CONFIG_FILE_NAME), 'utf8');
    await expect(runSetupWizardAt(location, prompts([]))).rejects.toMatchObject({ code: 'SETUP_CONFIG_UNSAFE' });
    expect(await readFile(path.join(location.root, CONFIG_FILE_NAME), 'utf8')).toBe(original);
  }, 30000);

  it('does not overwrite an existing protected JSON file', async () => {
    const location = await createLocation();
    await initializeUserStorageAt(location);
    await createProtectedJsonAt(location, CONFIG_FILE_NAME, createDefaultZoneConfig());
    await expect(createProtectedJsonAt(location, CONFIG_FILE_NAME, createDefaultZoneConfig())).rejects.toMatchObject({ code: 'STORAGE_FILE_ALREADY_EXISTS' });
  }, 30000);
});
