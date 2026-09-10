import mongoose from 'mongoose';
import User from '@/models/User';
import CreditWallet from '@/models/CreditWallet';
import CreditOperation from '@/models/CreditOperation';
import { changeCreditMembership, getKstDay } from '@/lib/credits-engine';

export const LEGACY_PRO_MIGRATION_IDS_20260908 = [
  '6a166bd07df2228b0227cecd',
] as const;

const MIGRATION_OPERATION_PREFIX = 'migration:legacy-pro:20260908:';
const APPLY_CONFIRMATION = 'APPLY_LEGACY_PRO_20260908';

export interface LegacyProMigrationPlan {
  mode: 'dry-run' | 'apply';
  cutoverAt: string;
  expectedLegacyProCount: number;
  actualLegacyProCount: number;
  whitelistMatchesExactly: boolean;
  alreadyApplied: number;
  pending: number;
}

function requiredCutover(value: string | undefined): Date {
  if (!value) throw new Error('CREDITS_CUTOVER_AT is required');
  const cutover = new Date(value);
  if (!Number.isFinite(cutover.getTime()) || cutover.toISOString() !== value) {
    throw new Error('CREDITS_CUTOVER_AT must be an exact ISO-8601 UTC timestamp');
  }
  return cutover;
}

async function assertExactLegacyProWhitelist(): Promise<void> {
  const rows = await User.find({ role: 'pro' }).select('_id').lean<Array<{ _id: mongoose.Types.ObjectId }>>();
  const actual = rows.map((row) => String(row._id)).sort();
  const expected = [...LEGACY_PRO_MIGRATION_IDS_20260908].sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Legacy PRO whitelist/count assertion failed (${actual.length}/${expected.length})`);
  }
}

export async function planLegacyProMigration20260908(
  cutoverAt = requiredCutover(process.env.CREDITS_CUTOVER_AT)
): Promise<LegacyProMigrationPlan> {
  const rows = await User.find({ role: 'pro' }).select('_id').lean<Array<{ _id: mongoose.Types.ObjectId }>>();
  const actual = rows.map((row) => String(row._id)).sort();
  const expected = [...LEGACY_PRO_MIGRATION_IDS_20260908].sort();
  const operationIds = expected.map((id) => MIGRATION_OPERATION_PREFIX + id);
  const alreadyApplied = await CreditOperation.countDocuments({
    operationId: { $in: operationIds },
    kind: 'membership',
    state: 'applied',
  });
  return {
    mode: process.env.CREDITS_MIGRATION_MODE === 'apply' ? 'apply' : 'dry-run',
    cutoverAt: cutoverAt.toISOString(),
    expectedLegacyProCount: expected.length,
    actualLegacyProCount: actual.length,
    whitelistMatchesExactly: JSON.stringify(actual) === JSON.stringify(expected),
    alreadyApplied,
    pending: expected.length - alreadyApplied,
  };
}

export async function applyLegacyProMigration20260908(): Promise<LegacyProMigrationPlan> {
  if (process.env.CREDITS_MIGRATION_MODE !== 'apply'
      || process.env.CREDITS_MIGRATION_CONFIRM !== APPLY_CONFIRMATION) {
    throw new Error('Migration is dry-run unless both apply mode and exact confirmation are set');
  }
  if (!process.env.CREDITS_MIGRATION_BACKUP_ID?.trim()) {
    throw new Error('A verified pre-cutover backup ID is required');
  }
  const cutoverAt = requiredCutover(process.env.CREDITS_CUTOVER_AT);
  await assertExactLegacyProWhitelist();
  await Promise.all([CreditWallet.init(), CreditOperation.init()]);

  // No User fields are changed: legacy role and daily/total generation statistics remain intact.
  for (const userId of LEGACY_PRO_MIGRATION_IDS_20260908) {
    const existingWallet = await CreditWallet.findOne({ userId })
      .select('membershipStartedAt membershipExpiresAt ordinaryBalance proBalance compensationBalance walletVersion lastOrdinaryGrantKstDay lastMutation')
      .lean<{
        membershipStartedAt?: Date | null;
        membershipExpiresAt?: Date | null;
        ordinaryBalance?: number;
        proBalance?: number;
        compensationBalance?: number;
        walletVersion?: number;
        lastOrdinaryGrantKstDay?: string | null;
        lastMutation?: { operationId?: string; phase?: string } | null;
      }>();
    const existingOperation = await CreditOperation.findOne({
      operationId: MIGRATION_OPERATION_PREFIX + userId,
    }).select('state').lean<{ state?: string }>();
    const migrationOperationId = MIGRATION_OPERATION_PREFIX + userId;
    if (existingWallet?.membershipStartedAt && existingOperation?.state !== 'applied') {
      const recoverableAppliedMarker = existingOperation?.state === 'prepared'
        && existingWallet.lastMutation?.operationId === migrationOperationId
        && existingWallet.lastMutation?.phase === 'membership';
      if (!recoverableAppliedMarker) {
        throw new Error(`Refusing to overwrite an unrecognized membership for ${userId}`);
      }
    }
    if (!existingOperation) {
      if (existingWallet) {
        const recognizedSeed = !existingWallet.membershipStartedAt
          && !existingWallet.membershipExpiresAt
          && (existingWallet.ordinaryBalance ?? 0) === 0
          && (existingWallet.proBalance ?? 0) === 0
          && (existingWallet.compensationBalance ?? 0) === 0
          && (existingWallet.walletVersion ?? 0) === 0
          && existingWallet.lastOrdinaryGrantKstDay === getKstDay(cutoverAt);
        if (!recognizedSeed) {
          throw new Error(`Legacy PRO wallet must not be touched before migration: ${userId}`);
        }
      }
      // This legacy account was already PRO at cutover, so mark the ordinary
      // cutover grant as intentionally skipped. No balance is deleted or reset.
      if (!existingWallet) {
        await CreditWallet.findOneAndUpdate(
          { userId },
          {
            $setOnInsert: {
              userId,
              schemaVersion: 1,
              ordinaryBalance: 0,
              proBalance: 0,
              compensationBalance: 0,
              walletVersion: 0,
              lastOrdinaryGrantKstDay: getKstDay(cutoverAt),
            },
          },
          { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
        );
      }
    }
    await changeCreditMembership({
      userId,
      operationId: MIGRATION_OPERATION_PREFIX + userId,
      action: 'activate',
      now: cutoverAt,
    });
  }
  return planLegacyProMigration20260908(cutoverAt);
}
