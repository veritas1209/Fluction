export const CREDIT_POLICY_VERSION = 'fluction-credits-v1' as const;
export const CREDIT_SCHEMA_VERSION = 1 as const;

export const ORDINARY_DAILY_CREDITS = 1_000;
export const PRO_DAILY_CREDITS = 3_000;
export const PRO_PERIOD_CREDITS = 50_000;

export type CreditBucket = 'ordinary' | 'pro' | 'compensation';
export type CreditMembershipTier = 'ordinary' | 'pro';
export type CreditMembershipState = 'ordinary' | 'active-pro' | 'expired-pro';
export type CreditGenerationProfile = 'turbo' | 'base-dev';
export type CreditQuality = 'low' | 'medium' | 'high';

export interface CreditPriceLine {
  code:
    | 'PROFILE_TURBO'
    | 'PROFILE_BASE_DEV'
    | 'EXTRA_STEPS'
    | 'HIGH_RESOLUTION'
    | 'REFERENCE_IMAGE'
    | 'LONG_PROMPT';
  credits: number;
  quantity?: number;
}

export interface CreditRequestSnapshot {
  profile: CreditGenerationProfile;
  steps: number;
  quality: CreditQuality;
  hasReferenceImage: boolean;
  promptCodePoints: number;
}

export interface CreditQuote {
  policyVersion: typeof CREDIT_POLICY_VERSION;
  totalCredits: number;
  lines: CreditPriceLine[];
  request: CreditRequestSnapshot;
  requiresActivePro: boolean;
}

export interface QuoteGenerationCreditsInput {
  profile: CreditGenerationProfile;
  steps: number;
  quality: CreditQuality;
  hasReferenceImage: boolean;
  prompt: string;
}

export interface CreditBucketBalances {
  ordinary: number;
  pro: number;
  compensation: number;
}

export type CreditDebitAllocation = CreditBucketBalances;

export interface CreditMembershipView {
  tier: CreditMembershipTier;
  state: CreditMembershipState;
  active: boolean;
  periodId: string | null;
  startedAt: string | null;
  expiresAt: string | null;
}

export interface CreditAccountView {
  policyVersion: typeof CREDIT_POLICY_VERSION;
  balances: CreditBucketBalances & {
    available: number;
    reserved: number;
  };
  ordinary: {
    expiresAt: string | null;
    nextGrantAt: string;
    dailyGrant: typeof ORDINARY_DAILY_CREDITS;
  };
  pro: {
    dailyGrant: typeof PRO_DAILY_CREDITS;
    periodGrant: typeof PRO_PERIOD_CREDITS;
  };
  membership: CreditMembershipView;
  isAdmin: boolean;
  canUseAdvanced: boolean;
}

export type CreditReservationState =
  | 'prepared'
  | 'reserved'
  | 'committed'
  | 'reversing'
  | 'released'
  | 'refunded';

export interface CreditReservationResult {
  operationId: string;
  state: CreditReservationState;
  quote: CreditQuote;
  debited: CreditDebitAllocation;
  adminExempt: boolean;
  jobId: string | null;
  account: CreditAccountView;
}

export interface ReserveGenerationCreditsInput {
  userId: string;
  operationId: string;
  quote: CreditQuote;
  now?: Date;
}

export interface CreditOperationResult {
  operationId: string;
  state: CreditReservationState;
  changed: boolean;
}

export type CreditMembershipAction = 'activate' | 'renew' | 'rejoin';

export interface ChangeCreditMembershipInput {
  userId: string;
  operationId: string;
  actorId?: string;
  action: CreditMembershipAction;
  now?: Date;
}

export interface ChangeCreditMembershipResult {
  operationId: string;
  action: CreditMembershipAction | 'revoke';
  changed: boolean;
  account: CreditAccountView;
}

export interface RevokeCreditMembershipInput {
  userId: string;
  operationId: string;
  actorId?: string;
  now?: Date;
  reason?: string;
}

export type RecoverableJobState =
  | 'queued'
  | 'running'
  | 'done'
  | 'delivered'
  | 'artifact-failed'
  | 'failed'
  | 'cancelled'
  | 'missing';

export interface ReconcileCreditReservationsInput {
  userId?: string;
  limit?: number;
  now?: Date;
  getJobState: (jobId: string) => Promise<RecoverableJobState>;
}

export interface ReconcileCreditReservationsResult {
  inspected: number;
  recoveredMutations: number;
  committed: number;
  released: number;
  refunded: number;
  unchanged: number;
}

export class CreditDomainError extends Error {
  constructor(
    readonly code:
      | 'INVALID_QUOTE'
      | 'INVALID_OPERATION_ID'
      | 'USER_NOT_FOUND'
      | 'INSUFFICIENT_CREDITS'
      | 'PRO_REQUIRED'
      | 'OPERATION_CONFLICT'
      | 'INVALID_OPERATION_STATE'
      | 'JOB_ID_CONFLICT',
    message: string
  ) {
    super(message);
    this.name = 'CreditDomainError';
  }
}

function promptLength(value: string): number {
  return Array.from(value.trim()).length;
}

export function isAdvancedCreditRequest(
  request: Pick<CreditRequestSnapshot, 'profile'>
): boolean {
  return request.profile === 'base-dev';
}

export function quoteGenerationCredits(input: QuoteGenerationCreditsInput): CreditQuote {
  const promptCodePoints = promptLength(input.prompt);
  if (promptCodePoints > 2_000) {
    throw new RangeError('Prompt must contain at most 2000 trimmed Unicode code points');
  }
  if (!Number.isSafeInteger(input.steps)) throw new RangeError('Steps must be an integer');

  const lines: CreditPriceLine[] = [];
  if (input.profile === 'turbo') {
    // The engine resolver enforces 8 for FLUX2 and 16 for FLUX3. Historic
    // operations from either engine remain valid across an operator rollback.
    if (input.steps !== 8 && input.steps !== 16) throw new RangeError('FAST requires its engine-specific fixed step count');
    lines.push({ code: 'PROFILE_TURBO', credits: 100 });
  } else if (input.profile === 'base-dev') {
    if (input.steps < 10 || input.steps > 40) {
      throw new RangeError('Base-dev steps must be between 10 and 40');
    }
    lines.push({ code: 'PROFILE_BASE_DEV', credits: 150 });
    if (input.steps > 28) {
      const quantity = input.steps - 28;
      lines.push({ code: 'EXTRA_STEPS', credits: quantity * 10, quantity });
    }
  } else {
    throw new RangeError('Unsupported generation profile');
  }

  if (input.quality === 'high') {
    lines.push({ code: 'HIGH_RESOLUTION', credits: 30 });
  } else if (input.quality !== 'low' && input.quality !== 'medium') {
    throw new RangeError('Unsupported quality');
  }
  if (input.hasReferenceImage) lines.push({ code: 'REFERENCE_IMAGE', credits: 30 });
  if (promptCodePoints >= 1_000) lines.push({ code: 'LONG_PROMPT', credits: 20 });

  const request: CreditRequestSnapshot = {
    profile: input.profile,
    steps: input.steps,
    quality: input.quality,
    hasReferenceImage: input.hasReferenceImage,
    promptCodePoints,
  };
  return {
    policyVersion: CREDIT_POLICY_VERSION,
    totalCredits: lines.reduce((sum, line) => sum + line.credits, 0),
    lines,
    request,
    requiresActivePro: isAdvancedCreditRequest(request),
  };
}

export function isCreditQuote(value: unknown): value is CreditQuote {
  if (!value || typeof value !== 'object') return false;
  const quote = value as Partial<CreditQuote>;
  return quote.policyVersion === CREDIT_POLICY_VERSION
    && Number.isSafeInteger(quote.totalCredits)
    && (quote.totalCredits ?? -1) >= 0
    && Array.isArray(quote.lines)
    && !!quote.request
    && typeof quote.requiresActivePro === 'boolean';
}
