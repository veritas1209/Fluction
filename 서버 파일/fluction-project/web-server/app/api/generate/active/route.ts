import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import GenerationRequest from '@/models/GenerationRequest';

export async function GET(req: NextRequest) {
  try {
    const token = req.cookies.get('session')?.value;
    if (!token) return new NextResponse(null, { status: 401 });
    const user = await verifyToken(token) as { userId: string };
    const requestId = req.nextUrl.searchParams.get('requestId');
    const headers = { 'Cache-Control': 'no-store' };
    // Old clients must not silently adopt work submitted by a different tab.
    if (!requestId) return NextResponse.json({ request: null }, { headers });
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
      return NextResponse.json({ error: 'Invalid requestId' }, { status: 400, headers });
    }
    await connectDB();
    const active = await GenerationRequest.findOne({ userId: user.userId, operationId: requestId })
      .select('operationId state ratio quality').lean();
    return NextResponse.json({ request: active ? { requestId: active.operationId, state: active.state,
      ratio: active.ratio, quality: active.quality } : null }, { headers });
  } catch { return new NextResponse(null, { status: 503 }); }
}
