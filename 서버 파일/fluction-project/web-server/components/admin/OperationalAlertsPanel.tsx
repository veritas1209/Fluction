'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

interface Alert {
  fingerprint: string;
  status: 'firing' | 'resolved';
  severity: 'info' | 'warning' | 'critical';
  alertName: string;
  instance: string;
  summary: string;
  description: string;
  startsAt: string | null;
  lastReceivedAt: string;
  acknowledged: boolean;
}

export default function OperationalAlertsPanel() {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/alerts?limit=50', { cache: 'no-store' });
      if (!response.ok) throw new Error('운영 경보 조회 실패');
      const data = await response.json();
      setAlerts(data.alerts ?? []);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : '운영 경보 조회 실패');
    }
  }, []);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 15000);
    return () => window.clearInterval(timer);
  }, [load]);

  const firing = useMemo(() => alerts.filter((alert) => alert.status === 'firing'), [alerts]);
  const visible = useMemo(() => [
    ...firing,
    ...alerts.filter((alert) => alert.status === 'resolved').slice(0, 5),
  ], [alerts, firing]);

  const acknowledge = async (alert: Alert) => {
    await fetch('/api/admin/alerts', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fingerprint: alert.fingerprint,
        acknowledged: !alert.acknowledged,
      }),
    });
    await load();
  };

  const criticalCount = firing.filter((alert) => alert.severity === 'critical').length;
  return (
    <section className="glass-card" style={{
      padding: '1.25rem',
      marginBottom: '1.5rem',
      borderColor: criticalCount ? 'rgba(248, 113, 113, 0.6)' : 'rgba(var(--accent-highlight-rgb), 0.38)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', alignItems: 'center' }}>
        <div>
          <h2 style={{ fontSize: '1.15rem', marginBottom: '0.25rem' }}>운영 경보</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>
            활성 {firing.length}건 · Critical {criticalCount}건 · 15초마다 자동 갱신
          </p>
        </div>
        <button className="btn-ghost" onClick={load} style={{ padding: '0.45rem 0.8rem' }}>새로고침</button>
      </div>

      {error && <p style={{ color: '#f87171', marginTop: '0.8rem' }}>{error}</p>}
      {!error && visible.length === 0 && (
        <p style={{ color: 'var(--accent-highlight-glow)', marginTop: '0.9rem' }}>
          현재 수집된 운영 경보가 없습니다.
        </p>
      )}
      <div style={{ marginTop: '0.8rem', display: 'grid', gap: '0.6rem' }}>
        {visible.map((alert) => {
          const color = alert.severity === 'critical'
            ? '#f87171'
            : alert.severity === 'warning' ? '#fbbf24' : '#60a5fa';
          return (
            <article key={alert.fingerprint} className="tech-list-row" style={{
              padding: '0.75rem',
              border: '1px solid var(--border-subtle)',
              borderLeft: `4px solid ${alert.status === 'resolved' ? 'var(--accent-highlight)' : color}`,
              borderRadius: '8px',
              opacity: alert.status === 'resolved' ? 0.65 : 1,
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
                <strong>{alert.alertName} · {alert.instance || 'unknown'}</strong>
                <span style={{ color, fontSize: '0.76rem', textTransform: 'uppercase' }}>
                  {alert.status} / {alert.severity}
                </span>
              </div>
              <p style={{ marginTop: '0.35rem', fontSize: '0.86rem' }}>
                {alert.summary || alert.description || '상세 설명 없음'}
              </p>
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.5rem',
                marginTop: '0.45rem',
                color: 'var(--text-muted)',
                fontSize: '0.72rem',
              }}>
                <span>{new Date(alert.lastReceivedAt).toLocaleString('ko-KR')}</span>
                {alert.status === 'firing' && (
                  <button className="btn-ghost" onClick={() => acknowledge(alert)}
                    style={{ padding: '0.25rem 0.55rem', fontSize: '0.72rem' }}>
                    {alert.acknowledged ? '확인 취소' : '확인 처리'}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
