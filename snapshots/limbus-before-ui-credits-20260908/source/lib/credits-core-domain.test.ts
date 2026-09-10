import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import {
  isAdvancedCreditRequest,
  quoteGenerationCredits,
} from './credits';
import {
  addKstCalendarMonth,
  allocateCreditDebit,
  CreditWalletState,
  getNextCreditKstMidnight,
  planCreditAccrual,
} from './credits-engine';

function wallet(overrides: Partial<CreditWalletState> = {}): CreditWalletState {
  return {
    userId: new mongoose.Types.ObjectId('64b000000000000000000001'),
    schemaVersion: 1,
    ordinaryBalance: 0,
    ordinaryExpiresAt: null,
    proBalance: 0,
    compensationBalance: 0,
    walletVersion: 0,
    lastOrdinaryGrantKstDay: null,
    lastProGrantKstDay: null,
    membershipPeriodId: null,
    membershipStartedAt: null,
    membershipExpiresAt: null,
    membershipUpdatedAt: null,
    membershipLastOperationId: null,
    lastMutation: null,
    ...overrides,
  };
}

test('credits core pricing is integer, additive, and base-dev-only gated', () => {
  const ordinaryTurbo = quoteGenerationCredits({
    profile: 'turbo', steps: 8, quality: 'high', hasReferenceImage: true, prompt: 'hello',
  });
  assert.equal(ordinaryTurbo.totalCredits, 160);
  assert.equal(ordinaryTurbo.requiresActivePro, false);
  assert.equal(isAdvancedCreditRequest(ordinaryTurbo.request), false);

  const base = quoteGenerationCredits({
    profile: 'base-dev', steps: 40, quality: 'high', hasReferenceImage: true, prompt: 'x'.repeat(1_000),
  });
  assert.equal(base.totalCredits, 350);
  assert.deepEqual(base.lines.map((line) => line.credits), [150, 120, 30, 30, 20]);
  assert.equal(base.requiresActivePro, true);
});

test('credits core long prompt counts trimmed Unicode code points once', () => {
  const prompt = `  ${'😀'.repeat(999)}한  `;
  const quote = quoteGenerationCredits({
    profile: 'turbo', steps: 8, quality: 'medium', hasReferenceImage: false, prompt,
  });
  assert.equal(quote.request.promptCodePoints, 1_000);
  assert.equal(quote.totalCredits, 120);
  assert.throws(() => quoteGenerationCredits({
    profile: 'turbo', steps: 8, quality: 'low', hasReferenceImage: false, prompt: '가'.repeat(2_001),
  }), /2000/);
});

test('credits core ordinary grant expires exactly at KST midnight without missed-day accumulation', () => {
  const beforeMidnight = new Date('2026-09-08T14:59:59.999Z');
  const first = planCreditAccrual(wallet(), beforeMidnight);
  assert.equal(first.ordinaryGrant, 1_000);
  assert.equal(first.wallet.ordinaryBalance, 1_000);
  assert.equal(first.wallet.ordinaryExpiresAt?.toISOString(), '2026-09-08T15:00:00.000Z');
  assert.equal(getNextCreditKstMidnight(beforeMidnight).toISOString(), '2026-09-08T15:00:00.000Z');

  const afterSeveralDays = planCreditAccrual(first.wallet, new Date('2026-09-11T03:00:00.000Z'));
  assert.equal(afterSeveralDays.ordinaryGrant, 1_000);
  assert.equal(afterSeveralDays.wallet.ordinaryBalance, 1_000);
});

test('credits core PRO accrues every missed active KST day, then stops at expiry', () => {
  const active = wallet({
    proBalance: 53_000,
    membershipPeriodId: 'membership-1',
    membershipStartedAt: new Date('2026-01-30T03:00:00.000Z'),
    membershipExpiresAt: new Date('2026-02-28T03:00:00.000Z'),
    lastProGrantKstDay: '2026-01-30',
  });
  const afterExpiry = planCreditAccrual(active, new Date('2026-03-03T03:00:00.000Z'));
  // Jan 31 through Feb 28 KST were active at their midnights: 29 missed grants.
  assert.equal(afterExpiry.proGrant, 29 * 3_000);
  assert.equal(afterExpiry.wallet.proBalance, 140_000);
  assert.equal(afterExpiry.wallet.lastProGrantKstDay, '2026-02-28');
  assert.equal(afterExpiry.ordinaryGrant, 1_000);
  assert.equal(afterExpiry.wallet.ordinaryBalance, 1_000);
});

test('credits core calendar month clamps month-end in KST', () => {
  const jan31KstNoon = new Date('2026-01-31T03:00:00.000Z');
  assert.equal(addKstCalendarMonth(jan31KstNoon).toISOString(), '2026-02-28T03:00:00.000Z');
});

test('credits core spends expiring ordinary before persistent buckets', () => {
  assert.deepEqual(allocateCreditDebit(wallet({
    ordinaryBalance: 100,
    proBalance: 80,
    compensationBalance: 70,
  }), 220), { ordinary: 100, pro: 80, compensation: 40 });
  assert.equal(allocateCreditDebit(wallet({ ordinaryBalance: 99 }), 100), null);
});

test('credits core historical accrual cannot roll daily markers or balances backward', () => {
  const current = wallet({
    ordinaryBalance: 1_000,
    ordinaryExpiresAt: new Date('2026-09-10T15:00:00.000Z'),
    lastOrdinaryGrantKstDay: '2026-09-10',
    lastProGrantKstDay: '2026-09-10',
  });
  const historical = planCreditAccrual(current, new Date('2026-09-09T03:00:00.000Z'));
  assert.equal(historical.changed, false);
  assert.equal(historical.wallet.ordinaryBalance, 1_000);
  assert.equal(historical.wallet.lastOrdinaryGrantKstDay, '2026-09-10');
  assert.equal(historical.wallet.lastProGrantKstDay, '2026-09-10');
});
