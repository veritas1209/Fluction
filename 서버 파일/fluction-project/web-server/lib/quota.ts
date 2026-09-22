import User from '@/models/User';
export type UserRole = 'user' | 'pro' | 'admin';
export interface RolePolicy { dailyLimit: number; maxConcurrent: number; queuePriority: number }
export const ROLE_POLICIES: Record<UserRole, RolePolicy> = {
  user: { dailyLimit: -1, maxConcurrent: 1, queuePriority: 0 },
  pro: { dailyLimit: -1, maxConcurrent: 2, queuePriority: 10 },
  admin: { dailyLimit: -1, maxConcurrent: 4, queuePriority: 20 },
};
interface QuotaUser {
  role?: string; dailyCount?: number; dailyResetAt?: Date | null;
  inFlight?: boolean; inFlightSince?: Date | null; inFlightCount?: number;
  activeGenerationRequestIds?: string[];
}
export interface QuotaCheckResult {
  ok: boolean; reason?: 'IN_FLIGHT'; message?: string; resetAt?: Date;
  dailyCount: number; dailyLimit: number; isAdmin: boolean; role: UserRole;
  maxConcurrent: number; inFlightCount: number; queuePriority: number;
}
export function getRolePolicy(role: string): RolePolicy {
  return ROLE_POLICIES[role as UserRole] ?? ROLE_POLICIES.user;
}
export function getNextKstMidnight(from: Date = new Date()): Date {
  const value = new Date(from.getTime() + 9 * 3600000);
  value.setUTCHours(0, 0, 0, 0);
  value.setUTCDate(value.getUTCDate() + 1);
  return new Date(value.getTime() - 9 * 3600000);
}
function roleOf(user: QuotaUser): UserRole {
  return user.role === 'pro' || user.role === 'admin' ? user.role : 'user';
}
function result(user: QuotaUser, ok = true, forced?: UserRole): QuotaCheckResult {
  const role = forced ?? roleOf(user), policy = getRolePolicy(role);
  const active = user.activeGenerationRequestIds?.length ?? user.inFlightCount ?? (user.inFlight ? 1 : 0);
  return {
    ok, dailyCount: user.dailyCount ?? 0, dailyLimit: -1, isAdmin: role === 'admin', role,
    maxConcurrent: policy.maxConcurrent, inFlightCount: active, queuePriority: policy.queuePriority,
    resetAt: user.dailyResetAt ?? undefined,
  };
}
async function read(userId: string) {
  return User.findById(userId)
    .select('role dailyCount dailyResetAt inFlight inFlightSince inFlightCount activeGenerationRequestIds')
    .lean<QuotaUser>();
}
export async function getUsageInfo(userId: string): Promise<QuotaCheckResult | null> {
  const user = await read(userId);
  return user ? result(user) : null;
}
export async function tryAcquireSlot(userId: string, effectiveRole?: UserRole, operationId?: string): Promise<QuotaCheckResult> {
  const current = await read(userId);
  if (!current) return { ...result({}, false, effectiveRole), reason: 'IN_FLIGHT', message: 'User not found' };
  const role = effectiveRole ?? roleOf(current), policy = getRolePolicy(role);
  if (operationId) {
    const ids = { $ifNull: ['$activeGenerationRequestIds', []] };
    const acquired = await User.findOneAndUpdate(
      { _id: userId, $expr: { $or: [
        { $in: [operationId, ids] }, { $lt: [{ $size: ids }, policy.maxConcurrent] },
      ] } },
      [{ $set: {
        activeGenerationRequestIds: { $setUnion: [ids, [operationId]] },
        inFlight: true,
        inFlightSince: { $ifNull: ['$inFlightSince', new Date()] },
        inFlightCount: { $size: { $setUnion: [ids, [operationId]] } },
      } }],
      { returnDocument: 'after', updatePipeline: true }
    ).lean<QuotaUser>();
    if (acquired) return result(acquired, true, role);
    return { ...result((await read(userId)) ?? current, false, role), reason: 'IN_FLIGHT',
      message: `Up to ${policy.maxConcurrent} generations may run concurrently.` };
  }
  const count = { $ifNull: ['$inFlightCount', 0] };
  const acquired = await User.findOneAndUpdate(
    { _id: userId, $expr: { $lt: [count, policy.maxConcurrent] } },
    [{ $set: { inFlightCount: { $add: [count, 1] }, inFlight: true,
      inFlightSince: { $ifNull: ['$inFlightSince', new Date()] } } }],
    { returnDocument: 'after', updatePipeline: true }
  ).lean<QuotaUser>();
  return acquired ? result(acquired, true, role) : {
    ...result((await read(userId)) ?? current, false, role), reason: 'IN_FLIGHT',
    message: `Up to ${policy.maxConcurrent} generations may run concurrently.`,
  };
}
function remaining() { return { $max: [{ $subtract: [{ $ifNull: ['$inFlightCount', 0] }, 1] }, 0] }; }
function usageIncrement(now: Date) {
  const resetAt = { $ifNull: ['$dailyResetAt', null] };
  const resetExpired = { $or: [{ $eq: [resetAt, null] }, { $lte: [resetAt, now] }] };
  return {
    dailyCount: {
      $cond: [resetExpired, 1, { $add: [{ $ifNull: ['$dailyCount', 0] }, 1] }],
    },
    dailyResetAt: { $cond: [resetExpired, getNextKstMidnight(now), '$dailyResetAt'] },
    totalCount: { $add: [{ $ifNull: ['$totalCount', 0] }, 1] },
  };
}
export async function commitUsage(userId: string, operationId?: string): Promise<void> {
  const usage = usageIncrement(new Date());
  if (operationId) {
    const ids = { $ifNull: ['$activeGenerationRequestIds', []] };
    const next = { $filter: { input: ids, as: 'id', cond: { $ne: ['$$id', operationId] } } };
    await User.updateOne(
      { _id: userId, activeGenerationRequestIds: operationId },
      [{ $set: {
        activeGenerationRequestIds: next, inFlightCount: { $size: next },
        inFlight: { $gt: [{ $size: next }, 0] },
        inFlightSince: { $cond: [{ $gt: [{ $size: next }, 0] }, '$inFlightSince', null] },
        ...usage,
      } }],
      { updatePipeline: true }
    );
    return;
  }
  const next = remaining();
  await User.updateOne({ _id: userId }, [{ $set: {
    inFlightCount: next, inFlight: { $gt: [next, 0] },
    inFlightSince: { $cond: [{ $gt: [next, 0] }, '$inFlightSince', null] },
    ...usage,
  } }], { updatePipeline: true });
}
export async function releaseSlot(userId: string, operationId?: string): Promise<void> {
  if (operationId) {
    const ids = { $ifNull: ['$activeGenerationRequestIds', []] };
    const next = { $filter: { input: ids, as: 'id', cond: { $ne: ['$$id', operationId] } } };
    await User.updateOne(
      { _id: userId, activeGenerationRequestIds: operationId },
      [{ $set: {
        activeGenerationRequestIds: next, inFlightCount: { $size: next },
        inFlight: { $gt: [{ $size: next }, 0] },
        inFlightSince: { $cond: [{ $gt: [{ $size: next }, 0] }, '$inFlightSince', null] },
      } }],
      { updatePipeline: true }
    );
    return;
  }
  const next = remaining();
  await User.updateOne({ _id: userId }, [{ $set: {
    inFlightCount: next, inFlight: { $gt: [next, 0] },
    inFlightSince: { $cond: [{ $gt: [next, 0] }, '$inFlightSince', null] },
  } }], { updatePipeline: true });
}
export async function refundUsage(userId: string): Promise<void> {
  await User.updateOne({ _id: userId }, [{ $set: {
    dailyCount: { $max: [{ $subtract: [{ $ifNull: ['$dailyCount', 0] }, 1] }, 0] },
    totalCount: { $max: [{ $subtract: [{ $ifNull: ['$totalCount', 0] }, 1] }, 0] },
  } }], { updatePipeline: true });
}
