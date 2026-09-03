import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import OperationalAlert from '@/models/OperationalAlert';
import User from '@/models/User';

async function requireAdmin(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return null;
  try {
    const payload = await verifyToken(token) as { userId: string };
    await connectDB();
    const user = await User.findById(payload.userId).select('role').lean<{ role: string }>();
    return user?.role === 'admin' ? payload : null;
  } catch {
    return null;
  }
}

function notFound() {
  return new NextResponse(null, { status: 404 });
}

export async function GET(req: NextRequest) {
  if (!await requireAdmin(req)) return notFound();
  const limit = Math.min(100, Math.max(1, Number(new URL(req.url).searchParams.get('limit')) || 50));
  const alerts = await OperationalAlert.find({})
    .sort({ status: 1, severity: 1, lastReceivedAt: -1 })
    .limit(limit)
    .lean();
  return NextResponse.json({
    alerts: alerts.map((alert) => ({
      id: String(alert._id),
      fingerprint: alert.fingerprint,
      status: alert.status,
      severity: alert.severity,
      alertName: alert.alertName,
      instance: alert.instance,
      summary: alert.summary,
      description: alert.description,
      startsAt: alert.startsAt,
      endsAt: alert.endsAt,
      lastReceivedAt: alert.lastReceivedAt,
      acknowledged: alert.acknowledged,
    })),
  });
}

export async function PATCH(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return notFound();
  const body = await req.json() as { fingerprint?: string; acknowledged?: boolean };
  if (!body.fingerprint || typeof body.acknowledged !== 'boolean') {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }

  const updated = await OperationalAlert.findOneAndUpdate(
    { fingerprint: body.fingerprint },
    {
      $set: {
        acknowledged: body.acknowledged,
        acknowledgedAt: body.acknowledged ? new Date() : null,
        acknowledgedBy: body.acknowledged ? admin.userId : null,
      },
    },
    { returnDocument: 'after' }
  ).lean();
  if (!updated) return NextResponse.json({ error: 'Alert not found' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
