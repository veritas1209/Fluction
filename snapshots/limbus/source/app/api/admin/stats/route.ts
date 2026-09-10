// app/api/admin/stats/route.ts
//
// 통계 4개:
//  - 전체 사용자 수
//  - 오늘 가입자 수 (KST 기준)
//  - 오늘 생성 수 (모든 사용자의 dailyCount 합)
//  - 누적 생성 수 (모든 사용자의 totalCount 합)

import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import User from '@/models/User';
import CreditWallet from '@/models/CreditWallet';

function notFound() {
  return new NextResponse(null, { status: 404 });
}

async function requireAdmin(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return null;
  try {
    const payload = await verifyToken(token) as { userId: string; username: string };
    await connectDB();
    const userDoc = await User.findById(payload.userId).lean<{ role: string }>();
    if (!userDoc || userDoc.role !== 'admin') return null;
    return payload;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return notFound();

  try {
    await connectDB();

    // KST 기준 오늘 0시 (UTC -9시간 후가 KST이므로 UTC 기준으로 어제 15시)
    const now = new Date();
    const kstNow = new Date(now.getTime() + 9 * 60 * 60 * 1000);
    const kstMidnight = new Date(
      kstNow.getFullYear(),
      kstNow.getMonth(),
      kstNow.getDate()
    );
    const utcMidnight = new Date(kstMidnight.getTime() - 9 * 60 * 60 * 1000);

    // 병렬 쿼리
    const [totalUsers, todayUsers, sumResult, creditResult, activeProUsers, nextPro] = await Promise.all([
      User.countDocuments({}),
      User.countDocuments({ createdAt: { $gte: utcMidnight } }),
      User.aggregate([
        {
          $group: {
            _id: null,
            todayCount: {
              $sum: {
                $cond: [
                  { $gt: ['$dailyResetAt', new Date()] },
                   '$dailyCount',
                  0,
                ],
              },
            },
            totalCount: { $sum: '$totalCount' },
          },
        },
      ]),
      CreditWallet.aggregate([{ $group: {
        _id: null,
        ordinary: { $sum: '$ordinaryBalance' },
        pro: { $sum: '$proBalance' },
        compensation: { $sum: '$compensationBalance' },
      } }]),
      CreditWallet.countDocuments({ membershipExpiresAt: { $gt: now } }),
      CreditWallet.findOne({ membershipExpiresAt: { $gt: now } })
        .sort({ membershipExpiresAt: 1 }).select('membershipExpiresAt').lean(),
    ]);

    const todayCount = sumResult[0]?.todayCount ?? 0;
    const totalCount = sumResult[0]?.totalCount ?? 0;

    return NextResponse.json({
      totalUsers,
      todayUsers,
      todayCount,
      totalCount,
      credits: {
        ordinary: creditResult[0]?.ordinary ?? 0,
        pro: creditResult[0]?.pro ?? 0,
        compensation: creditResult[0]?.compensation ?? 0,
      },
      activeProUsers,
      nextProExpiry: nextPro?.membershipExpiresAt ?? null,
    });
  } catch (error) {
    console.error('[admin/stats]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
