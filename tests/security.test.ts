import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyAndVerifyAcl, resolveUserDataLocation } from '../src/storage/platform.js';
import {
  ApprovalBroker,
  DenyingApprovalChannel,
  FileAuditWriter,
  authorizePath,
  evaluatePolicy,
  parseRCommanderConfig,
  redactText,
  redactValue,
  validateCommandInvocation,
  type ApprovalScope,
  type CommandProfile,
  type PathRule,
  type TrustedApprovalChannel,
  type RCommanderConfig
} from '../src/security/index.js';

const tempDirectories: string[] = [];

async function makeTempDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'rcommander-security-'));
  tempDirectories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

function makeConfig(overrides: Partial<RCommanderConfig> = {}): RCommanderConfig {
  const base: RCommanderConfig = {
    schemaVersion: 1,
    server: { name: 'rcommander', transport: 'stdio', http: { host: '127.0.0.1', port: 0 } },
    policy: {
      defaultDecision: 'deny',
      profiles: [
        {
          id: 'reader', capability: 'filesystem', enabled: true,
          principals: ['local-owner'], actions: ['read', 'write'],
          pathRuleIds: ['project-root'], commandProfileIds: []
        },
        {
          id: 'builder', capability: 'commands', enabled: true,
          principals: ['local-owner'], actions: ['execute'],
          pathRuleIds: [], commandProfileIds: ['build']
        },
        {
          id: 'secrets', capability: 'secrets', enabled: true,
          principals: ['local-owner'], actions: ['use-secret'],
          pathRuleIds: [], commandProfileIds: []
        }
      ],
      pathRules: [{ id: 'project-root', root: process.platform === 'win32' ? 'C:\\work\\project' : '/tmp/rcommander-project', operations: ['read', 'write'] }],
      commandProfiles: [{
        id: 'build', executable: process.platform === 'win32' ? 'C:\\Program Files\\nodejs\\node.exe' : '/usr/bin/node',
        workingDirectory: process.platform === 'win32' ? 'C:\\work\\project' : '/tmp/rcommander-project', shell: false,
        arguments: { target: { kind: 'string', required: true, allowedValues: ['test', 'build'], maxLength: 16 } },
        timeoutMs: 30000, maxOutputBytes: 65536
      }],
      secretAccess: { enabled: false, approvalTtlSeconds: 60 }
    },
    limits: { maxConcurrentTasks: 3, maxSearchResults: 500, maxReadBytes: 1048576, maxTaskOutputBytes: 262144 },
    audit: { enabled: true, directory: './logs', redactSecrets: true }
  };
  return { ...base, ...overrides };
}

const scope: ApprovalScope = {
  operationId: 'op-1',
  action: 'delete',
  resourceFingerprint: 'sha256:target',
  policyVersion: 'policy-7',
  planHash: 'sha256:plan'
};

describe('configuration schema', () => {
  it('accepts a strict deny-by-default configuration with empty allowlists', () => {
    const config = makeConfig();
    const result = parseRCommanderConfig(config);
    expect(result.ok).toBe(true);
  });

  it('accepts the loopback HTTP transport without changing the deny-by-default policy', () => {
    const config = makeConfig({
      server: { name: 'rcommander', transport: 'http', http: { host: '127.0.0.1', port: 32145 } }
    });
    const result = parseRCommanderConfig(config);
    expect(result.ok).toBe(true);
    expect(config.policy.defaultDecision).toBe('deny');
  });

  it('rejects attempts to change defaultDecision to allow', () => {
    const config = makeConfig();
    const result = parseRCommanderConfig({
      ...config,
      policy: { ...config.policy, defaultDecision: 'allow' }
    });
    expect(result.ok).toBe(false);
  });

  it('rejects unknown keys and dangling profile references', () => {
    const config = makeConfig();
    const unknownKey = parseRCommanderConfig({ ...config, unexpected: true });
    const dangling = parseRCommanderConfig({
      ...config,
      policy: { ...config.policy, profiles: [{ ...config.policy.profiles[0]!, pathRuleIds: ['missing'] }] }
    });
    expect(unknownKey.ok).toBe(false);
    expect(dangling.ok).toBe(false);
  });
});

describe('deny-by-default policy engine', () => {
  it('denies missing configuration and empty allowlists', () => {
    expect(evaluatePolicy(null, 'none', {
      principal: 'local-owner', capability: 'filesystem', action: 'read'
    })).toMatchObject({ decision: 'deny', code: 'CONFIG_INVALID' });

    const empty = makeConfig();
    empty.policy.profiles = [];
    expect(evaluatePolicy(empty, 'v1', {
      principal: 'local-owner', capability: 'filesystem', action: 'read'
    })).toMatchObject({ decision: 'deny', code: 'NO_MATCHING_PROFILE' });
  });

  it('denies unlisted paths and commands', () => {
    const config = makeConfig();
    expect(evaluatePolicy(config, 'v1', {
      principal: 'local-owner', capability: 'filesystem', action: 'read'
    })).toMatchObject({ decision: 'deny', code: 'RESOURCE_NOT_ALLOWLISTED' });
    expect(evaluatePolicy(config, 'v1', {
      principal: 'local-owner', capability: 'commands', action: 'execute', commandProfileId: 'unknown'
    })).toMatchObject({ decision: 'deny', code: 'COMMAND_NOT_ALLOWLISTED' });
  });

  it('requires a broker-issued proof for mutating actions and always denies secret access', async () => {
    const config = makeConfig();
    const request = { principal: 'local-owner', capability: 'filesystem' as const, action: 'write' as const, pathRuleId: 'project-root' };
    expect(evaluatePolicy(config, 'v1', request)).toMatchObject({ decision: 'require_approval', code: 'APPROVAL_REQUIRED' });
    expect(evaluatePolicy(config, 'v1', { ...request, approvalProof: {} as never })).toMatchObject({ decision: 'require_approval' });

    const channel: TrustedApprovalChannel = {
      confirm: async (challenge) => ({
        challengeId: challenge.challengeId, approved: true, userPresenceVerified: true,
        operationId: challenge.operationId, action: challenge.action,
        resourceFingerprint: challenge.resourceFingerprint, policyVersion: challenge.policyVersion,
        planHash: challenge.planHash
      })
    };
    const broker = new ApprovalBroker(channel);
    const approvalScope = { ...scope, action: 'write' };
    const grant = await broker.request(approvalScope);
    expect(grant.approved).toBe(true);
    if (grant.approved) {
      const proof = broker.consume(grant.approvalId, approvalScope);
      expect(proof).not.toBeNull();
      if (proof) {
        expect(evaluatePolicy(config, 'v1', { ...request, approvalProof: proof, approvalBinding: approvalScope })).toMatchObject({ decision: 'allow' });
        expect(evaluatePolicy(config, 'v1', { ...request, approvalProof: proof, approvalBinding: approvalScope })).toMatchObject({ decision: 'require_approval' });
      }
    }

    expect(evaluatePolicy(config, 'v1', {
      principal: 'local-owner', capability: 'secrets', action: 'use-secret'
    })).toMatchObject({ decision: 'deny', code: 'SECRET_ACCESS_DISABLED' });
  });
});

describe('filesystem path guard', () => {
  it('allows a path under the real configured root and rejects outside paths', async () => {
    const root = await makeTempDirectory();
    const rule: PathRule = { id: 'temp', root, operations: ['read', 'write'] };
    const inside = await authorizePath(rule, 'read', path.join(root, 'new-file.txt'));
    const outside = await authorizePath(rule, 'read', path.join(path.dirname(root), 'outside.txt'));
    expect(inside.allowed).toBe(true);
    expect(outside).toMatchObject({ allowed: false, code: 'OUTSIDE_ROOT' });
  });

  it('rejects traversal, UNC, device paths, alternate streams and unapproved operations', async () => {
    const root = await makeTempDirectory();
    const rule: PathRule = { id: 'temp', root, operations: ['read'] };
    expect(await authorizePath(rule, 'read', process.platform === 'win32' ? root + '\\..\\escape.txt' : root + path.sep + '..' + path.sep + 'escape.txt')).toMatchObject({ allowed: false, code: 'TRAVERSAL' });
    expect(await authorizePath(rule, 'read', process.platform === 'win32' ? '\\\\server\\share\\file.txt' : '//server/share/file.txt')).toMatchObject({ allowed: false, code: 'UNC_NOT_ALLOWED' });
    expect(await authorizePath(rule, 'read', process.platform === 'win32' ? '\\\\?\\C:\\Windows\\win.ini' : '/dev/null')).toMatchObject({ allowed: false, code: 'DEVICE_PATH' });
    if (process.platform === 'win32') {
      expect(await authorizePath(rule, 'read', path.join(root, 'file.txt:stream'))).toMatchObject({ allowed: false, code: 'ADS_NOT_ALLOWED' });
      expect(await authorizePath(rule, 'read', path.join(root, 'CON.txt'))).toMatchObject({ allowed: false, code: 'RESERVED_NAME' });
    }
    expect(await authorizePath(rule, 'delete', path.join(root, 'file.txt'))).toMatchObject({ allowed: false, code: 'OPERATION_NOT_ALLOWED' });
  });

  it('rejects a symlink whose target escapes the approved root', async () => {
    const parent = await makeTempDirectory();
    const root = path.join(parent, 'root');
    const outside = path.join(parent, 'outside');
    await mkdir(root);
    await mkdir(outside);
    const target = path.join(outside, 'secret.txt');
    await writeFile(target, 'not for RCommander');
    const link = path.join(root, 'escape');
    try {
      await (await import('node:fs/promises')).symlink(outside, link, 'junction');
    } catch {
      return; // Windows developer mode / symlink privilege may be unavailable on this host.
    }
    expect(await authorizePath(
      { id: 'root', root, operations: ['read'] } as PathRule,
      'read',
      path.join(link, 'secret.txt')
    )).toMatchObject({ allowed: false, code: 'OUTSIDE_ROOT' });
  });
});

describe('command profile validation', () => {
  const profile: CommandProfile = {
    id: 'build',
    executable: process.platform === 'win32' ? 'C:\\Program Files\\nodejs\\node.exe' : '/usr/bin/node',
    workingDirectory: process.platform === 'win32' ? 'C:\\work\\project' : '/tmp/rcommander-project',
    shell: false,
    arguments: {
      target: { kind: 'string', required: true, allowedValues: ['test', 'build'], maxLength: 16 },
      verbose: { kind: 'boolean', required: false }
    },
    timeoutMs: 30000,
    maxOutputBytes: 65536
  };

  it('returns a fixed executable and argument vector without a shell', () => {
    expect(validateCommandInvocation(profile, { target: 'test', verbose: true }, profile.workingDirectory)).toMatchObject({
      valid: true, shell: false, args: ['test', 'true']
    });
  });

  it('rejects unknown, missing, invalid and shell-like arguments', () => {
    expect(validateCommandInvocation(profile, { target: 'test', arbitrary: 'x' }, profile.workingDirectory)).toMatchObject({ valid: false, code: 'UNKNOWN_ARGUMENT' });
    expect(validateCommandInvocation(profile, {}, profile.workingDirectory)).toMatchObject({ valid: false, code: 'MISSING_ARGUMENT' });
    expect(validateCommandInvocation(profile, { target: 'clean' }, profile.workingDirectory)).toMatchObject({ valid: false, code: 'INVALID_ARGUMENT' });
    expect(validateCommandInvocation(profile, { target: 'test&whoami' }, profile.workingDirectory)).toMatchObject({ valid: false, code: 'INVALID_ARGUMENT' });
  });

  it('rejects working directories outside the profile', () => {
    expect(validateCommandInvocation(profile, { target: 'test' }, process.platform === 'win32' ? 'C:\\Windows' : '/tmp/elsewhere')).toMatchObject({
      valid: false, code: 'WORKING_DIRECTORY_OUTSIDE_PROFILE'
    });
  });
});

describe('trusted approval broker', () => {
  it('fails closed without a trusted owner-verification channel', async () => {
    const broker = new ApprovalBroker(new DenyingApprovalChannel());
    expect(await broker.request(scope)).toMatchObject({ approved: false, code: 'NO_TRUSTED_CHANNEL' });
  });

  it('issues a scope-bound, expiring, single-use grant only after trusted confirmation', async () => {
    const channel: TrustedApprovalChannel = {
      confirm: async (challenge) => ({
        challengeId: challenge.challengeId,
        approved: true,
        userPresenceVerified: true,
        operationId: challenge.operationId,
        action: challenge.action,
        resourceFingerprint: challenge.resourceFingerprint,
        policyVersion: challenge.policyVersion,
        planHash: challenge.planHash
      })
    };
    const broker = new ApprovalBroker(channel, 5000, () => 1000);
    const result = await broker.request(scope);
    expect(result.approved).toBe(true);
    if (!result.approved) return;
    expect(broker.consume(result.approvalId, scope)).not.toBeNull();
    expect(broker.consume(result.approvalId, scope)).toBeNull();
  });

  it('rejects changed scope and expired grants', async () => {
    const channel: TrustedApprovalChannel = {
      confirm: async (challenge) => ({
        challengeId: challenge.challengeId, approved: true, userPresenceVerified: true,
        operationId: challenge.operationId, action: challenge.action,
        resourceFingerprint: challenge.resourceFingerprint, policyVersion: challenge.policyVersion,
        planHash: challenge.planHash
      })
    };
    let now = 1000;
    const broker = new ApprovalBroker(channel, 100, () => now);
    const result = await broker.request(scope);
    expect(result.approved).toBe(true);
    if (!result.approved) return;
    now = 1050;
    expect(broker.consume(result.approvalId, { ...scope, policyVersion: 'policy-8' })).toBeNull();

    now = 2000;
    const second = await broker.request(scope);
    expect(second.approved).toBe(true);
    if (second.approved) { now = 2100; expect(broker.consume(second.approvalId, scope)).toBeNull(); }
  });

  it('rejects a confirmation that arrives after the challenge expires', async () => {
    let now = 1000;
    const channel: TrustedApprovalChannel = {
      confirm: async (challenge) => {
        now = challenge.expiresAt;
        return {
          challengeId: challenge.challengeId, approved: true, userPresenceVerified: true,
          operationId: challenge.operationId, action: challenge.action,
          resourceFingerprint: challenge.resourceFingerprint, policyVersion: challenge.policyVersion,
          planHash: challenge.planHash
        };
      }
    };
    const broker = new ApprovalBroker(channel, 100, () => now);
    expect(await broker.request(scope)).toMatchObject({ approved: false, code: 'INVALID_CONFIRMATION' });
  });
  it('rejects a response that claims approval without verified user presence', async () => {
    const channel: TrustedApprovalChannel = {
      confirm: async (challenge) => ({
        challengeId: challenge.challengeId, approved: true, userPresenceVerified: false,
        operationId: challenge.operationId, action: challenge.action,
        resourceFingerprint: challenge.resourceFingerprint, policyVersion: challenge.policyVersion,
        planHash: challenge.planHash
      })
    };
    expect(await new ApprovalBroker(channel).request(scope)).toMatchObject({
      approved: false, code: 'INVALID_CONFIRMATION'
    });
  });
});

describe('redaction and audit chain', () => {
  it('redacts sensitive values from text and nested values', () => {
    expect(redactText('Authorization: Bearer abc.def; token=xyz')).not.toContain('abc.def');
    expect(redactText('password="p@ssword"')).not.toContain('p@ssword');
    expect(redactText('Authorization: Basic dXNlcjpwYXNz')).not.toContain('dXNlcjpwYXNz');
    expect(redactText('client_secret=client-secret-value')).not.toContain('client-secret-value');
    expect(JSON.stringify(redactValue({ apiKey: 'key-value', note: 'access_token=secret-value' }))).not.toContain('secret-value');
  });

  it('writes only the strict minimized schema and verifies the hash chain', async () => {
    const directory = await makeTempDirectory();
    const file = path.join(directory, 'audit.jsonl');
    const writer = new FileAuditWriter(file);
    const first = await writer.append({
      toolName: 'security-engine', action: 'read', decision: 'allow', outcome: 'success'
    });
    const second = await writer.append({
      toolName: 'security-engine', action: 'write', decision: 'deny', outcome: 'denied', errorCode: 'ACTION_NOT_ALLOWED', durationMs: 12
    });

    expect(first.schemaVersion).toBe(2);
    expect(first.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(second.previousHash).toBe(first.hash);
    const serialized = await readFile(file, 'utf8');
    const records = serialized.trim().split(/\r?\n/).map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(records[0]).toMatchObject({ toolName: 'security-engine', action: 'read', decision: 'allow', outcome: 'success' });
    expect(Object.keys(records[0]!).sort()).toEqual(['action', 'decision', 'eventId', 'hash', 'outcome', 'previousHash', 'schemaVersion', 'timestamp', 'toolName'].sort());
    expect(Object.keys(records[1]!).sort()).toEqual(['action', 'decision', 'durationMs', 'errorCode', 'eventId', 'hash', 'outcome', 'previousHash', 'schemaVersion', 'timestamp', 'toolName'].sort());

    const altered = { ...records[0]!, action: 'write' };
    const lines = serialized.trim().split(/\r?\n/);
    lines[0] = JSON.stringify(altered);
    await writeFile(file, lines.join('\n') + '\n', 'utf8');

    await expect(new FileAuditWriter(file).append({
      toolName: 'security-engine', action: 'read', decision: 'deny', outcome: 'denied', errorCode: 'INVALID_REQUEST'
    })).rejects.toThrow('Audit hash-chain verification failed');
  }, 30000);

  it('rejects identity, correlation, resource and arbitrary metadata fields before filesystem access', async () => {
    const directory = await makeTempDirectory();
    const file = path.join(directory, 'must-not-be-created', 'audit.jsonl');
    const secret = 'SYNTHETIC_AUDIT_SECRET_7f19';
    const forbidden = {
      toolName: 'security-engine', action: 'read', decision: 'allow', outcome: 'success',
      principal: 'local-owner', operationId: secret, correlationId: secret,
      policyVersion: 'policy-v1', resourceFingerprint: secret,
      metadata: { token: secret, path: 'C:\\private\\document.txt', payload: secret }
    } as unknown as Parameters<FileAuditWriter['append']>[0];

    await expect(new FileAuditWriter(file).append(forbidden)).rejects.toThrow('Invalid audit event; refusing to persist');
    await expect(readFile(file, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('rejects malformed, oversized and inconsistent audit fields without writing them', async () => {
    const directory = await makeTempDirectory();
    const file = path.join(directory, 'audit.jsonl');
    const writer = new FileAuditWriter(file);
    const invalidEvents = [
      { toolName: 'security-engine', action: 'read', decision: 'allow', outcome: 'success', timestamp: 'not-a-date' },
      { toolName: 'security-engine', action: 'read', decision: 'allow', outcome: 'success', durationMs: -1 },
      { toolName: 'security-engine', action: 'read', decision: 'allow', outcome: 'success', durationMs: Number.NaN },
      { toolName: 'security-engine', action: 'read', decision: 'allow', outcome: 'success', durationMs: 90_001 },
      { toolName: 'security-engine', action: 'read', decision: 'allow', outcome: 'denied', errorCode: 'ACTION_NOT_ALLOWED' },
      { toolName: 'security-engine', action: 'read', decision: 'deny', outcome: 'success' },
      { toolName: 'untrusted-tool-name', action: 'read', decision: 'allow', outcome: 'success' },
      { toolName: 'security-engine', action: 'C:\\PRIVATE\\FILE', decision: 'allow', outcome: 'success' },
      { toolName: 'security-engine', action: 'read', decision: 'deny', outcome: 'denied', errorCode: 'SYNTHETIC_AUDIT_SECRET_7f19' }
    ];

    for (const event of invalidEvents) {
      await expect(writer.append(event as Parameters<FileAuditWriter['append']>[0])).rejects.toThrow('Invalid audit event; refusing to persist');
    }
    await expect(readFile(file, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('fails closed on legacy schema-version 1 records instead of reinterpreting them', async () => {
    const directory = await makeTempDirectory();
    const file = path.join(directory, 'legacy.jsonl');
    await writeFile(file, JSON.stringify({
      schemaVersion: 1, eventId: 'legacy', timestamp: '2026-12-05T00:00:00.000Z',
      principal: 'local-owner', toolName: 'test', action: 'read', decision: 'allow',
      policyVersion: 'v1', resultCode: 'OK', previousHash: '0'.repeat(64), hash: '0'.repeat(64)
    }) + '\n', { encoding: 'utf8', mode: 0o600 });
    const identity = await resolveUserDataLocation();
    await applyAndVerifyAcl(file, 'file', identity.userSid);

    await expect(new FileAuditWriter(file).append({
      toolName: 'security-engine', action: 'read', decision: 'allow', outcome: 'success'
    })).rejects.toThrow('Audit record schema verification failed; refusing to append');
  });
});

describe('configuration boundary hardening', () => {
  it('rejects UNC roots and audit paths that escape the project directory', () => {
    const config = makeConfig();
    const unc = {
      ...config,
      policy: {
        ...config.policy,
        pathRules: [{ id: 'unc', root: '\\\\server\\share', operations: ['read'] as const }]
      }
    };
    const escapedAudit = {
      ...config,
      audit: { ...config.audit, directory: '../outside-logs' }
    };
    expect(parseRCommanderConfig(unc).ok).toBe(false);
    const reservedRoot = { ...config, policy: { ...config.policy, pathRules: [{ id: 'reserved', root: 'C:\\work\\CON.txt', operations: ['read'] as const }] } };
    expect(parseRCommanderConfig(reservedRoot).ok).toBe(false);
    expect(parseRCommanderConfig(escapedAudit).ok).toBe(false);
  });

  it('keeps system-secret access disabled even when other policy profiles exist', () => {
    const config = makeConfig();
    const attemptedEnable = {
      ...config,
      policy: {
        ...config.policy,
        secretAccess: { ...config.policy.secretAccess, enabled: true }
      }
    };
    expect(parseRCommanderConfig(attemptedEnable).ok).toBe(false);
  });
});
