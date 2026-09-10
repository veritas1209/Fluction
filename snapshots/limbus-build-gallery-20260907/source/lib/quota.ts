import User from '@/models/User';

export type UserRole = 'user' | 'pro' | 'admin';

export interface RolePolicy {
  dailyLimit: number;
  maxConcurrent: number;
  queuePriority: number;
}

export const ROLE_POLICIES: Record<UserRole, RolePolicy> = {
  user: { dailyLimit: 10, maxConcurrent: 1, queuePriority: 0 },
  pro: { dailyLimit: 50, maxConcurrent: 2, queuePriority: 10 },
  admin: { dailyLimit: -1, maxConcurrent: 4, queuePriority: 20 },
};

export const INFLIGHT_TIMEOUT_MS = 7 * 60 * 1000;

export function getRolePolicy(role: string): RolePolicy {
  return ROLE_POLICIES[role as UserRole] ?? ROLE_POLICIES.user;
}

export function getNextKstMidnight(from: Date = new Date()): Date {
  const kstNow = new Date(from.getTime() + 9 * 60 * 60 * 1000);
  const kstTomorrow = new Date(kstNow);
  kstTomorrow.setUTCHours(0, 0, 0, 0);
  kstTomorrow.setUTCDate(kstTomorrow.getUTCDate() + 1);
  return new Date(kstTomorrow.getTime() - 9 * 60 * 60 * 1000);
}

interface QuotaUser {
  role?: string;
  dailyCount?: number;
  dailyResetAt?: Date | null;
  inFlight?: boolean;
  inFlightSince?: Date | null;
  inFlightCount?: number;
}

export interface QuotaCheckResult {
  ok: boolean;
  reason?: 'DAILY_LIMIT' | 'IN_FLIGHT';
  message?: string;
  resetAt?: Date;
  dailyCount: number;
  dailyLimit: number;
  isAdmin: boolean;
  role: UserRole;
  maxConcurrent: number;
  inFlightCount: number;
  queuePriority: number;
}

function roleOf(user: QuotaUser): UserRole {
  return user.role === 'pro' || user.role === 'admin' ? user.role : 'user';
}

async function normalizeUserState(userId: string, now: Date): Promise<QuotaUser | null> {
  let user = await User.findById(userId)
    .select('role dailyCount dailyResetAt inFlight inFlightSince inFlightCount')
    .lean<QuotaUser>();
  if (!user) return null;

  const normalizedRole = roleOf(user);
  if (user.role !== normalizedRole) {
    await User.updateOne({ _id: userId }, { $set: { role: normalizedRole } });
  }

  // 기존 boolean inFlight 문서를 카운터 방식으로 1회 호환 변환한다.
  if (user.inFlightCount === undefined || user.inFlightCount === null) {
    await User.updateOne(
      { _id: userId },
      { $set: { inFlightCount: user.inFlight ? 1 : 0 } }
    );
  }

  const resetAt = user.dailyResetAt ? new Date(user.dailyResetAt) : null;
  if (!resetAt || now >= resetAt) {
    await User.updateOne(
      { _id: userId },
      {
        $set: {
          dailyCount: 0,
          dailyResetAt: getNextKstMidnight(now),
        },
      }
    );
  }

  const staleBefore = new Date(now.getTime() - INFLIGHT_TIMEOUT_MS);
  await User.updateOne(
    {
      _id: userId,
      inFlightCount: { $gt: 0 },
      inFlightSince: { $lte: staleBefore },
    },
    {
      $set: {
        inFlightCount: 0,
        inFlight: false,
        inFlightSince: null,
      },
    }
  );

  user = await User.findById(userId)
    .select('role dailyCount dailyResetAt inFlight inFlightSince inFlightCount')
    .lean<QuotaUser>();
  return user;
}

function resultFor(user: QuotaUser, ok = true): QuotaCheckResult {
  const role = roleOf(user);
  const policy = getRolePolicy(role);
  return {
    ok,
    dailyCount: user.dailyCount ?? 0,
    dailyLimit: policy.dailyLimit,
    isAdmin: role === 'admin',
    role,
    maxConcurrent: policy.maxConcurrent,
    inFlightCount: user.inFlightCount ?? 0,
    queuePriority: policy.queuePriority,
    resetAt: user.dailyResetAt ?? undefined,
  };
}

export async function getUsageInfo(userId: string): Promise<QuotaCheckResult | null> {
  const user = await normalizeUserState(userId, new Date());
  return user ? resultFor(user) : null;
}

export async function tryAcquireSlot(userId: string): Promise<QuotaCheckResult> {
  const now = new Date();
  const prepared = await normalizeUserState(userId, now);
  if (!prepared) {
    return {
      ...resultFor({}, false),
      reason: 'IN_FLIGHT',
      message: '사용자를 찾을 수 없습니다',
    };
  }

  const role = roleOf(prepared);
  const policy = getRolePolicy(role);
  const currentInFlight = { $ifNull: ['$inFlightCount', 0] };
  const capacityConditions: Record<string, unknown>[] = [
    { $lt: [currentInFlight, policy.maxConcurrent] },
  ];
  if (policy.dailyLimit >= 0) {
    capacityConditions.push({
      $lt: [
        { $add: [{ $ifNull: ['$dailyCount', 0] }, currentInFlight] },
        policy.dailyLimit,
      ],
    });
  }

  const acquired = await User.findOneAndUpdate(
    {
      _id: userId,
      role,
      $expr: { $and: capacityConditions },
    },
    [
      {
        $set: {
          inFlightCount: { $add: [currentInFlight, 1] },
          inFlight: true,
          inFlightSince: {
            $cond: [
              { $eq: [currentInFlight, 0] },
              now,
              { $ifNull: ['$inFlightSince', now] },
            ],
          },
        },
      },
    ],
    { returnDocument: 'after', updatePipeline: true }
  ).lean<QuotaUser>();

  if (acquired) return resultFor(acquired);

  const latest = await normalizeUserState(userId, now);
  if (!latest) {
    return {
      ...resultFor({}, false),
      reason: 'IN_FLIGHT',
      message: '사용자를 찾을 수 없습니다',
    };
  }
  const latestPolicy = getRolePolicy(roleOf(latest));
  const reservedUsage = (latest.dailyCount ?? 0) + (latest.inFlightCount ?? 0);
  if (latestPolicy.dailyLimit >= 0 && reservedUsage >= latestPolicy.dailyLimit) {
    return {
      ...resultFor(latest, false),
      reason: 'DAILY_LIMIT',
      message: `오늘 한도(${latestPolicy.dailyLimit}/${latestPolicy.dailyLimit})를 모두 사용하셨습니다. 자정에 리셋됩니다.`,
    };
  }
  return {
    ...resultFor(latest, false),
    reason: 'IN_FLIGHT',
    message: `동시에 최대 ${latestPolicy.maxConcurrent}건까지 생성할 수 있습니다.`,
  };
}

function remainingInFlightExpression() {
  return {
    $max: [
      { $subtract: [{ $ifNull: ['$inFlightCount', 0] }, 1] },
      0,
    ],
  };
}

export async function commitUsage(userId: string): Promise<void> {
  const remaining = remainingInFlightExpression();
  await User.updateOne(
    { _id: userId },
    [
      {
        $set: {
          dailyCount: { $add: [{ $ifNull: ['$dailyCount', 0] }, 1] },
          totalCount: { $add: [{ $ifNull: ['$totalCount', 0] }, 1] },
          inFlightCount: remaining,
          inFlight: { $gt: [remaining, 0] },
          inFlightSince: {
            $cond: [{ $gt: [remaining, 0] }, '$inFlightSince', null],
          },
        },
      },
    ],
    { updatePipeline: true }
  );
}

export async function releaseSlot(userId: string): Promise<void> {
  const remaining = remainingInFlightExpression();
  await User.updateOne(
    { _id: userId },
    [
      {
        $set: {
          inFlightCount: remaining,
          inFlight: { $gt: [remaining, 0] },
          inFlightSince: {
            $cond: [{ $gt: [remaining, 0] }, '$inFlightSince', null],
          },
        },
      },
    ],
    { updatePipeline: true }
  );
}

// GPU 생성은 끝났지만 브라우저가 결과 이미지를 한 장도 받지 못한 경우에만 사용한다.
// $max로 0 미만 감소를 막고, 호출 측에서 jobId 기준 1회성 보장을 담당한다.
export async function refundUsage(userId: string): Promise<void> {
  await User.updateOne(
    { _id: userId },
    [
      {
        $set: {
          dailyCount: {
            $max: [
              { $subtract: [{ $ifNull: ['$dailyCount', 0] }, 1] },
              0,
            ],
          },
          totalCount: {
            $max: [
              { $subtract: [{ $ifNull: ['$totalCount', 0] }, 1] },
              0,
            ],
          },
        },
      },
    ],
    { updatePipeline: true }
  );
}
