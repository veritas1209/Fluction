import { createHmac } from 'node:crypto';
import AuthRecoveryThrottle from '@/models/AuthRecoveryThrottle';
import { recoveryIp } from './account-recovery';

export async function allowUsernameCheck(headers: Headers, now = Date.now()) {
  const pepper = process.env.ACCOUNT_RECOVERY_PEPPER;
  if (!pepper) throw new Error('Authentication throttle secret is required');
  const ipHash = createHmac('sha256', pepper).update(recoveryIp(headers)).digest('hex');
  await AuthRecoveryThrottle.init();
  for (const [duration, limit] of [[60_000,30],[3_600_000,200]]) {
    const bucket = Math.floor(now/duration);
    const key = createHmac('sha256',pepper).update(`username-check:${duration}:${bucket}:${ipHash}`).digest('hex');
    try {
      await AuthRecoveryThrottle.findOneAndUpdate({key,count:{$lt:limit}},
        {$inc:{count:1},$setOnInsert:{expiresAt:new Date((bucket+2)*duration)}},
        {upsert:true,returnDocument:'after',setDefaultsOnInsert:false});
    } catch(error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 11000) return false;
      throw error;
    }
  }
  return true;
}
