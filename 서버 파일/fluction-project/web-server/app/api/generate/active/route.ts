import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import GenerationRequest from '@/models/GenerationRequest';

export async function GET(req: NextRequest) {
  try {
    const token = req.cookies.get('session')?.value;
    if (!token) return new NextResponse(null, { status: 401 });
    const user = await verifyToken(token) as { userId: string };
    await connectDB();
    let active = await GenerationRequest.findOne({ userId: user.userId,
      state: { $in: ['prepared','reserved','dispatching','submitting','accepted','verifying','closing'] },
      createdAt: { $gte: new Date(Date.now() - 24 * 3600_000) },
    }).sort({ createdAt: -1 }).select('operationId state ratio quality').lean();
    active ||= await GenerationRequest.findOne({ userId: user.userId, state: 'delivered',
      deliveryVerifiedAt: { $gte: new Date(Date.now() - 30 * 60_000) },
    }).sort({ deliveryVerifiedAt: -1 }).select('operationId state ratio quality').lean();
    return NextResponse.json({ request: active ? { requestId: active.operationId, state: active.state,
      ratio: active.ratio, quality: active.quality } : null }, { headers: { 'Cache-Control': 'no-store' } });
  } catch { return new NextResponse(null, { status: 503 }); }
}
