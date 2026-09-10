// 사용량/동시성 제한 관리 라이브러리
//
// - KST 자정 기준 일일 카운터
// - 동시성 1 (admin 제외)
// - 5분 inFlight 타임아웃 (스턱 방지)
// - admin 무제한

import User from '@/models/User';

// ─── 한도 정의 ───
export const DAILY_LIMIT = 10;
export const INFLIGHT_TIMEOUT_MS = 5 * 60 * 1000;  // 5분

/**
 * 현재 시각 기준 "다음 KST 자정"을 UTC Date로 반환
 *
 * KST = UTC+9
 * 다음 KST 00:00 = 다음 UTC 15:00 (또는 14:00 — 서머타임 한국은 없음)
 *
 * 예: 현재 KST 14:30 (UTC 05:30) → 다음 KST 00:00 = 오늘 UTC 15:00
 * 예: 현재 KST 23:30 (UTC 14:30) → 다음 KST 00:00 = 오늘 UTC 15:00
 * 예: 현재 KST 00:30 (UTC 15:30) → 다음 KST 00:00 = 내일 UTC 15:00
 */
export function getNextKstMidnight(from: Date = new Date()): Date {
  // KST 시간으로 변환 (UTC + 9시간)
  const kstNow = new Date(from.getTime() + 9 * 60 * 60 * 1000);

  // KST 기준 "내일 00:00:00" 계산
  const kstTomorrow = new Date(kstNow);
  kstTomorrow.setUTCHours(0, 0, 0, 0);
  kstTomorrow.setUTCDate(kstTomorrow.getUTCDate() + 1);

  // 다시 UTC로 (KST → UTC : -9시간)
  return new Date(kstTomorrow.getTime() - 9 * 60 * 60 * 1000);
}

/**
 * 사용량 체크 결과
 */
export interface QuotaCheckResult {
  ok: boolean;
  reason?: 'DAILY_LIMIT' | 'IN_FLIGHT';
  message?: string;
  resetAt?: Date;
  dailyCount: number;
  dailyLimit: number;          // admin은 -1 (무제한)
  isAdmin: boolean;
}

/**
 * 사용량 정보만 조회 (체크하지 않고)
 */
export async function getUsageInfo(userId: string): Promise<QuotaCheckResult | null> {
  const user = await User.findById(userId);
  if (!user) return null;

  const isAdmin = user.role === 'admin';
  const now = new Date();

  // 일일 리셋 시점 지났으면 리셋
  if (user.dailyResetAt && now >= user.dailyResetAt) {
    user.dailyCount = 0;
    user.dailyResetAt = getNextKstMidnight(now);
    await user.save();
  } else if (!user.dailyResetAt) {
    user.dailyResetAt = getNextKstMidnight(now);
    await user.save();
  }

  return {
    ok: true,
    dailyCount: user.dailyCount,
    dailyLimit: isAdmin ? -1 : DAILY_LIMIT,
    isAdmin,
    resetAt: user.dailyResetAt,
  };
}

/**
 * 사용량 + 동시성 체크 후 inFlight 잡기 (atomic)
 * 통과 시 반드시 releaseSlot 또는 commitUsage 호출해야 함
 */
export async function tryAcquireSlot(userId: string): Promise<QuotaCheckResult> {
  const user = await User.findById(userId);
  if (!user) {
    return {
      ok: false,
      reason: 'IN_FLIGHT',
      message: '사용자를 찾을 수 없습니다',
      dailyCount: 0,
      dailyLimit: DAILY_LIMIT,
      isAdmin: false,
    };
  }

  const isAdmin = user.role === 'admin';
  const now = new Date();

  // ─── 1. 일일 리셋 확인 ───
  if (user.dailyResetAt && now >= user.dailyResetAt) {
    user.dailyCount = 0;
    user.dailyResetAt = getNextKstMidnight(now);
  } else if (!user.dailyResetAt) {
    user.dailyResetAt = getNextKstMidnight(now);
  }

  // ─── 2. 일일 한도 체크 (admin 제외) ───
  if (!isAdmin && user.dailyCount >= DAILY_LIMIT) {
    await user.save();  // 리셋 시간 업데이트
    return {
      ok: false,
      reason: 'DAILY_LIMIT',
      message: `오늘 한도(${DAILY_LIMIT}/${DAILY_LIMIT})를 모두 사용하셨습니다. 자정에 리셋됩니다.`,
      resetAt: user.dailyResetAt,
      dailyCount: user.dailyCount,
      dailyLimit: DAILY_LIMIT,
      isAdmin: false,
    };
  }

  // ─── 3. 동시성 체크 (admin 제외) ───
  if (!isAdmin && user.inFlight) {
    // 5분 이상 진행 중이면 스턱으로 간주, 강제 해제
    const stuck = user.inFlightSince &&
      (now.getTime() - user.inFlightSince.getTime() > INFLIGHT_TIMEOUT_MS);

    if (!stuck) {
      return {
        ok: false,
        reason: 'IN_FLIGHT',
        message: '이미 진행 중인 요청이 있습니다',
        dailyCount: user.dailyCount,
        dailyLimit: DAILY_LIMIT,
        isAdmin: false,
        resetAt: user.dailyResetAt,
      };
    }
    // 스턱이면 통과 (아래에서 inFlight 재설정)
  }

  // ─── 4. 슬롯 획득 (inFlight = true, admin도 추적은 함) ───
  user.inFlight = true;
  user.inFlightSince = now;
  await user.save();

  return {
    ok: true,
    dailyCount: user.dailyCount,
    dailyLimit: isAdmin ? -1 : DAILY_LIMIT,
    isAdmin,
    resetAt: user.dailyResetAt,
  };
}

/**
 * 슬롯 해제 + 카운터 증가 (성공 시)
 */
export async function commitUsage(userId: string): Promise<void> {
  const user = await User.findById(userId);
  if (!user) return;

  user.inFlight = false;
  user.inFlightSince = null;
  user.dailyCount += 1;
  user.totalCount += 1;
  await user.save();
}

/**
 * 슬롯만 해제 (실패 시 — 카운터 증가 없음)
 */
export async function releaseSlot(userId: string): Promise<void> {
  const user = await User.findById(userId);
  if (!user) return;

  user.inFlight = false;
  user.inFlightSince = null;
  await user.save();
}
