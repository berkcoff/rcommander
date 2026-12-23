import { mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ConcurrencyLimiter,
  FileAuditWriter,
  SecurityEngine,
  TokenBucketRateLimiter,
  loadRCommanderConfig,
  type TrustedApprovalChannel,
  type RCommanderConfig
} from '../src/security/index.js';

const tempDirectories: string[] = [];

async function tempDirectory(): Promise<string> {
  const value = await mkdtemp(path.join(os.tmpdir(), 'rcommander-engine-'));
  tempDirectories.push(value);
  return value;
}

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((value) => rm(value, { recursive: true, force: true })));
});

function configFor(root: string): RCommanderConfig {
  return {
    schemaVersion: 1,
    server: { name: 'rcommander', transport: 'stdio', http: { host: '127.0.0.1', port: 0 } },
    policy: {
      defaultDecision: 'deny',
      profiles: [
        {
          id: 'owner-files', capability: 'filesystem', enabled: true,
          principals: ['local-owner'], actions: ['read', 'write'],
          pathRuleIds: ['project'], commandProfileIds: []
        },
        {
          id: 'owner-commands', capability: 'commands', enabled: true,
          principals: ['local-owner'], actions: ['execute'],
          pathRuleIds: [], commandProfileIds: ['build']
        }
      ],
      pathRules: [{ id: 'project', root, operations: ['read', 'write'] }],
      commandProfiles: [{
        id: 'build', executable: process.platform === 'win32' ? 'C:\\Program Files\\nodejs\\node.exe' : '/usr/bin/node',
        workingDirectory: root, shell: false,
        arguments: { target: { kind: 'string', required: true, allowedValues: ['test', 'build'], maxLength: 16 } },
        timeoutMs: 30000, maxOutputBytes: 65536
      }],
      secretAccess: { enabled: false, approvalTtlSeconds: 60 }
    },
    limits: { maxConcurrentTasks: 2, maxSearchResults: 100, maxReadBytes: 4096, maxTaskOutputBytes: 8192 },
    audit: { enabled: true, directory: './logs', redactSecrets: true }
  };
}

describe('configuration loading', () => {
  it('loads the checked-in example and fails closed for missing or malformed files', async () => {
    const sample = await loadRCommanderConfig(path.resolve('config/default.example.json'));
    expect(sample.ok).toBe(true);
    if (sample.ok) {
      expect(sample.config.policy.defaultDecision).toBe('deny');
      expect(sample.config.policy.profiles).toHaveLength(0);
      expect(sample.config.policy.pathRules).toHaveLength(0);
      expect(sample.config.policy.commandProfiles).toHaveLength(0);
    }

    const directory = await tempDirectory();
    expect(await loadRCommanderConfig(path.join(directory, 'missing.json'))).toMatchObject({
      ok: false, reason: 'missing'
    });
    const malformed = path.join(directory, 'malformed.json');
    await (await import('node:fs/promises')).writeFile(malformed, '{not json', 'utf8');
    expect(await loadRCommanderConfig(malformed)).toMatchObject({ ok: false, reason: 'invalid' });
  });
});

describe('central security engine', () => {
  it('authorizes only an in-root read and records the decision', async () => {
    const root = await tempDirectory();
    const auditPath = path.join(await tempDirectory(), 'audit.jsonl');
    const engine = new SecurityEngine({
      config: configFor(root),
      auditWriter: new FileAuditWriter(auditPath)
    });

    const result = await engine.authorize({
      principal: 'local-owner',
      capability: 'filesystem',
      action: 'read',
      operationId: 'read-1',
      resourcePath: path.join(root, 'readme.txt')
    });

    expect(result.decision).toMatchObject({ decision: 'allow' });
    expect(result.canonicalPath).toBe(path.join(await realpath(root), 'readme.txt'));
    expect(result.resourceFingerprint).toMatch(/^[a-f0-9]{64}$/);
    const auditText = await (await import('node:fs/promises')).readFile(auditPath, 'utf8');
    const auditRecord = JSON.parse(auditText.trim()) as Record<string, unknown>;
    expect(auditRecord).toMatchObject({ toolName: 'security-engine', action: 'read', decision: 'allow', outcome: 'success' });
    expect(auditText).not.toContain('local-owner');
    expect(auditText).not.toContain('read-1');
    expect(auditText).not.toContain(root);
  });

  it('requires an exact owner approval for a write and consumes it once', async () => {
    const root = await tempDirectory();
    const approvalChannel: TrustedApprovalChannel = {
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
    const auditPath = path.join(await tempDirectory(), 'approval-audit.jsonl');
    const engine = new SecurityEngine({
      config: configFor(root),
      approvalChannel,
      auditWriter: new FileAuditWriter(auditPath)
    });
    const request = {
      principal: 'local-owner',
      capability: 'filesystem' as const,
      action: 'write' as const,
      operationId: 'write-1',
      resourcePath: path.join(root, 'new.txt'),
      planHash: 'sha256:exact-plan'
    };

    const pending = await engine.authorize(request);
    expect(pending.decision).toMatchObject({ decision: 'require_approval' });

    const grant = await engine.requestApproval({
      operationId: request.operationId,
      action: request.action,
      resourceFingerprint: pending.resourceFingerprint,
      policyVersion: engine.policyVersion,
      planHash: request.planHash
    });
    expect(grant.approved).toBe(true);
    expect(await engine.requestApproval({
      operationId: request.operationId, action: request.action,
      resourceFingerprint: pending.resourceFingerprint, policyVersion: engine.policyVersion, planHash: request.planHash
    })).toMatchObject({ approved: false, code: 'INVALID_CONFIRMATION' });
    if (!grant.approved) return;

    const approved = await engine.authorize({ ...request, approvalId: grant.approvalId });
    expect(approved.decision).toMatchObject({ decision: 'allow' });

    const replay = await engine.authorize({ ...request, approvalId: grant.approvalId });
    expect(replay.decision).toMatchObject({ decision: 'require_approval' });
    const auditText = await (await import('node:fs/promises')).readFile(auditPath, 'utf8');
    const auditRecords = auditText.trim().split(/\r?\n/).map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(auditRecords.map((record) => [record.toolName, record.decision, record.outcome])).toEqual([
      ['security-engine', 'require_approval', 'approval_required'],
      ['approval-broker', 'allow', 'approval_granted'],
      ['security-engine', 'allow', 'success'],
      ['security-engine', 'require_approval', 'approval_required']
    ]);
    expect(auditText).not.toContain('local-owner');
    expect(auditText).not.toContain('write-1');
    expect(auditText).not.toContain(root);
    expect(auditText).not.toContain(pending.resourceFingerprint);
    expect(auditText).not.toContain(engine.policyVersion);
    expect(auditText).not.toContain(request.planHash);
  }, 30000);

  it('denies when the audit sink fails, even for an otherwise permitted read', async () => {
    const root = await tempDirectory();
    const engine = new SecurityEngine({
      config: configFor(root),
      auditWriter: { append: async () => { throw new Error('disk unavailable'); } }
    });

    const result = await engine.authorize({
      principal: 'local-owner',
      capability: 'filesystem',
      action: 'read',
      operationId: 'read-audit-fail',
      resourcePath: path.join(root, 'file.txt')
    });
    expect(result.decision).toMatchObject({ decision: 'deny', code: 'AUDIT_UNAVAILABLE' });
  });

  it('validates a named command but never executes it and still requires approval', async () => {
    const root = await tempDirectory();
    const engine = new SecurityEngine({
      config: configFor(root),
      auditWriter: new FileAuditWriter(path.join(await tempDirectory(), 'audit.jsonl'))
    });
    const result = await engine.authorize({
      principal: 'local-owner',
      capability: 'commands',
      action: 'execute',
      operationId: 'build-1',
      commandProfileId: 'build',
      commandArguments: { target: 'test' },
      workingDirectory: root
    });

    expect(result.decision).toMatchObject({ decision: 'require_approval' });
    expect(result.command).toMatchObject({ shell: false, executable: process.platform === 'win32' ? 'C:\\Program Files\\nodejs\\node.exe' : '/usr/bin/node', args: ['test'] });
  });
});

describe('concurrency limiter', () => {
  it('enforces the configured bound and makes lease release idempotent', () => {
    const limiter = new ConcurrencyLimiter(1);
    const lease = limiter.tryAcquire();
    expect(lease).not.toBeNull();
    expect(limiter.activeCount).toBe(1);
    expect(limiter.tryAcquire()).toBeNull();
    lease?.release();
    lease?.release();
    expect(limiter.activeCount).toBe(0);
    expect(limiter.tryAcquire()).not.toBeNull();
  });
});

describe('rate limiter', () => {
  it('refills tokens over time and rejects over-budget requests', () => {
    let now = 1000;
    const limiter = new TokenBucketRateLimiter(2, 1, () => now);
    expect(limiter.tryConsume(2)).toBe(true);
    expect(limiter.tryConsume()).toBe(false);
    now = 2000;
    expect(limiter.tryConsume()).toBe(true);
    now = 4000;
    expect(limiter.tryConsume(2)).toBe(true);
    expect(limiter.tryConsume(3)).toBe(false);
  });
});
describe('authorization input schema', () => {
  it('rejects unknown request fields instead of trusting client-supplied policy flags', async () => {
    const root = await tempDirectory();
    const engine = new SecurityEngine({
      config: configFor(root),
      auditWriter: new FileAuditWriter(path.join(await tempDirectory(), 'audit.jsonl'))
    });
    const result = await engine.authorize({
      principal: 'local-owner',
      capability: 'filesystem',
      action: 'read',
      operationId: 'spoofed-request',
      resourcePath: path.join(root, 'file.txt'),
      bypassPolicy: true,
      approvalVerified: true
    });
    expect(result.decision).toMatchObject({ decision: 'deny', code: 'INVALID_REQUEST' });
  });
});
