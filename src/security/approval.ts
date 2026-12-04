import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

export interface ApprovalScope {
  operationId: string;
  action: string;
  resourceFingerprint: string;
  policyVersion: string;
  planHash: string;
}

export interface ApprovalChallenge extends ApprovalScope {
  challengeId: string;
  expiresAt: number;
}

export interface TrustedApprovalResponse {
  challengeId: string;
  approved: boolean;
  userPresenceVerified: boolean;
  operationId: string;
  action: string;
  resourceFingerprint: string;
  policyVersion: string;
  planHash: string;
}

export interface TrustedApprovalChannel {
  /** Must obtain owner confirmation outside MCP arguments/model-generated text. */
  confirm(challenge: Readonly<ApprovalChallenge>): Promise<TrustedApprovalResponse | null>;
}

const verifiedApprovalBrand: unique symbol = Symbol('VerifiedApprovalProof');
const verifiedProofs = new WeakMap<object, ApprovalScope>();

export interface VerifiedApprovalProof {
  readonly [verifiedApprovalBrand]: true;
}

function createVerifiedProof(scope: ApprovalScope): VerifiedApprovalProof {
  const proof = Object.freeze({}) as VerifiedApprovalProof;
  verifiedProofs.set(proof, { ...scope });
  return proof;
}

export function consumeVerifiedApprovalProof(value: unknown, expected: ApprovalScope | undefined): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const scope = verifiedProofs.get(value);
  if (!scope) return false;
  verifiedProofs.delete(value);
  if (!expected) return false;

  const keys: Array<keyof ApprovalScope> = [
    'operationId', 'action', 'resourceFingerprint', 'policyVersion', 'planHash'
  ];
  return keys.every((key) => scope[key] === expected[key]);
}

export class DenyingApprovalChannel implements TrustedApprovalChannel {
  async confirm(): Promise<null> {
    return null;
  }
}

interface StoredGrant {
  scope: ApprovalScope;
  monotonicDeadline: number;
}

export type ApprovalResult =
  | { approved: true; approvalId: string; expiresAt: number }
  | { approved: false; code: 'NO_TRUSTED_CHANNEL' | 'OWNER_DENIED' | 'INVALID_CONFIRMATION' };

export class ApprovalBroker {
  private readonly grants = new Map<string, StoredGrant>();

  constructor(
    private readonly channel: TrustedApprovalChannel = new DenyingApprovalChannel(),
    private readonly ttlMs = 60_000,
    private readonly monotonicClock: () => number = () => performance.now(),
    private readonly wallClock: () => number = Date.now
  ) {
    if (!Number.isInteger(ttlMs) || ttlMs < 1 || ttlMs > 300_000) {
      throw new RangeError('Approval TTL must be between 1 ms and 300000 ms.');
    }
  }

  async request(scope: ApprovalScope): Promise<ApprovalResult> {
    if (!scope.operationId || !scope.action || !scope.resourceFingerprint || !scope.policyVersion || !scope.planHash) {
      return { approved: false, code: 'INVALID_CONFIRMATION' };
    }

    const monotonicDeadline = this.monotonicClock() + this.ttlMs;
    const challenge: ApprovalChallenge = {
      ...scope,
      challengeId: randomUUID(),
      expiresAt: this.wallClock() + this.ttlMs
    };

    let response: TrustedApprovalResponse | null;
    try {
      response = await this.channel.confirm(Object.freeze(challenge));
    } catch {
      return { approved: false, code: 'NO_TRUSTED_CHANNEL' };
    }
    if (!response) return { approved: false, code: 'NO_TRUSTED_CHANNEL' };
    if (!response.approved) return { approved: false, code: 'OWNER_DENIED' };

    const exactMatch =
      this.monotonicClock() < monotonicDeadline &&
      response.userPresenceVerified === true &&
      response.challengeId === challenge.challengeId &&
      response.operationId === scope.operationId &&
      response.action === scope.action &&
      response.resourceFingerprint === scope.resourceFingerprint &&
      response.policyVersion === scope.policyVersion &&
      response.planHash === scope.planHash;

    if (!exactMatch) return { approved: false, code: 'INVALID_CONFIRMATION' };

    const approvalId = randomUUID();
    this.grants.set(approvalId, { scope: { ...scope }, monotonicDeadline });
    return { approved: true, approvalId, expiresAt: challenge.expiresAt };
  }

  consume(approvalId: string, expected: ApprovalScope): VerifiedApprovalProof | null {
    const grant = this.grants.get(approvalId);
    if (!grant || this.monotonicClock() >= grant.monotonicDeadline) {
      this.grants.delete(approvalId);
      return null;
    }

    const keys: Array<keyof ApprovalScope> = [
      'operationId', 'action', 'resourceFingerprint', 'policyVersion', 'planHash'
    ];
    const matches = keys.every((key) => grant.scope[key] === expected[key]);

    this.grants.delete(approvalId);
    return matches ? createVerifiedProof(grant.scope) : null;
  }

  revokeAll(): void {
    this.grants.clear();
  }
}
