import { createHash } from 'crypto';
import mongoose from 'mongoose';
import User from '@/models/User';
import CreditWallet from '@/models/CreditWallet';
import CreditOperation from '@/models/CreditOperation';
import {
  ChangeCreditMembershipInput,
  ChangeCreditMembershipResult,
  CREDIT_POLICY_VERSION,
  CREDIT_SCHEMA_VERSION,
  CreditAccountView,
  CreditBucketBalances,
  CreditDebitAllocation,
  CreditDomainError,
  CreditOperationResult,
  CreditQuote,
  CreditReservationResult,
  CreditReservationState,
  isCreditQuote,
  ORDINARY_DAILY_CREDITS,
  PRO_DAILY_CREDITS,
  PRO_PERIOD_CREDITS,
  quoteGenerationCredits,
  ReconcileCreditReservationsInput,
  ReconcileCreditReservationsResult,
  ReserveGenerationCreditsInput,
  RevokeCreditMembershipInput,
} from '@/lib/credits';

const KST_OFFSET_MS = 9 * 60 * 60 * 1_000;
const DAY_MS = 24 * 60 * 60 * 1_000;
const MAX_CAS_ATTEMPTS = 24;
const OPERATION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9:_-]{0,199}$/;

interface CreditEngineTestHooks {
  afterOperationPlan?: (context: { operationId: string; phase: MutationPhase }) => Promise<void> | void;
  afterWalletCas?: (context: { operationId: string; phase: MutationPhase }) => Promise<void> | void;
}

let testHooks: CreditEngineTestHooks = {};

export function setCreditEngineTestHooksForTests(hooks: CreditEngineTestHooks): void {
  if (process.env.CREDITS_ENABLE_TEST_HOOKS !== '1') {
    throw new Error('Credit engine test hooks are disabled');
  }
  testHooks = hooks;
}

type MutationPhase = 'accrual' | 'reserve' | 'reverse' | 'membership' | 'revoke';
type StoredOperationState = CreditReservationState | 'applied';

interface WalletMutationMarker {
  operationId: string;
  phase: MutationPhase;
  walletVersion: number;
}

export interface CreditWalletState {
  userId: mongoose.Types.ObjectId;
  schemaVersion: number;
  ordinaryBalance: number;
  ordinaryExpiresAt: Date | null;
  proBalance: number;
  compensationBalance: number;
  walletVersion: number;
  lastOrdinaryGrantKstDay: string | null;
  lastProGrantKstDay: string | null;
  membershipPeriodId: string | null;
  membershipStartedAt: Date | null;
  membershipExpiresAt: Date | null;
  membershipUpdatedAt: Date | null;
  membershipLastOperationId: string | null;
  lastMutation: WalletMutationMarker | null;
}

interface StoredOperation {
  operationId: string;
  userId: mongoose.Types.ObjectId;
  kind: 'generation' | 'accrual' | 'membership' | 'revoke';
  state: StoredOperationState;
  requestHash: string;
  effectiveAt: Date;
  reversalEffectiveAt: Date | null;
  quote: CreditQuote | null;
  amount: number;
  allocation: CreditDebitAllocation;
  adminExempt: boolean;
  membershipPredecessorOperationId: string | null;
  jobId: string | null;
  originalOrdinaryExpiresAt: Date | null;
  mutationPhase: MutationPhase | null;
  expectedWalletVersion: number | null;
  appliedWalletVersion: number | null;
  reserveWalletVersion: number | null;
  reverseWalletVersion: number | null;
  walletBefore: Record<string, unknown> | null;
  walletAfter: Record<string, unknown> | null;
  reversalTarget: 'released' | 'refunded' | null;
  membershipAction: 'activate' | 'renew' | 'rejoin' | null;
}

interface AccrualPlan {
  wallet: CreditWalletState;
  ordinaryGrant: number;
  proGrant: number;
  changed: boolean;
}

function asDate(value: unknown): Date | null {
  return value ? new Date(value as string | number | Date) : null;
}

function walletFrom(value: Record<string, unknown>): CreditWalletState {
  const marker = value.lastMutation as Record<string, unknown> | null | undefined;
  return {
    userId: new mongoose.Types.ObjectId(String(value.userId)),
    schemaVersion: Number(value.schemaVersion ?? CREDIT_SCHEMA_VERSION),
    ordinaryBalance: Number(value.ordinaryBalance ?? 0),
    ordinaryExpiresAt: asDate(value.ordinaryExpiresAt),
    proBalance: Number(value.proBalance ?? 0),
    compensationBalance: Number(value.compensationBalance ?? 0),
    walletVersion: Number(value.walletVersion ?? 0),
    lastOrdinaryGrantKstDay: typeof value.lastOrdinaryGrantKstDay === 'string'
      ? value.lastOrdinaryGrantKstDay : null,
    lastProGrantKstDay: typeof value.lastProGrantKstDay === 'string'
      ? value.lastProGrantKstDay : null,
    membershipPeriodId: typeof value.membershipPeriodId === 'string'
      ? value.membershipPeriodId : null,
    membershipStartedAt: asDate(value.membershipStartedAt),
    membershipExpiresAt: asDate(value.membershipExpiresAt),
    membershipUpdatedAt: asDate(value.membershipUpdatedAt),
    membershipLastOperationId: typeof value.membershipLastOperationId === 'string'
      ? value.membershipLastOperationId : null,
    lastMutation: marker && typeof marker.operationId === 'string'
      ? {
          operationId: marker.operationId,
          phase: marker.phase as MutationPhase,
          walletVersion: Number(marker.walletVersion),
        }
      : null,
  };
}

function walletSet(wallet: CreditWalletState): Record<string, unknown> {
  return {
    schemaVersion: CREDIT_SCHEMA_VERSION,
    ordinaryBalance: wallet.ordinaryBalance,
    ordinaryExpiresAt: wallet.ordinaryExpiresAt,
    proBalance: wallet.proBalance,
    compensationBalance: wallet.compensationBalance,
    walletVersion: wallet.walletVersion,
    lastOrdinaryGrantKstDay: wallet.lastOrdinaryGrantKstDay,
    lastProGrantKstDay: wallet.lastProGrantKstDay,
    membershipPeriodId: wallet.membershipPeriodId,
    membershipStartedAt: wallet.membershipStartedAt,
    membershipExpiresAt: wallet.membershipExpiresAt,
    membershipUpdatedAt: wallet.membershipUpdatedAt,
    membershipLastOperationId: wallet.membershipLastOperationId,
    lastMutation: wallet.lastMutation,
  };
}

function operationFrom(value: Record<string, unknown>): StoredOperation {
  const allocation = (value.allocation ?? {}) as Partial<CreditDebitAllocation>;
  return {
    operationId: String(value.operationId),
    userId: new mongoose.Types.ObjectId(String(value.userId)),
    kind: value.kind as StoredOperation['kind'],
    state: value.state as StoredOperationState,
    requestHash: String(value.requestHash),
    effectiveAt: new Date(value.effectiveAt as string | number | Date),
    reversalEffectiveAt: asDate(value.reversalEffectiveAt),
    quote: (value.quote ?? null) as CreditQuote | null,
    amount: Number(value.amount ?? 0),
    allocation: {
      ordinary: Number(allocation.ordinary ?? 0),
      pro: Number(allocation.pro ?? 0),
      compensation: Number(allocation.compensation ?? 0),
    },
    adminExempt: value.adminExempt === true,
    membershipPredecessorOperationId:
      typeof value.membershipPredecessorOperationId === 'string'
        ? value.membershipPredecessorOperationId : null,
    jobId: typeof value.jobId === 'string' ? value.jobId : null,
    originalOrdinaryExpiresAt: asDate(value.originalOrdinaryExpiresAt),
    mutationPhase: (value.mutationPhase ?? null) as MutationPhase | null,
    expectedWalletVersion: value.expectedWalletVersion == null
      ? null : Number(value.expectedWalletVersion),
    appliedWalletVersion: value.appliedWalletVersion == null
      ? null : Number(value.appliedWalletVersion),
    reserveWalletVersion: value.reserveWalletVersion == null
      ? null : Number(value.reserveWalletVersion),
    reverseWalletVersion: value.reverseWalletVersion == null
      ? null : Number(value.reverseWalletVersion),
    walletBefore: (value.walletBefore ?? null) as Record<string, unknown> | null,
    walletAfter: (value.walletAfter ?? null) as Record<string, unknown> | null,
    reversalTarget: (value.reversalTarget ?? null) as 'released' | 'refunded' | null,
    membershipAction: (value.membershipAction ?? null) as StoredOperation['membershipAction'],
  };
}

function cloneWallet(wallet: CreditWalletState): CreditWalletState {
  return {
    ...wallet,
    userId: wallet.userId,
    ordinaryExpiresAt: asDate(wallet.ordinaryExpiresAt),
    membershipStartedAt: asDate(wallet.membershipStartedAt),
    membershipExpiresAt: asDate(wallet.membershipExpiresAt),
    membershipUpdatedAt: asDate(wallet.membershipUpdatedAt),
    lastMutation: wallet.lastMutation ? { ...wallet.lastMutation } : null,
  };
}

function safeAdd(left: number, right: number): number {
  const result = left + right;
  if (!Number.isSafeInteger(result) || result < 0) throw new Error('Credit balance overflow');
  return result;
}

function isStaleMembershipCommand(
  wallet: CreditWalletState,
  predecessorOperationId: string | null
): boolean {
  return wallet.membershipLastOperationId !== predecessorOperationId;
}

export function getKstDay(date: Date): string {
  return new Date(date.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

function kstDayIndex(date: Date): number {
  return Math.floor((date.getTime() + KST_OFFSET_MS) / DAY_MS);
}

function kstDayFromIndex(index: number): string {
  return new Date(index * DAY_MS).toISOString().slice(0, 10);
}

export function getNextCreditKstMidnight(from: Date): Date {
  const nextIndex = kstDayIndex(from) + 1;
  return new Date(nextIndex * DAY_MS - KST_OFFSET_MS);
}

export function addKstCalendarMonth(from: Date): Date {
  const local = new Date(from.getTime() + KST_OFFSET_MS);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  const day = local.getUTCDate();
  const targetMonthStart = new Date(Date.UTC(year, month + 1, 1));
  const targetYear = targetMonthStart.getUTCFullYear();
  const targetMonth = targetMonthStart.getUTCMonth();
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const targetLocal = Date.UTC(
    targetYear,
    targetMonth,
    Math.min(day, lastDay),
    local.getUTCHours(),
    local.getUTCMinutes(),
    local.getUTCSeconds(),
    local.getUTCMilliseconds()
  );
  return new Date(targetLocal - KST_OFFSET_MS);
}

function isMembershipActive(wallet: CreditWalletState, now: Date): boolean {
  return !!wallet.membershipStartedAt
    && !!wallet.membershipExpiresAt
    && wallet.membershipStartedAt.getTime() <= now.getTime()
    && wallet.membershipExpiresAt.getTime() > now.getTime();
}

export function planCreditAccrual(walletInput: CreditWalletState, now: Date): AccrualPlan {
  const wallet = cloneWallet(walletInput);
  const today = getKstDay(now);
  let ordinaryGrant = 0;
  let proGrant = 0;
  let changed = false;

  if (wallet.ordinaryExpiresAt && wallet.ordinaryExpiresAt.getTime() <= now.getTime()) {
    if (wallet.ordinaryBalance !== 0 || wallet.ordinaryExpiresAt !== null) changed = true;
    wallet.ordinaryBalance = 0;
    wallet.ordinaryExpiresAt = null;
  }

  if (wallet.membershipStartedAt && wallet.membershipExpiresAt) {
    const first = wallet.lastProGrantKstDay
      ? kstDayIndex(new Date(`${wallet.lastProGrantKstDay}T00:00:00.000Z`)) + 1
      : kstDayIndex(wallet.membershipStartedAt);
    const finalEligible = Math.min(
      kstDayIndex(now),
      kstDayIndex(new Date(wallet.membershipExpiresAt.getTime() - 1))
    );
    const days = Math.max(0, finalEligible - first + 1);
    if (days > 0) {
      proGrant = days * PRO_DAILY_CREDITS;
      wallet.proBalance = safeAdd(wallet.proBalance, proGrant);
      wallet.lastProGrantKstDay = kstDayFromIndex(finalEligible);
      changed = true;
    }
  }

  const ordinaryDayEligible = !wallet.lastOrdinaryGrantKstDay
    || wallet.lastOrdinaryGrantKstDay < today;
  const noProGrantTodayOrLater = !wallet.lastProGrantKstDay
    || wallet.lastProGrantKstDay < today;
  if (!isMembershipActive(wallet, now)
      && ordinaryDayEligible
      && noProGrantTodayOrLater) {
    ordinaryGrant = ORDINARY_DAILY_CREDITS;
    wallet.ordinaryBalance = ordinaryGrant;
    wallet.ordinaryExpiresAt = getNextCreditKstMidnight(now);
    wallet.lastOrdinaryGrantKstDay = today;
    changed = true;
  }

  return { wallet, ordinaryGrant, proGrant, changed };
}

export function allocateCreditDebit(
  wallet: Pick<CreditWalletState, 'ordinaryBalance' | 'proBalance' | 'compensationBalance'>,
  amount: number
): CreditDebitAllocation | null {
  if (!Number.isSafeInteger(amount) || amount < 0) return null;
  let remaining = amount;
  const ordinary = Math.min(wallet.ordinaryBalance, remaining);
  remaining -= ordinary;
  const pro = Math.min(wallet.proBalance, remaining);
  remaining -= pro;
  const compensation = Math.min(wallet.compensationBalance, remaining);
  remaining -= compensation;
  return remaining === 0 ? { ordinary, pro, compensation } : null;
}

function validateOperationId(operationId: string): void {
  if (!OPERATION_ID_PATTERN.test(operationId)) {
    throw new CreditDomainError('INVALID_OPERATION_ID', 'Invalid credit operation ID');
  }
}

function canonicalQuote(quote: CreditQuote): CreditQuote {
  if (!isCreditQuote(quote)
      || !Number.isInteger(quote.request.promptCodePoints)
      || quote.request.promptCodePoints < 0
      || quote.request.promptCodePoints > 2_000) {
    throw new CreditDomainError('INVALID_QUOTE', 'Invalid credit quote');
  }
  try {
    return quoteGenerationCredits({
      profile: quote.request.profile,
      steps: quote.request.steps,
      quality: quote.request.quality,
      hasReferenceImage: quote.request.hasReferenceImage,
      prompt: 'x'.repeat(quote.request.promptCodePoints),
    });
  } catch {
    throw new CreditDomainError('INVALID_QUOTE', 'Invalid credit quote');
  }
}

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function validateQuote(quote: CreditQuote): string {
  const expected = canonicalQuote(quote);
  if (JSON.stringify(expected) !== JSON.stringify(quote)) {
    throw new CreditDomainError('INVALID_QUOTE', 'Credit quote does not match current policy');
  }
  return hash(expected);
}

async function userRole(userId: string): Promise<'user' | 'pro' | 'admin'> {
  if (!mongoose.isValidObjectId(userId)) {
    throw new CreditDomainError('USER_NOT_FOUND', 'User not found');
  }
  const user = await User.findById(userId).select('role').lean<{ role?: string }>();
  if (!user) throw new CreditDomainError('USER_NOT_FOUND', 'User not found');
  return user.role === 'admin' ? 'admin' : user.role === 'pro' ? 'pro' : 'user';
}

async function ensureWallet(userId: string): Promise<CreditWalletState> {
  await userRole(userId);
  let value: Record<string, unknown> | null;
  try {
    value = await CreditWallet.findOneAndUpdate(
      { userId },
      {
        $setOnInsert: {
          userId,
          schemaVersion: CREDIT_SCHEMA_VERSION,
          ordinaryBalance: 0,
          proBalance: 0,
          compensationBalance: 0,
          walletVersion: 0,
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    ).lean<Record<string, unknown>>();
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 11000)) throw error;
    value = await CreditWallet.findOne({ userId }).lean<Record<string, unknown>>();
  }
  if (!value) throw new Error('Failed to create credit wallet');
  return walletFrom(value);
}

async function readOperation(operationId: string): Promise<StoredOperation | null> {
  const value = await CreditOperation.findOne({ operationId }).lean<Record<string, unknown>>();
  return value ? operationFrom(value) : null;
}

function isMarkerResolved(
  operation: StoredOperation,
  marker: WalletMutationMarker
): boolean {
  if (marker.phase === 'reserve') return operation.reserveWalletVersion === marker.walletVersion;
  if (marker.phase === 'reverse') return operation.reverseWalletVersion === marker.walletVersion;
  return operation.appliedWalletVersion === marker.walletVersion;
}

async function finishLastMutation(wallet: CreditWalletState): Promise<void> {
  const marker = wallet.lastMutation;
  if (!marker || marker.walletVersion !== wallet.walletVersion) return;
  const operation = await readOperation(marker.operationId);
  if (!operation) throw new Error(`Missing credit operation for wallet marker ${marker.operationId}`);

  if (isMarkerResolved(operation, marker)) return;

  let target: StoredOperationState | null = null;
  if (marker.phase === 'reserve' && operation.state === 'prepared') target = 'reserved';
  if (marker.phase === 'reverse' && operation.state === 'reversing') {
    target = operation.reversalTarget;
  }
  if ((marker.phase === 'accrual' || marker.phase === 'membership' || marker.phase === 'revoke')
      && operation.state === 'prepared') target = 'applied';
  if (!target) {
    const terminalStates: StoredOperationState[] = [
      'reserved', 'committed', 'released', 'refunded', 'applied',
    ];
    if (!terminalStates.includes(operation.state)) {
      throw new Error(`Credit operation ${operation.operationId} cannot recover ${marker.phase}`);
    }
    return;
  }

  const recoveredPhaseVersion = marker.phase === 'reserve'
    ? { reserveWalletVersion: marker.walletVersion }
    : marker.phase === 'reverse'
      ? { reverseWalletVersion: marker.walletVersion }
      : {};
  const repaired = await CreditOperation.updateOne(
    {
      operationId: marker.operationId,
      state: operation.state,
      mutationPhase: marker.phase,
      expectedWalletVersion: marker.walletVersion - 1,
    },
    {
      $set: {
        state: target,
        appliedWalletVersion: marker.walletVersion,
        ...recoveredPhaseVersion,
      },
    }
  );
  if (repaired.matchedCount !== 1) {
    const latest = await readOperation(marker.operationId);
    if (!latest || latest.state !== target) {
      throw new Error(`Failed to recover credit operation ${marker.operationId}`);
    }
  }
}

async function freshWallet(userId: string): Promise<CreditWalletState> {
  await ensureWallet(userId);
  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
    const value = await CreditWallet.findOne({ userId }).lean<Record<string, unknown>>();
    if (!value) throw new CreditDomainError('USER_NOT_FOUND', 'Credit wallet not found');
    const wallet = walletFrom(value);
    await finishLastMutation(wallet);

    const latestValue = await CreditWallet.findOne({ userId }).lean<Record<string, unknown>>();
    if (!latestValue) throw new CreditDomainError('USER_NOT_FOUND', 'Credit wallet not found');
    const latest = walletFrom(latestValue);
    if (latest.walletVersion !== wallet.walletVersion
        || latest.lastMutation?.operationId !== wallet.lastMutation?.operationId) continue;
    if (latest.lastMutation) {
      const operation = await readOperation(latest.lastMutation.operationId);
      if (!operation) throw new Error('Wallet references a missing credit operation');
      if (!isMarkerResolved(operation, latest.lastMutation)) continue;
      await CreditWallet.updateOne(
        {
          userId,
          walletVersion: latest.walletVersion,
          'lastMutation.operationId': latest.lastMutation.operationId,
          'lastMutation.phase': latest.lastMutation.phase,
        },
        { $set: { lastMutation: null } }
      );
      continue;
    }
    return latest;
  }
  throw new Error('Credit wallet recovery did not converge');
}

async function insertOperation(document: Record<string, unknown>): Promise<StoredOperation> {
  try {
    const created = await CreditOperation.create(document);
    return operationFrom(created.toObject() as Record<string, unknown>);
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 11000)) throw error;
    const existing = await readOperation(String(document.operationId));
    if (!existing) throw error;
    return existing;
  }
}

async function applyPreparedWalletMutation(
  operationId: string,
  userId: string,
  phase: MutationPhase,
  transform: (wallet: CreditWalletState) => CreditWalletState,
  targetState: StoredOperationState,
  operationPatch?: (before: CreditWalletState, after: CreditWalletState) => Record<string, unknown>
): Promise<{ operation: StoredOperation; wallet: CreditWalletState; changed: boolean }> {
  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
    let operation = await readOperation(operationId);
    if (!operation) throw new Error('Credit operation disappeared');
    if (operation.state === targetState) {
      const wallet = await freshWallet(userId);
      return { operation, wallet, changed: false };
    }
    const expectedState = phase === 'reverse' ? 'reversing' : 'prepared';
    if (operation.state !== expectedState) {
      throw new CreditDomainError('INVALID_OPERATION_STATE', `Operation is ${operation.state}`);
    }

    const before = await freshWallet(userId);
    // freshWallet may have repaired this exact operation after our initial read.
    // Re-read before planning so a concurrent same-ID retry can never debit twice.
    operation = (await readOperation(operationId))!;
    if (operation.state === targetState) {
      return { operation, wallet: before, changed: false };
    }
    if (operation.state !== expectedState) {
      throw new CreditDomainError('INVALID_OPERATION_STATE', `Operation is ${operation.state}`);
    }
    if (operation.expectedWalletVersion != null
        && operation.expectedWalletVersion !== before.walletVersion) {
      if (operation.expectedWalletVersion > before.walletVersion) {
        throw new Error('Credit operation planned against a future wallet version');
      }
      // The claimed version was consumed by another operation. Its stale CAS can
      // no longer win, so this exact claim may now be safely released and replanned.
      await CreditOperation.updateOne(
        {
          operationId,
          state: expectedState,
          appliedWalletVersion: null,
          expectedWalletVersion: operation.expectedWalletVersion,
        },
        {
          $set: {
            expectedWalletVersion: null,
            mutationPhase: null,
            walletBefore: null,
            walletAfter: null,
          },
        }
      );
      continue;
    }

    if (operation.expectedWalletVersion == null) {
      const plannedAfter = transform(cloneWallet(before));
      plannedAfter.walletVersion = before.walletVersion + 1;
      plannedAfter.lastMutation = { operationId, phase, walletVersion: plannedAfter.walletVersion };
      const phaseSnapshots = phase === 'reserve'
        ? {
            reserveWalletBefore: walletSet(before),
            reserveWalletAfter: walletSet(plannedAfter),
          }
        : phase === 'reverse'
          ? {
              reverseWalletBefore: walletSet(before),
              reverseWalletAfter: walletSet(plannedAfter),
            }
          : {};
      const planned = await CreditOperation.updateOne(
        {
          operationId,
          state: expectedState,
          appliedWalletVersion: null,
          expectedWalletVersion: null,
        },
        {
          $set: {
            mutationPhase: phase,
            expectedWalletVersion: before.walletVersion,
            walletBefore: walletSet(before),
            walletAfter: walletSet(plannedAfter),
            ...phaseSnapshots,
            ...(operationPatch ? operationPatch(before, plannedAfter) : {}),
          },
        }
      );
      if (planned.matchedCount !== 1) continue;
    }

    operation = (await readOperation(operationId))!;
    if (operation.state !== expectedState
        || operation.expectedWalletVersion !== before.walletVersion
        || operation.mutationPhase !== phase
        || !operation.walletAfter) continue;
    const after = walletFrom({ userId: before.userId, ...operation.walletAfter });
    if (after.walletVersion !== before.walletVersion + 1
        || after.lastMutation?.operationId !== operationId
        || after.lastMutation.phase !== phase) {
      throw new Error('Stored credit operation plan is invalid');
    }

    await testHooks.afterOperationPlan?.({ operationId, phase });

    const applied = await CreditWallet.findOneAndUpdate(
      { userId, walletVersion: before.walletVersion },
      { $set: walletSet(after) },
      { returnDocument: 'after' }
    ).lean<Record<string, unknown>>();
    if (!applied) continue;

    await testHooks.afterWalletCas?.({ operationId, phase });

  const phaseVersionPatch = phase === 'reserve'
    ? { reserveWalletVersion: after.walletVersion }
    : phase === 'reverse'
      ? { reverseWalletVersion: after.walletVersion }
      : {};
  await CreditOperation.updateOne(
      { operationId, state: expectedState, expectedWalletVersion: before.walletVersion },
      { $set: { state: targetState, appliedWalletVersion: after.walletVersion, ...phaseVersionPatch } }
    );
    operation = await readOperation(operationId);
    if (!operation) throw new Error('Credit operation disappeared after apply');
    return { operation, wallet: walletFrom(applied), changed: true };
  }
  throw new Error('Credit wallet was too busy; retry with the same operation ID');
}

async function accrueCredits(userId: string, now: Date): Promise<CreditWalletState> {
  for (let attempt = 0; attempt < MAX_CAS_ATTEMPTS; attempt += 1) {
    const before = await freshWallet(userId);
    const plan = planCreditAccrual(before, now);
    if (!plan.changed) return before;

    const operationId = `system:accrual:${userId}:${new mongoose.Types.ObjectId()}`;
    await insertOperation({
      operationId,
      userId,
      kind: 'accrual',
      state: 'prepared',
      requestHash: hash({ now: now.toISOString(), ordinary: plan.ordinaryGrant, pro: plan.proGrant }),
      effectiveAt: now,
      amount: plan.ordinaryGrant + plan.proGrant,
      allocation: { ordinary: 0, pro: 0, compensation: 0 },
      adminExempt: false,
    });
    try {
      const applied = await applyPreparedWalletMutation(
        operationId,
        userId,
        'accrual',
        (current) => planCreditAccrual(current, now).wallet,
        'applied',
        (current) => {
          const currentPlan = planCreditAccrual(current, now);
          return {
            amount: currentPlan.ordinaryGrant + currentPlan.proGrant,
            grantBreakdown: {
              ordinaryDaily: currentPlan.ordinaryGrant,
              proDaily: currentPlan.proGrant,
            },
          };
        }
      );
      return applied.wallet;
    } catch (error) {
      if (error instanceof CreditDomainError) throw error;
      if (attempt === MAX_CAS_ATTEMPTS - 1) throw error;
    }
  }
  throw new Error('Unable to accrue credits');
}

async function reservedTotal(userId: string): Promise<number> {
  const result = await CreditOperation.aggregate<{ total: number }>([
    { $match: { userId: new mongoose.Types.ObjectId(userId), kind: 'generation', state: { $in: ['reserved', 'reversing'] }, adminExempt: false } },
    { $group: { _id: null, total: { $sum: '$amount' } } },
  ]);
  return result[0]?.total ?? 0;
}

async function accountFrom(wallet: CreditWalletState, role: string, now: Date): Promise<CreditAccountView> {
  const active = isMembershipActive(wallet, now);
  const hadPro = !!wallet.membershipStartedAt;
  const balances: CreditBucketBalances = {
    ordinary: wallet.ordinaryBalance,
    pro: wallet.proBalance,
    compensation: wallet.compensationBalance,
  };
  const reserved = await reservedTotal(String(wallet.userId));
  return {
    policyVersion: CREDIT_POLICY_VERSION,
    balances: {
      ...balances,
      available: balances.ordinary + balances.pro + balances.compensation,
      reserved,
    },
    ordinary: {
      expiresAt: wallet.ordinaryExpiresAt?.toISOString() ?? null,
      nextGrantAt: getNextCreditKstMidnight(now).toISOString(),
      dailyGrant: ORDINARY_DAILY_CREDITS,
    },
    pro: { dailyGrant: PRO_DAILY_CREDITS, periodGrant: PRO_PERIOD_CREDITS },
    membership: {
      tier: hadPro ? 'pro' : 'ordinary',
      state: active ? 'active-pro' : hadPro ? 'expired-pro' : 'ordinary',
      active,
      periodId: wallet.membershipPeriodId,
      startedAt: wallet.membershipStartedAt?.toISOString() ?? null,
      expiresAt: wallet.membershipExpiresAt?.toISOString() ?? null,
    },
    isAdmin: role === 'admin',
    canUseAdvanced: role === 'admin' || active,
  };
}

export async function getCreditAccount(userId: string, now: Date = new Date()): Promise<CreditAccountView> {
  const role = await userRole(userId);
  const wallet = await accrueCredits(userId, now);
  return accountFrom(wallet, role, now);
}

function reservationResult(
  operation: StoredOperation,
  account: CreditAccountView
): CreditReservationResult {
  if (!operation.quote || operation.kind !== 'generation') {
    throw new CreditDomainError('INVALID_OPERATION_STATE', 'Not a generation reservation');
  }
  return {
    operationId: operation.operationId,
    state: operation.state as CreditReservationState,
    quote: operation.quote,
    debited: operation.allocation,
    adminExempt: operation.adminExempt,
    jobId: operation.jobId,
    account,
  };
}

async function reservationResultFor(operation: StoredOperation, now: Date): Promise<CreditReservationResult> {
  const role = await userRole(String(operation.userId));
  const wallet = await accrueCredits(String(operation.userId), now);
  const latest = await readOperation(operation.operationId);
  if (!latest) throw new Error('Credit operation disappeared');
  return reservationResult(latest, await accountFrom(wallet, role, now));
}

export async function reserveGenerationCredits(
  input: ReserveGenerationCreditsInput
): Promise<CreditReservationResult> {
  validateOperationId(input.operationId);
  const now = input.now ?? new Date();
  const requestHash = validateQuote(input.quote);
  const role = await userRole(input.userId);
  const wallet = await accrueCredits(input.userId, now);
  const replay = await readOperation(input.operationId);
  if (replay) {
    if (String(replay.userId) !== input.userId || replay.requestHash !== requestHash
        || replay.kind !== 'generation') {
      throw new CreditDomainError('OPERATION_CONFLICT', 'Operation ID was used for another request');
    }
    if (replay.state !== 'prepared') return reservationResultFor(replay, now);
  }
  if (!replay && input.quote.requiresActivePro
      && role !== 'admin' && !isMembershipActive(wallet, now)) {
    throw new CreditDomainError('PRO_REQUIRED', 'An active PRO membership is required');
  }

  let operation = await insertOperation({
    operationId: input.operationId,
    userId: input.userId,
    kind: 'generation',
    state: 'prepared',
    requestHash,
    effectiveAt: now,
    quote: input.quote,
    amount: input.quote.totalCredits,
    allocation: { ordinary: 0, pro: 0, compensation: 0 },
    adminExempt: role === 'admin',
  });
  if (String(operation.userId) !== input.userId || operation.requestHash !== requestHash
      || operation.kind !== 'generation') {
    throw new CreditDomainError('OPERATION_CONFLICT', 'Operation ID was used for another request');
  }
  if (operation.state !== 'prepared') return reservationResultFor(operation, now);

  if (role === 'admin') {
    await CreditOperation.updateOne(
      { operationId: input.operationId, state: 'prepared' },
      { $set: { state: 'reserved', adminExempt: true } }
    );
    operation = (await readOperation(input.operationId))!;
    return reservationResultFor(operation, now);
  }

  const applied = await applyPreparedWalletMutation(
    input.operationId,
    input.userId,
    'reserve',
    (current) => {
      const allocation = allocateCreditDebit(current, input.quote.totalCredits);
      if (!allocation) throw new CreditDomainError('INSUFFICIENT_CREDITS', 'Insufficient credits');
      current.ordinaryBalance -= allocation.ordinary;
      current.proBalance -= allocation.pro;
      current.compensationBalance -= allocation.compensation;
      return current;
    },
    'reserved',
    (before) => {
      const allocation = allocateCreditDebit(before, input.quote.totalCredits);
      if (!allocation) throw new CreditDomainError('INSUFFICIENT_CREDITS', 'Insufficient credits');
      return { allocation, originalOrdinaryExpiresAt: before.ordinaryExpiresAt };
    }
  );
  operation = (await readOperation(input.operationId)) ?? applied.operation;
  return reservationResultFor(operation, now);
}

export async function attachCreditReservationJob(
  operationId: string,
  jobId: string,
  now: Date = new Date()
): Promise<CreditOperationResult> {
  validateOperationId(operationId);
  if (!jobId || jobId.length > 200) throw new CreditDomainError('JOB_ID_CONFLICT', 'Invalid job ID');
  const before = await readOperation(operationId);
  if (!before || before.kind !== 'generation') {
    throw new CreditDomainError('INVALID_OPERATION_STATE', 'Reservation not found');
  }
  if (before.jobId && before.jobId !== jobId) {
    throw new CreditDomainError('JOB_ID_CONFLICT', 'Reservation already has another job');
  }
  if (!['reserved', 'committed'].includes(before.state)) {
    throw new CreditDomainError('INVALID_OPERATION_STATE', `Operation is ${before.state}`);
  }
  try {
    await CreditOperation.updateOne(
      { operationId, jobId: null },
      { $set: { jobId, updatedAt: now } }
    );
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 11000) {
      throw new CreditDomainError('JOB_ID_CONFLICT', 'Job is attached to another reservation');
    }
    throw error;
  }
  const after = await readOperation(operationId);
  return { operationId, state: after!.state as CreditReservationState, changed: !before.jobId };
}

export async function commitCreditReservation(
  operationId: string,
  now: Date = new Date()
): Promise<CreditOperationResult> {
  validateOperationId(operationId);
  const operation = await readOperation(operationId);
  if (!operation || operation.kind !== 'generation') {
    throw new CreditDomainError('INVALID_OPERATION_STATE', 'Reservation not found');
  }
  if (operation.state === 'committed' || operation.state === 'refunded') {
    return { operationId, state: operation.state, changed: false };
  }
  if (operation.state !== 'reserved') {
    throw new CreditDomainError('INVALID_OPERATION_STATE', `Operation is ${operation.state}`);
  }
  const updated = await CreditOperation.updateOne(
    { operationId, state: 'reserved' },
    { $set: { state: 'committed', updatedAt: now } }
  );
  if (updated.modifiedCount === 1) return { operationId, state: 'committed', changed: true };
  const latest = await readOperation(operationId);
  if (latest?.state === 'committed' || latest?.state === 'refunded') {
    return { operationId, state: latest.state, changed: false };
  }
  throw new CreditDomainError(
    'INVALID_OPERATION_STATE',
    `Operation concurrently changed to ${latest?.state ?? 'missing'}`
  );
}

async function reverseReservation(
  operationId: string,
  target: 'released' | 'refunded',
  now: Date,
  allowAttachedJob: boolean
): Promise<CreditOperationResult> {
  validateOperationId(operationId);
  let operation = await readOperation(operationId);
  if (!operation || operation.kind !== 'generation') {
    throw new CreditDomainError('INVALID_OPERATION_STATE', 'Reservation not found');
  }
  if (operation.state === target) return { operationId, state: target, changed: false };
  const source = target === 'released' ? 'reserved' : 'committed';
  if (operation.state !== source && operation.state !== 'reversing') {
    throw new CreditDomainError('INVALID_OPERATION_STATE', `Operation is ${operation.state}`);
  }
  if (!allowAttachedJob && target === 'released' && operation.jobId) {
    throw new CreditDomainError('INVALID_OPERATION_STATE', 'Attached jobs must be reconciled by job status');
  }
  if (operation.adminExempt) {
    const updated = await CreditOperation.updateOne(
      { operationId, state: source },
      { $set: { state: target, reversalTarget: target, updatedAt: now } }
    );
    if (updated.modifiedCount === 1) return { operationId, state: target, changed: true };
    const latest = await readOperation(operationId);
    if (latest?.state === target) return { operationId, state: target, changed: false };
    throw new CreditDomainError(
      'INVALID_OPERATION_STATE',
      `Operation concurrently changed to ${latest?.state ?? 'missing'}`
    );
  }
  if (operation.state === source) {
    await CreditOperation.updateOne(
      { operationId, state: source },
      {
        $set: {
          state: 'reversing',
          reversalTarget: target,
          mutationPhase: 'reverse',
          appliedWalletVersion: null,
          expectedWalletVersion: null,
          walletBefore: null,
          walletAfter: null,
          reversalEffectiveAt: now,
        },
      }
    );
  }
  operation = (await readOperation(operationId))!;
  if (operation.reversalTarget !== target) {
    throw new CreditDomainError('INVALID_OPERATION_STATE', 'Operation is reversing to another state');
  }
  const reversalAt = operation.reversalEffectiveAt;
  if (!reversalAt) throw new Error('Reversal has no effective timestamp');
  const applied = await applyPreparedWalletMutation(
    operationId,
    String(operation.userId),
    'reverse',
    (wallet) => {
      const ordinaryStillValid = operation!.allocation.ordinary > 0
        && !!operation!.originalOrdinaryExpiresAt
        && operation!.originalOrdinaryExpiresAt!.getTime() > reversalAt.getTime()
        && !!wallet.ordinaryExpiresAt
        && wallet.ordinaryExpiresAt.getTime() === operation!.originalOrdinaryExpiresAt!.getTime();
      if (ordinaryStillValid) {
        wallet.ordinaryBalance = safeAdd(wallet.ordinaryBalance, operation!.allocation.ordinary);
      } else {
        wallet.compensationBalance = safeAdd(
          wallet.compensationBalance,
          operation!.allocation.ordinary
        );
      }
      wallet.proBalance = safeAdd(wallet.proBalance, operation!.allocation.pro);
      wallet.compensationBalance = safeAdd(
        wallet.compensationBalance,
        operation!.allocation.compensation
      );
      return wallet;
    },
    target
  );
  return { operationId, state: target, changed: applied.changed };
}

export function releaseCreditReservation(
  operationId: string,
  now: Date = new Date()
): Promise<CreditOperationResult> {
  return reverseReservation(operationId, 'released', now, false);
}

// Trusted server adapters call this only after verifying the attached LB job
// reached failed/cancelled. Public clients must never choose this transition.
export function releaseFailedCreditReservation(
  operationId: string,
  now: Date = new Date()
): Promise<CreditOperationResult> {
  return reverseReservation(operationId, 'released', now, true);
}

export function refundCreditReservation(
  operationId: string,
  now: Date = new Date()
): Promise<CreditOperationResult> {
  return reverseReservation(operationId, 'refunded', now, true);
}

export async function changeCreditMembership(
  input: ChangeCreditMembershipInput
): Promise<ChangeCreditMembershipResult> {
  validateOperationId(input.operationId);
  const now = input.now ?? new Date();
  await userRole(input.userId);
  if (input.actorId && !mongoose.isValidObjectId(input.actorId)) {
    throw new CreditDomainError('USER_NOT_FOUND', 'Actor not found');
  }
  const requestHash = hash({
    action: input.action,
    actorId: input.actorId ?? null,
    policyVersion: CREDIT_POLICY_VERSION,
  });
  let operation = await readOperation(input.operationId);
  if (!operation) {
    await accrueCredits(input.userId, now);
    const membershipBaseline = await freshWallet(input.userId);
    operation = await insertOperation({
      operationId: input.operationId,
      userId: input.userId,
      actorId: input.actorId ?? null,
      kind: 'membership',
      state: 'prepared',
      requestHash,
      effectiveAt: now,
      amount: PRO_PERIOD_CREDITS,
      allocation: { ordinary: 0, pro: 0, compensation: 0 },
      adminExempt: false,
      membershipAction: input.action,
      membershipPredecessorOperationId: membershipBaseline.membershipLastOperationId,
    });
  }
  if (String(operation.userId) !== input.userId || operation.requestHash !== requestHash
      || operation.kind !== 'membership') {
    throw new CreditDomainError('OPERATION_CONFLICT', 'Operation ID was used for another request');
  }
  if (operation.state === 'applied') {
    return { operationId: input.operationId, action: input.action, changed: false, account: await getCreditAccount(input.userId, now) };
  }

  const membershipAt = operation.effectiveAt;
  const membershipPredecessorOperationId = operation.membershipPredecessorOperationId;
  const today = getKstDay(membershipAt);
  const applied = await applyPreparedWalletMutation(
    input.operationId,
    input.userId,
    'membership',
    (wallet) => {
      const active = isMembershipActive(wallet, membershipAt);
      const stale = isStaleMembershipCommand(
        wallet,
        membershipPredecessorOperationId
      );
      if (stale) {
        throw new CreditDomainError(
          'INVALID_OPERATION_STATE',
          'A newer membership action already exists; retry with a new operation ID'
        );
      }
      if (input.action === 'activate' && wallet.membershipStartedAt && !stale) {
        throw new CreditDomainError('INVALID_OPERATION_STATE', 'Membership was already activated');
      }
      if (input.action === 'rejoin' && active && !stale) {
        throw new CreditDomainError('INVALID_OPERATION_STATE', 'Active membership must be renewed');
      }
      const base = active && input.action === 'renew' ? wallet.membershipExpiresAt! : membershipAt;
      if (!active) wallet.membershipStartedAt = membershipAt;
      wallet.membershipExpiresAt = addKstCalendarMonth(base);
      wallet.membershipPeriodId = input.operationId;
      wallet.membershipUpdatedAt = membershipAt;
      wallet.membershipLastOperationId = input.operationId;
      wallet.proBalance = safeAdd(wallet.proBalance, PRO_PERIOD_CREDITS);
      if (!wallet.lastProGrantKstDay || wallet.lastProGrantKstDay < today) {
        wallet.proBalance = safeAdd(wallet.proBalance, PRO_DAILY_CREDITS);
        wallet.lastProGrantKstDay = today;
      }
      return wallet;
    },
    'applied',
    (before) => ({
      amount: PRO_PERIOD_CREDITS
        + (!before.lastProGrantKstDay || before.lastProGrantKstDay < today ? PRO_DAILY_CREDITS : 0),
      grantBreakdown: {
        proPeriod: PRO_PERIOD_CREDITS,
        proDaily: !before.lastProGrantKstDay || before.lastProGrantKstDay < today
          ? PRO_DAILY_CREDITS : 0,
      },
    })
  );
  operation = applied.operation;
  return {
    operationId: input.operationId,
    action: input.action,
    changed: applied.changed,
    account: await getCreditAccount(input.userId, now),
  };
}

export async function revokeCreditMembership(
  input: RevokeCreditMembershipInput
): Promise<ChangeCreditMembershipResult> {
  validateOperationId(input.operationId);
  const now = input.now ?? new Date();
  await userRole(input.userId);
  if (input.actorId && !mongoose.isValidObjectId(input.actorId)) {
    throw new CreditDomainError('USER_NOT_FOUND', 'Actor not found');
  }
  const requestHash = hash({
    reason: input.reason ?? null,
    actorId: input.actorId ?? null,
    policyVersion: CREDIT_POLICY_VERSION,
  });
  let operation = await readOperation(input.operationId);
  if (!operation) {
    await accrueCredits(input.userId, now);
    const membershipBaseline = await freshWallet(input.userId);
    operation = await insertOperation({
      operationId: input.operationId,
      userId: input.userId,
      actorId: input.actorId ?? null,
      kind: 'revoke',
      state: 'prepared',
      requestHash,
      effectiveAt: now,
      amount: 0,
      allocation: { ordinary: 0, pro: 0, compensation: 0 },
      adminExempt: false,
      reason: input.reason ?? null,
      membershipPredecessorOperationId: membershipBaseline.membershipLastOperationId,
    });
  }
  if (String(operation.userId) !== input.userId || operation.requestHash !== requestHash
      || operation.kind !== 'revoke') {
    throw new CreditDomainError('OPERATION_CONFLICT', 'Operation ID was used for another request');
  }
  if (operation.state === 'applied') {
    return { operationId: input.operationId, action: 'revoke', changed: false, account: await getCreditAccount(input.userId, now) };
  }
  const revokeAt = operation.effectiveAt;
  const membershipPredecessorOperationId = operation.membershipPredecessorOperationId;
  const applied = await applyPreparedWalletMutation(
    input.operationId,
    input.userId,
    'revoke',
    (wallet) => {
      const stale = isStaleMembershipCommand(
        wallet,
        membershipPredecessorOperationId
      );
      if (stale) {
        throw new CreditDomainError(
          'INVALID_OPERATION_STATE',
          'A newer membership action already exists; retry with a new operation ID'
        );
      }
      if (wallet.membershipExpiresAt
          && wallet.membershipExpiresAt.getTime() > revokeAt.getTime()) {
        wallet.membershipExpiresAt = revokeAt;
      }
      // Record revocation even when the prior period was already inactive. This
      // prevents an older prepared activation/renewal from reopening membership.
      wallet.membershipUpdatedAt = revokeAt;
      wallet.membershipLastOperationId = input.operationId;
      return wallet;
    },
    'applied'
  );
  return { operationId: input.operationId, action: 'revoke', changed: applied.changed, account: await getCreditAccount(input.userId, now) };
}

export async function getCreditReservationForUser(
  operationId: string,
  userId: string,
  now: Date = new Date()
): Promise<CreditReservationResult | null> {
  const operation = await readOperation(operationId);
  if (!operation || operation.kind !== 'generation' || String(operation.userId) !== userId) return null;
  return reservationResultFor(operation, now);
}

export async function getCreditReservationByJobForUser(
  jobId: string,
  userId: string,
  now: Date = new Date()
): Promise<CreditReservationResult | null> {
  const value = await CreditOperation.findOne({ jobId, userId, kind: 'generation' })
    .lean<Record<string, unknown>>();
  return value ? reservationResultFor(operationFrom(value), now) : null;
}

export async function reconcileCreditReservations(
  input: ReconcileCreditReservationsInput
): Promise<ReconcileCreditReservationsResult> {
  const limit = Math.max(1, Math.min(input.limit ?? 100, 500));
  const markerQuery: Record<string, unknown> = { lastMutation: { $ne: null } };
  if (input.userId) markerQuery.userId = input.userId;
  const markedWallets = await CreditWallet.find(markerQuery)
    .sort({ updatedAt: 1 })
    .limit(limit)
    .select('userId')
    .lean<Array<{ userId: mongoose.Types.ObjectId }>>();
  let recoveredMutations = 0;
  for (const marked of markedWallets) {
    await freshWallet(String(marked.userId));
    recoveredMutations += 1;
  }
  const query: Record<string, unknown> = {
    kind: 'generation',
    $or: [
      { state: 'reversing' },
      { state: 'reserved', jobId: { $type: 'string' } },
    ],
  };
  if (input.userId) query.userId = input.userId;
  const values = await CreditOperation.find(query).sort({ updatedAt: 1 }).limit(limit)
    .lean<Record<string, unknown>[]>();
  const result: ReconcileCreditReservationsResult = {
    inspected: 0,
    recoveredMutations,
    committed: 0,
    released: 0,
    refunded: 0,
    unchanged: 0,
  };
  for (const value of values) {
    const operation = operationFrom(value);
    result.inspected += 1;
    if (operation.state === 'reversing') {
      const target = operation.reversalTarget;
      if (!target) throw new Error(`Reversing operation ${operation.operationId} has no target`);
      const update = await reverseReservation(
        operation.operationId,
        target,
        input.now ?? new Date(),
        true
      );
      if (update.changed && target === 'released') result.released += 1;
      else if (update.changed) result.refunded += 1;
      else result.unchanged += 1;
      continue;
    }
    const state = await input.getJobState(operation.jobId!);
    try {
      if (state === 'delivered' && operation.state === 'reserved') {
        const update = await commitCreditReservation(operation.operationId, input.now);
        if (update.changed) result.committed += 1;
        else result.unchanged += 1;
      } else if ((state === 'failed' || state === 'cancelled')
          && operation.state === 'reserved') {
        const update = await reverseReservation(operation.operationId, 'released', input.now ?? new Date(), true);
        if (update.changed) result.released += 1;
        else result.unchanged += 1;
      } else {
        result.unchanged += 1;
      }
    } catch (error) {
      if (error instanceof CreditDomainError && error.code === 'INVALID_OPERATION_STATE') {
        result.unchanged += 1;
      } else {
        throw error;
      }
    }
  }
  return result;
}
