import { createHash, timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import OperationalAlert from '@/models/OperationalAlert';

interface AlertmanagerAlert {
  status?: 'firing' | 'resolved';
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
  startsAt?: string;
  endsAt?: string;
  fingerprint?: string;
}

function authorized(req: NextRequest): boolean {
  const expected = process.env.MONITORING_WEBHOOK_TOKEN;
  if (!expected) return false;
  const supplied = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  return expectedBuffer.length === suppliedBuffer.length
    && timingSafeEqual(expectedBuffer, suppliedBuffer);
}

function safeSeverity(value?: string): 'info' | 'warning' | 'critical' {
  return value === 'critical' || value === 'info' ? value : 'warning';
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const payload = await req.json() as {
      status?: 'firing' | 'resolved';
      alerts?: AlertmanagerAlert[];
    };
    if (!Array.isArray(payload.alerts)) {
      return NextResponse.json({ error: 'Invalid Alertmanager payload' }, { status: 400 });
    }

    await connectDB();
    const now = new Date();
    await Promise.all(payload.alerts.slice(0, 100).map(async (alert) => {
      const labels = alert.labels ?? {};
      const annotations = alert.annotations ?? {};
      const status = alert.status ?? payload.status ?? 'firing';
      const fingerprint = alert.fingerprint
        || createHash('sha256').update(JSON.stringify(labels)).digest('hex');
      const update: Record<string, unknown> = {
        status,
        severity: safeSeverity(labels.severity),
        alertName: labels.alertname || 'UnknownAlert',
        instance: labels.instance || '',
        summary: annotations.summary || '',
        description: annotations.description || '',
        labels,
        annotations,
        startsAt: alert.startsAt ? new Date(alert.startsAt) : null,
        endsAt: status === 'resolved' && alert.endsAt ? new Date(alert.endsAt) : null,
        lastReceivedAt: now,
        purgeAt: status === 'resolved'
          ? new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
          : null,
      };

      const existing = await OperationalAlert.findOne({ fingerprint })
        .select('status')
        .lean<{ status?: 'firing' | 'resolved' }>();
      if (status === 'firing' && existing?.status === 'resolved') {
        update.acknowledged = false;
        update.acknowledgedAt = null;
        update.acknowledgedBy = null;
      }

      await OperationalAlert.findOneAndUpdate(
        { fingerprint },
        {
          $set: update,
          $setOnInsert: {
            fingerprint,
            acknowledged: false,
            acknowledgedAt: null,
            acknowledgedBy: null,
          },
        },
        { upsert: true, runValidators: true }
      );

      const log = {
        event: 'operational_alert',
        status,
        severity: safeSeverity(labels.severity),
        alertName: labels.alertname || 'UnknownAlert',
        instance: labels.instance || '',
        fingerprint,
      };
      if (status === 'firing') console.error(JSON.stringify(log));
      else console.info(JSON.stringify(log));
    }));

    return NextResponse.json({ ok: true, received: payload.alerts.length });
  } catch (error) {
    console.error('[monitoring/alerts]', error);
    return NextResponse.json({ error: 'Alert processing failed' }, { status: 500 });
  }
}
