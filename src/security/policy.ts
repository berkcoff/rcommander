import {
  consumeVerifiedApprovalProof,
  type ApprovalScope,
  type VerifiedApprovalProof
} from './approval.js';
import type { Action, Capability, RCommanderConfig } from './config.js';

export interface PolicyRequest {
  principal: string;
  capability: Capability;
  action: Action;
  pathRuleId?: string;
  commandProfileId?: string;
  approvalProof?: VerifiedApprovalProof;
  approvalBinding?: ApprovalScope;
}

export type PolicyDecision =
  | { decision: 'allow'; profileId: string; policyVersion: string }
  | { decision: 'deny'; code: 'CONFIG_INVALID' | 'INVALID_REQUEST' | 'NO_MATCHING_PROFILE' | 'PROFILE_DISABLED' | 'ACTION_NOT_ALLOWED' | 'RESOURCE_NOT_ALLOWLISTED' | 'COMMAND_NOT_ALLOWLISTED' | 'COMMAND_INVALID' | 'SECRET_ACCESS_DISABLED' | 'AUDIT_UNAVAILABLE'; policyVersion: string }
  | { decision: 'require_approval'; code: 'APPROVAL_REQUIRED'; policyVersion: string };

const approvalRequiredActions = new Set<Action>([
  'create', 'write', 'move', 'delete', 'execute', 'terminate', 'interact', 'use-secret'
]);

export function evaluatePolicy(
  config: RCommanderConfig | null,
  policyVersion: string,
  request: PolicyRequest
): PolicyDecision {
  const proofValid = consumeVerifiedApprovalProof(request.approvalProof, request.approvalBinding);
  if (!config) return { decision: 'deny', code: 'CONFIG_INVALID', policyVersion };

  const profile = config.policy.profiles.find((candidate) =>
    candidate.capability === request.capability &&
    candidate.principals.includes(request.principal)
  );

  if (!profile) return { decision: 'deny', code: 'NO_MATCHING_PROFILE', policyVersion };
  if (!profile.enabled) return { decision: 'deny', code: 'PROFILE_DISABLED', policyVersion };
  if (!profile.actions.includes(request.action)) {
    return { decision: 'deny', code: 'ACTION_NOT_ALLOWED', policyVersion };
  }

  if (request.capability === 'filesystem') {
    if (!request.pathRuleId || !profile.pathRuleIds.includes(request.pathRuleId)) {
      return { decision: 'deny', code: 'RESOURCE_NOT_ALLOWLISTED', policyVersion };
    }
  }

  if (request.capability === 'commands') {
    if (!request.commandProfileId || !profile.commandProfileIds.includes(request.commandProfileId)) {
      return { decision: 'deny', code: 'COMMAND_NOT_ALLOWLISTED', policyVersion };
    }
  }

  if (request.capability === 'secrets' || request.action === 'use-secret') {
    return { decision: 'deny', code: 'SECRET_ACCESS_DISABLED', policyVersion };
  }

  if (approvalRequiredActions.has(request.action) && !proofValid) {
    return { decision: 'require_approval', code: 'APPROVAL_REQUIRED', policyVersion };
  }

  return { decision: 'allow', profileId: profile.id, policyVersion };
}
