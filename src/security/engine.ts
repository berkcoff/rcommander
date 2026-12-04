import { createHash, createHmac, randomBytes } from 'node:crypto';
import path from 'node:path';
import * as z from 'zod/v4';
import { performance } from 'node:perf_hooks';
import { ApprovalBroker, type ApprovalScope, type TrustedApprovalChannel } from './approval.js';
import { FileAuditWriter, type AuditEventInput, type AuditWriter } from './audit.js';
import { ActionSchema, CapabilitySchema, ZoneConfigSchema, type Action, type Capability, type PathOperation, type ZoneConfig } from './config.js';
import { validateCommandInvocation } from './command-guard.js';
import { authorizePath } from './path-guard.js';
import { evaluatePolicy, type PolicyDecision } from './policy.js';

export interface SecurityRequest {
  principal: string;
  capability: Capability;
  action: Action;
  operationId: string;
  resourcePath?: string | undefined;
  commandProfileId?: string | undefined;
  commandArguments?: Record<string, unknown> | undefined;
  workingDirectory?: string | undefined;
  approvalId?: string | undefined;
  planHash?: string | undefined;
}

const SecurityRequestSchema = z.object({
  principal: z.string().min(1).max(128),
  capability: CapabilitySchema,
  action: ActionSchema,
  operationId: z.string().min(1).max(128),
  resourcePath: z.string().min(1).max(32767).optional(),
  commandProfileId: z.string().min(1).max(64).optional(),
  commandArguments: z.record(z.string().max(128), z.unknown()).optional(),
  workingDirectory: z.string().min(1).max(32767).optional(),
  approvalId: z.string().min(1).max(128).optional(),
  planHash: z.string().min(1).max(128).optional()
}).strict();

const ApprovalScopeSchema = z.object({
  operationId: z.string().min(1).max(128),
  action: z.string().min(1).max(64),
  resourceFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  policyVersion: z.string().min(1).max(64),
  planHash: z.string().min(1).max(128)
}).strict();

export interface SecurityAuthorization {
  decision: PolicyDecision;
  resourceFingerprint: string;
  canonicalPath?: string;
  command?: {
    executable: string;
    workingDirectory: string;
    args: string[];
    shell: false;
    timeoutMs: number;
    maxOutputBytes: number;
  };
}

export interface SecurityEngineOptions {
  config: ZoneConfig | null;
  approvalBroker?: ApprovalBroker;
  approvalChannel?: TrustedApprovalChannel;
  auditWriter?: AuditWriter;
}

const pathOperations = new Set<Action>(['list', 'search', 'read', 'create', 'write', 'move', 'delete']);
const approvalActions = new Set<Action>(['create', 'write', 'move', 'delete', 'execute', 'terminate', 'interact']);

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
  }
  return value;
}

function deny(
  code: 'CONFIG_INVALID' | 'INVALID_REQUEST' | 'RESOURCE_NOT_ALLOWLISTED' | 'COMMAND_NOT_ALLOWLISTED' | 'COMMAND_INVALID',
  policyVersion: string
): PolicyDecision {
  return { decision: 'deny', code, policyVersion };
}

export class SecurityEngine {
  readonly policyVersion: string;
  private readonly pendingApprovals = new Map<string, { scope: ApprovalScope; expiresAt: number; principal: string }>();
  private readonly config: ZoneConfig | null;
  private readonly broker: ApprovalBroker;
  private readonly audit: AuditWriter;
  private readonly fingerprintKey = randomBytes(32);

  constructor(options: SecurityEngineOptions) {
    const parsedConfig = options.config ? ZoneConfigSchema.safeParse(options.config) : null;
    this.config = parsedConfig?.success ? deepFreeze(parsedConfig.data) : null;
    this.policyVersion = this.config
      ? createHash('sha256').update(JSON.stringify(this.config)).digest('hex').slice(0, 24)
      : 'invalid-config';
    this.broker = options.approvalBroker ?? new ApprovalBroker(options.approvalChannel);
    const auditDirectory = this.config?.audit.directory ?? './logs';
    this.audit = options.auditWriter ?? new FileAuditWriter(path.join(auditDirectory, 'security-audit.jsonl'));
  }

  private fingerprint(value: string): string {
    return createHmac('sha256', this.fingerprintKey).update(value.toLowerCase()).digest('hex');
  }

  private approvalKey(scope: ApprovalScope): string {
    return JSON.stringify([scope.operationId, scope.action, scope.resourceFingerprint, scope.policyVersion, scope.planHash]);
  }

  async authorize(input: unknown): Promise<SecurityAuthorization> {
    const parsedRequest = SecurityRequestSchema.safeParse(input);
    if (!parsedRequest.success) {
      const invalidRequest: SecurityRequest = {
        principal: 'untrusted-input',
        capability: 'filesystem',
        action: 'read',
        operationId: 'invalid-request'
      };
      return this.finish(invalidRequest, deny('INVALID_REQUEST', this.policyVersion), 'unresolved');
    }
    const request = parsedRequest.data;
    const config = this.config;
    const policyVersion = this.policyVersion;
    let resourceFingerprint = 'unresolved';
    let canonicalPath: string | undefined;
    let command: SecurityAuthorization['command'];

    if (!config) {
      return this.finish(request, deny('CONFIG_INVALID', policyVersion), resourceFingerprint);
    }

    let pathRuleId: string | undefined;
    if (request.capability === 'filesystem') {
      if (!request.resourcePath || !pathOperations.has(request.action)) {
        return this.finish(request, deny('RESOURCE_NOT_ALLOWLISTED', policyVersion), resourceFingerprint);
      }

      const profile = config.policy.profiles.find((item) =>
        item.capability === 'filesystem' && item.principals.includes(request.principal)
      );
      const operation = request.action as PathOperation;
      const rules = config.policy.pathRules.filter((rule) =>
        profile?.pathRuleIds.includes(rule.id) && rule.operations.includes(operation)
      );

      let authorized = false;
      for (const rule of rules) {
        const result = await authorizePath(rule, operation, request.resourcePath);
        if (result.allowed) {
          pathRuleId = result.ruleId;
          canonicalPath = result.canonicalPath;
          resourceFingerprint = this.fingerprint(result.canonicalPath);
          authorized = true;
          break;
        }
      }
      if (!authorized) {
        return this.finish(request, deny('RESOURCE_NOT_ALLOWLISTED', policyVersion), this.fingerprint(request.resourcePath));
      }
    }

    if (request.capability === 'commands') {
      if (!request.commandProfileId) {
        return this.finish(request, deny('COMMAND_NOT_ALLOWLISTED', policyVersion), resourceFingerprint);
      }
      const profile = config.policy.commandProfiles.find((item) => item.id === request.commandProfileId);
      if (!profile || !request.workingDirectory || !request.commandArguments) {
        return this.finish(request, deny('COMMAND_INVALID', policyVersion), resourceFingerprint);
      }
      const validated = validateCommandInvocation(profile, request.commandArguments, request.workingDirectory);
      if (!validated.valid) {
        return this.finish(request, deny('COMMAND_INVALID', policyVersion), resourceFingerprint);
      }
      command = {
        executable: validated.executable,
        workingDirectory: validated.workingDirectory,
        args: validated.args,
        shell: false,
        timeoutMs: validated.timeoutMs,
        maxOutputBytes: validated.maxOutputBytes
      };
      resourceFingerprint = this.fingerprint(profile.executable);
    }

    let approvalProof;
    let approvalBinding: ApprovalScope | undefined;
    if (request.approvalId && request.planHash) {
      approvalBinding = {
        operationId: request.operationId,
        action: request.action,
        resourceFingerprint,
        policyVersion,
        planHash: request.planHash
      };
      approvalProof = this.broker.consume(request.approvalId, approvalBinding) ?? undefined;
    }

    const decision = evaluatePolicy(config, policyVersion, {
      principal: request.principal,
      capability: request.capability,
      action: request.action,
      ...(pathRuleId ? { pathRuleId } : {}),
      ...(request.commandProfileId ? { commandProfileId: request.commandProfileId } : {}),
      ...(approvalProof && approvalBinding ? { approvalProof, approvalBinding } : {})
    });

    const result = await this.finish(request, decision, resourceFingerprint, canonicalPath, command);
    if (result.decision.decision === 'require_approval' && request.planHash) {
      const now = performance.now();
      for (const [key, pending] of this.pendingApprovals) {
        if (now >= pending.expiresAt) this.pendingApprovals.delete(key);
      }
      if (this.pendingApprovals.size >= 1000) this.pendingApprovals.clear();
      const scope: ApprovalScope = {
        operationId: request.operationId,
        action: request.action,
        resourceFingerprint,
        policyVersion,
        planHash: request.planHash
      };
      this.pendingApprovals.set(this.approvalKey(scope), { scope, expiresAt: now + 30_000, principal: request.principal });
    }
    return result;
  }

  async requestApproval(input: unknown): Promise<Awaited<ReturnType<ApprovalBroker['request']>>> {
    const parsed = ApprovalScopeSchema.safeParse(input);
    if (!parsed.success) return { approved: false, code: 'INVALID_CONFIRMATION' };
    const scope = parsed.data;
    if (
      scope.policyVersion !== this.policyVersion ||
      !approvalActions.has(scope.action as Action)
    ) {
      return { approved: false, code: 'INVALID_CONFIRMATION' };
    }
    const key = this.approvalKey(scope);
    const pending = this.pendingApprovals.get(key);
    if (!pending || performance.now() >= pending.expiresAt) {
      this.pendingApprovals.delete(key);
      return { approved: false, code: 'INVALID_CONFIRMATION' };
    }
    this.pendingApprovals.delete(key);
    const result = await this.broker.request(pending.scope);
    try {
      await this.audit.append({
        operationId: scope.operationId,
        principal: pending.principal,
        toolName: 'approval-broker',
        action: scope.action,
        decision: result.approved ? 'allow' : 'deny',
        policyVersion: this.policyVersion,
        resultCode: result.approved ? 'APPROVAL_GRANTED' : result.code,
        resourceFingerprint: scope.resourceFingerprint
      });
    } catch {
      this.broker.revokeAll();
      return { approved: false, code: 'NO_TRUSTED_CHANNEL' };
    }
    return result;
  }

  revokeApprovals(): void {
    this.broker.revokeAll();
    this.pendingApprovals.clear();
  }

  private async finish(
    request: SecurityRequest,
    decision: PolicyDecision,
    resourceFingerprint: string,
    canonicalPath?: string,
    command?: SecurityAuthorization['command']
  ): Promise<SecurityAuthorization> {
    const event: AuditEventInput = {
      operationId: request.operationId,
      principal: request.principal,
      toolName: 'security-engine',
      action: request.action,
      decision: decision.decision,
      policyVersion: this.policyVersion,
      resultCode: decision.decision === 'allow' ? 'AUTHORIZED' : decision.code,
      resourceFingerprint
    };

    try {
      await this.audit.append(event);
    } catch {
      return {
        decision: { decision: 'deny', code: 'AUDIT_UNAVAILABLE', policyVersion: this.policyVersion },
        resourceFingerprint
      };
    }

    return {
      decision,
      resourceFingerprint,
      ...(decision.decision !== 'deny' && canonicalPath ? { canonicalPath } : {}),
      ...(decision.decision !== 'deny' && command ? { command } : {})
    };
  }
}
