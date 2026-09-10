import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import User from '../models/User';
import CreditOperation from '../models/CreditOperation';
import CreditWallet from '../models/CreditWallet';
import { quoteGenerationCredits } from './credits';
import { applyLegacyProMigration20260908 } from './credits-migration-20260908';
import {
  attachCreditReservationJob,
  changeCreditMembership,
  commitCreditReservation,
  getCreditAccount,
  reconcileCreditReservations,
  revokeCreditMembership,
  refundCreditReservation,
  releaseFailedCreditReservation,
  reserveGenerationCredits,
  setCreditEngineTestHooksForTests,
} from './credits-engine';

const TEST_DATABASE = 'fluction_credits_test_20260908';
const testUri = process.env.CREDITS_TEST_MONGODB_URI ?? '';

function databaseFromUri(uri: string): string {
  try {
    return new URL(uri).pathname.replace(/^\//, '').split('/')[0];
  } catch {
    return '';
  }
}

test('credits standalone Mongo CAS, crash marker, terminal idempotency, and job evidence', {
  skip: !testUri,
  timeout: 60_000,
}, async () => {
  // Refuse to connect before the explicitly isolated database name is proven.
  assert.equal(databaseFromUri(testUri), TEST_DATABASE);
  await mongoose.connect(testUri);
  assert.equal(mongoose.connection.db?.databaseName, TEST_DATABASE);
  const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
  assert.equal(hello.setName, undefined, 'integration target must exercise standalone Mongo semantics');
  await Promise.all([User.init(), CreditWallet.init(), CreditOperation.init()]);
  process.env.CREDITS_ENABLE_TEST_HOOKS = '1';
  const suffix = new mongoose.Types.ObjectId().toHexString();
  const userIds: mongoose.Types.ObjectId[] = [];
  const now = new Date('2026-09-08T03:00:00.000Z');
  const turbo = quoteGenerationCredits({
    profile: 'turbo', steps: 8, quality: 'medium', hasReferenceImage: false, prompt: 'test',
  });

  async function createSyntheticUser(label: string): Promise<string> {
    const user = await User.create({
      username: `credits_${label}_${suffix}`,
      password: 'synthetic-not-a-real-password',
      role: 'user',
    });
    userIds.push(user._id);
    return String(user._id);
  }

  try {
    const concurrentUser = await createSyntheticUser('concurrent');
    await getCreditAccount(concurrentUser, now);
    const attempts = await Promise.allSettled(Array.from({ length: 12 }, (_, index) =>
      reserveGenerationCredits({
        userId: concurrentUser,
        operationId: `test:concurrent:${suffix}:${index}`,
        quote: turbo,
        now,
      })
    ));
    assert.equal(attempts.filter((item) => item.status === 'fulfilled').length, 10);
    assert.equal((await getCreditAccount(concurrentUser, now)).balances.available, 0);

    const crashUser = await createSyntheticUser('crash');
    await getCreditAccount(crashUser, now);
    const crashOperationId = `test:crash:${suffix}`;
    let injected = false;
    setCreditEngineTestHooksForTests({
      afterWalletCas: ({ operationId, phase }) => {
        if (!injected && operationId === crashOperationId && phase === 'reserve') {
          injected = true;
          throw new Error('injected-after-wallet-cas');
        }
      },
    });
    await assert.rejects(
      reserveGenerationCredits({ userId: crashUser, operationId: crashOperationId, quote: turbo, now }),
      /injected-after-wallet-cas/
    );
    setCreditEngineTestHooksForTests({});

    const recovered = await Promise.all([
      reserveGenerationCredits({ userId: crashUser, operationId: crashOperationId, quote: turbo, now }),
      reserveGenerationCredits({ userId: crashUser, operationId: crashOperationId, quote: turbo, now }),
    ]);
    assert.equal(recovered[0].state, 'reserved');
    assert.equal(recovered[1].state, 'reserved');
    assert.equal((await CreditOperation.findOne({ operationId: crashOperationId }).lean())?.reserveWalletVersion, 2);
    assert.equal((await getCreditAccount(crashUser, now)).balances.available, 900);

    const committed = await Promise.all([
      commitCreditReservation(crashOperationId, now),
      commitCreditReservation(crashOperationId, now),
    ]);
    assert.equal(committed.filter((item) => item.changed).length, 1);
    let reverseInjected = false;
    setCreditEngineTestHooksForTests({
      afterWalletCas: ({ operationId, phase }) => {
        if (!reverseInjected && operationId === crashOperationId && phase === 'reverse') {
          reverseInjected = true;
          throw new Error('injected-after-reverse-wallet-cas');
        }
      },
    });
    await assert.rejects(
      refundCreditReservation(crashOperationId, now),
      /injected-after-reverse-wallet-cas/
    );
    setCreditEngineTestHooksForTests({});
    const refunds = await Promise.all([
      refundCreditReservation(crashOperationId, now),
      refundCreditReservation(crashOperationId, now),
    ]);
    assert.equal(refunds.filter((item) => item.changed).length, 0);
    assert.equal((await getCreditAccount(crashUser, now)).balances.available, 1_000);
    const crashLedger = await CreditOperation.findOne({ operationId: crashOperationId }).lean();
    assert.equal(crashLedger?.state, 'refunded');
    assert.equal(crashLedger?.reserveWalletVersion, 2);
    assert.equal(crashLedger?.reverseWalletVersion, 3);

    const evidenceUser = await createSyntheticUser('evidence');
    await getCreditAccount(evidenceUser, now);
    const evidenceOperationId = `test:evidence:${suffix}`;
    await reserveGenerationCredits({
      userId: evidenceUser, operationId: evidenceOperationId, quote: turbo, now,
    });
    await attachCreditReservationJob(evidenceOperationId, `job_${suffix}`, now);
    const missing = await reconcileCreditReservations({
      userId: evidenceUser,
      now,
      getJobState: async () => 'missing',
    });
    assert.equal(missing.unchanged, 1);
    assert.equal((await CreditOperation.findOne({ operationId: evidenceOperationId }).lean())?.state, 'reserved');
    const delivered = await reconcileCreditReservations({
      userId: evidenceUser,
      now,
      getJobState: async () => 'delivered',
    });
    assert.equal(delivered.committed, 1);

    const failedUser = await createSyntheticUser('failed');
    await getCreditAccount(failedUser, now);
    const failedOperationId = `test:failed:${suffix}`;
    await reserveGenerationCredits({
      userId: failedUser, operationId: failedOperationId, quote: turbo, now,
    });
    await attachCreditReservationJob(failedOperationId, `failed_job_${suffix}`, now);
    const released = await releaseFailedCreditReservation(failedOperationId, now);
    assert.equal(released.state, 'released');
    assert.equal(released.changed, true);
    assert.equal((await releaseFailedCreditReservation(failedOperationId, now)).changed, false);
    assert.equal((await getCreditAccount(failedUser, now)).balances.available, 1_000);

    const membershipUser = await createSyntheticUser('membership');
    const ordinaryBeforeUpgrade = await getCreditAccount(membershipUser, now);
    assert.equal(ordinaryBeforeUpgrade.balances.ordinary, 1_000);
    const membershipOperationId = `test:membership:${suffix}`;
    const activated = await changeCreditMembership({
      userId: membershipUser,
      operationId: membershipOperationId,
      action: 'activate',
      now,
    });
    assert.equal(activated.account.balances.ordinary, 1_000);
    assert.equal(activated.account.balances.pro, 53_000);
    assert.equal(activated.account.membership.expiresAt, '2026-10-08T03:00:00.000Z');
    const activationRetry = await changeCreditMembership({
      userId: membershipUser,
      operationId: membershipOperationId,
      action: 'activate',
      now,
    });
    assert.equal(activationRetry.changed, false);
    assert.equal(activationRetry.account.balances.pro, 53_000);

    const renewed = await changeCreditMembership({
      userId: membershipUser,
      operationId: `test:renew:${suffix}`,
      action: 'renew',
      now,
    });
    assert.equal(renewed.account.balances.pro, 103_000);
    assert.equal(renewed.account.membership.expiresAt, '2026-11-08T03:00:00.000Z');
    await revokeCreditMembership({
      userId: membershipUser,
      operationId: `test:revoke:${suffix}`,
      now,
      reason: 'integration test',
    });
    const rejoined = await changeCreditMembership({
      userId: membershipUser,
      operationId: `test:rejoin:${suffix}`,
      action: 'rejoin',
      now,
    });
    assert.equal(rejoined.account.balances.pro, 153_000);
    assert.equal(rejoined.account.membership.expiresAt, '2026-10-08T03:00:00.000Z');

    const delayedUser = await createSyntheticUser('delayed-membership');
    await getCreditAccount(delayedUser, now);
    const delayedOperationId = `test:delayed-activation:${suffix}`;
    let planInjected = false;
    setCreditEngineTestHooksForTests({
      afterOperationPlan: ({ operationId, phase }) => {
        if (!planInjected && operationId === delayedOperationId && phase === 'membership') {
          planInjected = true;
          throw new Error('injected-after-membership-plan');
        }
      },
    });
    await assert.rejects(changeCreditMembership({
      userId: delayedUser,
      operationId: delayedOperationId,
      action: 'activate',
      now,
    }), /injected-after-membership-plan/);
    setCreditEngineTestHooksForTests({});
    const nextDay = new Date('2026-09-09T03:00:00.000Z');
    const newerRenewId = `test:newer-renew:${suffix}`;
    const newerRenew = await changeCreditMembership({
      userId: delayedUser,
      operationId: newerRenewId,
      action: 'renew',
      now: nextDay,
    });
    assert.equal(newerRenew.account.membership.expiresAt, '2026-10-09T03:00:00.000Z');
    const newerRevokeAt = new Date('2026-09-09T03:00:01.000Z');
    await revokeCreditMembership({
      userId: delayedUser,
      operationId: `test:newer-revoke:${suffix}`,
      now: newerRevokeAt,
      reason: 'newer operator command wins',
    });
    await assert.rejects(changeCreditMembership({
      userId: delayedUser,
      operationId: delayedOperationId,
      action: 'activate',
      now: newerRevokeAt,
    }), /newer membership action/);
    const afterStaleRetry = await getCreditAccount(delayedUser, newerRevokeAt);
    assert.equal(afterStaleRetry.balances.pro, 53_000);
    assert.equal(afterStaleRetry.membership.active, false);
    assert.equal(afterStaleRetry.membership.expiresAt, newerRevokeAt.toISOString());
    assert.equal(afterStaleRetry.membership.periodId, newerRenewId);
    assert.equal((await CreditOperation.findOne({ operationId: delayedOperationId }).lean())?.state, 'prepared');

    const expiryRefundUser = await createSyntheticUser('expiry-refund');
    const beforeKstMidnight = new Date('2026-09-08T14:59:00.000Z');
    const afterKstMidnight = new Date('2026-09-08T15:01:00.000Z');
    await getCreditAccount(expiryRefundUser, beforeKstMidnight);
    const expiryRefundOperation = `test:expiry-refund:${suffix}`;
    await reserveGenerationCredits({
      userId: expiryRefundUser,
      operationId: expiryRefundOperation,
      quote: turbo,
      now: beforeKstMidnight,
    });
    await commitCreditReservation(expiryRefundOperation, beforeKstMidnight);
    await refundCreditReservation(expiryRefundOperation, afterKstMidnight);
    const afterExpiredRefund = await getCreditAccount(expiryRefundUser, afterKstMidnight);
    assert.equal(afterExpiredRefund.balances.ordinary, 1_000);
    assert.equal(afterExpiredRefund.balances.compensation, 100);

    const legacyId = new mongoose.Types.ObjectId('6a166bd07df2228b0227cecd');
    await User.deleteOne({ _id: legacyId });
    await CreditWallet.deleteOne({ userId: legacyId });
    await CreditOperation.deleteMany({ userId: legacyId });
    await User.create({
      _id: legacyId,
      username: `credits_legacy_${suffix}`,
      password: 'synthetic-not-a-real-password',
      role: 'pro',
    });
    userIds.push(legacyId);
    process.env.CREDITS_MIGRATION_MODE = 'apply';
    process.env.CREDITS_MIGRATION_CONFIRM = 'APPLY_LEGACY_PRO_20260908';
    process.env.CREDITS_MIGRATION_BACKUP_ID = `synthetic-backup-${suffix}`;
    process.env.CREDITS_CUTOVER_AT = now.toISOString();
    const migrationOperationId = `migration:legacy-pro:20260908:${legacyId}`;
    let migrationInjected = false;
    setCreditEngineTestHooksForTests({
      afterWalletCas: ({ operationId, phase }) => {
        if (!migrationInjected && operationId === migrationOperationId && phase === 'membership') {
          migrationInjected = true;
          throw new Error('injected-after-migration-wallet-cas');
        }
      },
    });
    await assert.rejects(applyLegacyProMigration20260908(), /injected-after-migration-wallet-cas/);
    setCreditEngineTestHooksForTests({});
    const migrationPlan = await applyLegacyProMigration20260908();
    assert.equal(migrationPlan.pending, 0);
    const migrated = await getCreditAccount(String(legacyId), now);
    assert.equal(migrated.balances.ordinary, 0);
    assert.equal(migrated.balances.pro, 53_000);
  } finally {
    setCreditEngineTestHooksForTests({});
    delete process.env.CREDITS_ENABLE_TEST_HOOKS;
    delete process.env.CREDITS_MIGRATION_MODE;
    delete process.env.CREDITS_MIGRATION_CONFIRM;
    delete process.env.CREDITS_MIGRATION_BACKUP_ID;
    delete process.env.CREDITS_CUTOVER_AT;
    // Delete only documents linked to this run's exact synthetic user IDs.
    await CreditOperation.deleteMany({ userId: { $in: userIds } });
    await CreditWallet.deleteMany({ userId: { $in: userIds } });
    await User.deleteMany({ _id: { $in: userIds }, username: { $regex: suffix } });
    await mongoose.disconnect();
  }
});
