'use client';

// app/admin/page.tsx
// 관리자 대시보드 — 통계 + 사용자 목록 + 액션

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Navbar from '@/components/Navbar';
import CosmicBackground from '@/components/CosmicBackground';
import ModerationPolicyPanel from '@/components/admin/ModerationPolicyPanel';
import OperationalAlertsPanel from '@/components/admin/OperationalAlertsPanel';

interface Stats {
  totalUsers: number;
  todayUsers: number;
  todayCount: number;
  totalCount: number;
}

interface AdminUser {
  id: string;
  username: string;
  email: string | null;
  role: 'user' | 'pro' | 'admin';
  dailyCount: number;
  dailyLimit: number;
  totalCount: number;
  inFlight: boolean;
  createdAt: string;
}

interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export default function AdminPage() {
  const router = useRouter();

  const [authChecking, setAuthChecking] = useState(true);
  const [stats, setStats] = useState<Stats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [error, setError] = useState('');

  // 인증 확인 + 데이터 로드
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/auth/me');
        if (!res.ok) {
          router.replace('/');
          return;
        }
        const data = await res.json();
        if (data?.role !== 'admin') {
          router.replace('/');
          return;
        }
        setAuthChecking(false);
      } catch {
        router.replace('/');
      }
    })();
  }, [router]);

  // 통계 로드
  const loadStats = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/stats');
      if (!res.ok) return;
      const data = await res.json();
      setStats(data);
    } catch {}
  }, []);

  // 사용자 목록 로드
  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
      });
      if (query) params.set('q', query);

      const res = await fetch(`/api/admin/users?${params}`);
      if (!res.ok) {
        setUsers([]);
        return;
      }
      const data = await res.json();
      setUsers(data.users);
      setPagination(data.pagination);
    } catch {
      setUsers([]);
    } finally {
      setLoading(false);
    }
  }, [page, query]);

  useEffect(() => {
    if (!authChecking) {
      loadStats();
      loadUsers();
    }
  }, [authChecking, loadStats, loadUsers]);

  const handleSearch = () => {
    setQuery(searchInput);
    setPage(1);
  };

  const handleUpdate = async (
    userId: string,
    updates: { role?: string; resetDaily?: boolean }
  ) => {
    setError('');
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '업데이트 실패');
        return;
      }
      // 목록 갱신
      await loadUsers();
      await loadStats();
      // 선택된 사용자 정보도 갱신
      if (data.user) {
        setSelectedUser(data.user);
      }
    } catch {
      setError('네트워크 오류');
    }
  };

  if (authChecking) {
    return (
      <>
        <CosmicBackground position="center" />
        <main
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--text-muted)',
          }}
        >
          <p>인증 확인 중...</p>
        </main>
      </>
    );
  }

  return (
    <>
      <CosmicBackground position="center" />
      <Navbar variant="authenticated" />

      <main
        className="tech-page tech-admin-page"
        style={{
          position: 'relative',
          zIndex: 1,
          minHeight: '100vh',
          padding: '100px 1.5rem 4rem',
        }}
      >
        <div style={{ maxWidth: '1100px', margin: '0 auto' }}>
          {/* 헤더 */}
          <div className="tech-page-header" style={{ marginBottom: '2rem', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem' }}>
            <div>
            <h1
              className="text-glow"
              style={{
                fontFamily: 'var(--font-audiowide), Audiowide, sans-serif',
                fontSize: 'clamp(1.75rem, 4vw, 2.5rem)',
                marginBottom: '0.4rem',
              }}
            >
              ADMIN DASHBOARD
            </h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
              관리자 전용 페이지
            </p>
            </div>
            <a
              href="/admin/grafana/"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-ghost"
              style={{ padding: '0.7rem 1rem', flexShrink: 0, textDecoration: 'none' }}
            >
              GRAFANA 열기
            </a>
          </div>

          {/* 통계 카드 4개 */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: '1rem',
              marginBottom: '2.5rem',
            }}
          >
            <StatCard label="전체 사용자" value={stats?.totalUsers ?? '-'} accent="violet" />
            <StatCard label="오늘 가입" value={stats?.todayUsers ?? '-'} accent="green" />
            <StatCard label="오늘 생성" value={stats?.todayCount ?? '-'} accent="violet" />
            <StatCard label="누적 생성" value={stats?.totalCount ?? '-'} accent="green" />
          </div>

          <OperationalAlertsPanel />
          <ModerationPolicyPanel />

          {/* 검색 */}
          <div
            className="glass-card"
            style={{ padding: '1rem', marginBottom: '1rem', display: 'flex', gap: '0.5rem' }}
          >
            <input
              type="text"
              className="input-glass"
              placeholder="아이디로 검색..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              style={{ flex: 1 }}
            />
            <button
              onClick={handleSearch}
              className="btn-primary"
              style={{ padding: '0.6rem 1.25rem', flexShrink: 0 }}
            >
              검색
            </button>
            {query && (
              <button
                onClick={() => {
                  setSearchInput('');
                  setQuery('');
                  setPage(1);
                }}
                className="btn-ghost"
                style={{ padding: '0.6rem 1rem', flexShrink: 0 }}
              >
                초기화
              </button>
            )}
          </div>

          {/* 사용자 목록 */}
          <div className="glass-card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto' }}>
              <table className="tech-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                    <Th>아이디</Th>
                    <Th>역할</Th>
                    <Th align="right">오늘 / 한도</Th>
                    <Th align="right">누적</Th>
                    <Th>가입일</Th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={5} style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                        로딩 중...
                      </td>
                    </tr>
                  ) : users.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                        사용자가 없습니다
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => (
                      <tr
                        key={u.id}
                        onClick={() => setSelectedUser(u)}
                        style={{
                          borderBottom: '1px solid var(--border-subtle)',
                          cursor: 'pointer',
                          transition: 'background 0.15s',
                        }}
                        onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-hover)')}
                        onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                      >
                        <Td>
                          <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                            {u.username}
                          </span>
                          {u.inFlight && (
                            <span style={{ marginLeft: '0.4rem', fontSize: '0.7rem', color: 'var(--accent-violet-glow)' }}>
                              ●
                            </span>
                          )}
                        </Td>
                        <Td>
                          <RoleBadge role={u.role} />
                        </Td>
                        <Td align="right">{u.dailyCount} / {formatDailyLimit(u.dailyLimit)}</Td>
                        <Td align="right">{u.totalCount}</Td>
                        <Td>{formatDate(u.createdAt)}</Td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* 페이징 */}
            {pagination && pagination.totalPages > 1 && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '1rem',
                  borderTop: '1px solid var(--border-subtle)',
                  fontSize: '0.85rem',
                  color: 'var(--text-muted)',
                }}
              >
                <span>
                  총 {pagination.total}명 · {pagination.page} / {pagination.totalPages}
                </span>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1}
                    className="btn-ghost"
                    style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem' }}
                  >
                    ←
                  </button>
                  <button
                    onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                    disabled={page >= pagination.totalPages}
                    className="btn-ghost"
                    style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem' }}
                  >
                    →
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* 모달 */}
      {selectedUser && (
        <UserModal
          user={selectedUser}
          onClose={() => {
            setSelectedUser(null);
            setError('');
          }}
          onUpdate={handleUpdate}
          error={error}
        />
      )}
    </>
  );
}

function StatCard({ label, value, accent }: { label: string; value: number | string; accent: 'violet' | 'green' }) {
  const glowColor = accent === 'violet' ? 'var(--accent-violet-glow)' : 'var(--accent-green-glow)';
  return (
    <div
      className="glass-card tech-stat-card"
      style={{
        padding: '1.25rem',
        borderColor: accent === 'violet' ? 'rgba(139, 92, 246, 0.2)' : 'rgba(0, 255, 106, 0.38)',
      }}
    >
      <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginBottom: '0.4rem' }}>{label}</p>
      <p
        style={{
          fontFamily: 'var(--font-audiowide), Audiowide, sans-serif',
          fontSize: '1.75rem',
          color: glowColor,
          textShadow: `0 0 12px ${glowColor}`,
        }}
      >
        {value}
      </p>
    </div>
  );
}

function RoleBadge({ role }: { role: 'user' | 'pro' | 'admin' }) {
  const colors: Record<string, { bg: string; fg: string; border: string }> = {
    user:  { bg: 'rgba(148, 163, 184, 0.1)', fg: '#cbd5e1',                 border: 'rgba(148, 163, 184, 0.3)' },
    pro:   { bg: 'rgba(0, 255, 106, 0.12)',  fg: 'var(--accent-green-glow)',  border: 'rgba(0, 255, 106, 0.48)' },
    admin: { bg: 'rgba(139, 92, 246, 0.1)',  fg: 'var(--accent-violet-glow)', border: 'rgba(139, 92, 246, 0.4)' },
  };
  const c = colors[role];
  return (
    <span
      style={{
        display: 'inline-block',
        padding: '0.15rem 0.55rem',
        borderRadius: '6px',
        background: c.bg,
        color: c.fg,
        border: `1px solid ${c.border}`,
        fontSize: '0.72rem',
        fontWeight: 600,
        letterSpacing: '0.04em',
      }}
    >
      {role.toUpperCase()}
    </span>
  );
}

function Th({ children, align = 'left' }: { children: React.ReactNode; align?: 'left' | 'right' }) {
  return (
    <th
      style={{
        padding: '0.85rem 1rem',
        textAlign: align,
        color: 'var(--text-secondary)',
        fontWeight: 600,
        fontSize: '0.8rem',
        textTransform: 'uppercase',
        letterSpacing: '0.05em',
      }}
    >
      {children}
    </th>
  );
}

function Td({ children, align = 'left' }: { children: React.ReactNode; align?: 'left' | 'right' }) {
  return (
    <td
      style={{
        padding: '0.85rem 1rem',
        textAlign: align,
        color: 'var(--text-secondary)',
      }}
    >
      {children}
    </td>
  );
}

function formatDate(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDailyLimit(limit: number) {
  return limit < 0 ? '∞' : String(limit);
}

// ─── 사용자 상세 모달 ───
function UserModal({
  user,
  onClose,
  onUpdate,
  error,
}: {
  user: AdminUser;
  onClose: () => void;
  onUpdate: (userId: string, updates: { role?: string; resetDaily?: boolean }) => void;
  error: string;
}) {
  const [working, setWorking] = useState(false);

  const handleRole = async (role: string) => {
    if (role === user.role) return;
    setWorking(true);
    await onUpdate(user.id, { role });
    setWorking(false);
  };

  const handleReset = async () => {
    if (!confirm(`${user.username}의 사용량을 0으로 리셋할까요?`)) return;
    setWorking(true);
    await onUpdate(user.id, { resetDaily: true });
    setWorking(false);
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 50,
        background: 'rgba(0, 0, 0, 0.7)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.5rem',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-card"
        style={{
          width: '100%',
          maxWidth: '480px',
          padding: '2rem',
          maxHeight: '90vh',
          overflow: 'auto',
        }}
      >
        {/* 헤더 */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.5rem' }}>
          <div>
            <h2
              style={{
                fontSize: '1.25rem',
                color: 'var(--text-primary)',
                marginBottom: '0.3rem',
                fontWeight: 600,
              }}
            >
              {user.username}
            </h2>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              {user.email || '(이메일 없음)'}
            </p>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              fontSize: '1.5rem',
              cursor: 'pointer',
              padding: '0',
              lineHeight: 1,
            }}
            aria-label="닫기"
          >
            ×
          </button>
        </div>

        {/* 정보 */}
        <div style={{ display: 'grid', gap: '0.7rem', marginBottom: '1.5rem', fontSize: '0.88rem' }}>
          <InfoRow label="ID" value={user.id} mono />
          <InfoRow label="역할" value={<RoleBadge role={user.role} />} />
          <InfoRow label="오늘 사용량 / 한도" value={`${user.dailyCount} / ${formatDailyLimit(user.dailyLimit)}`} />
          <InfoRow label="누적 생성" value={String(user.totalCount)} />
          <InfoRow label="가입일" value={formatDate(user.createdAt)} />
          <InfoRow label="상태" value={user.inFlight ? '생성 중' : '대기'} />
        </div>

        {error && (
          <div
            role="alert"
            style={{
              padding: '0.6rem 0.85rem',
              borderRadius: '0.5rem',
              fontSize: '0.82rem',
              background: 'rgba(248, 113, 113, 0.1)',
              border: '1px solid rgba(248, 113, 113, 0.3)',
              color: '#fca5a5',
              marginBottom: '1rem',
            }}
          >
            {error}
          </div>
        )}

        {/* 액션: 역할 변경 */}
        <div style={{ marginBottom: '1rem' }}>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
            역할 변경
          </p>
          <div style={{ display: 'flex', gap: '0.4rem' }}>
            {(['user', 'pro', 'admin'] as const).map((r) => (
              <button
                key={r}
                onClick={() => handleRole(r)}
                disabled={working || r === user.role}
                className={r === user.role ? 'btn-primary' : 'btn-ghost'}
                style={{
                  flex: 1,
                  padding: '0.55rem',
                  fontSize: '0.82rem',
                  opacity: r === user.role ? 1 : 0.85,
                }}
              >
                {r.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* 액션: 사용량 리셋 */}
        <div>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
            사용량 관리
          </p>
          <button
            onClick={handleReset}
            disabled={working}
            className="btn-ghost"
            style={{ width: '100%', padding: '0.6rem', fontSize: '0.85rem' }}
          >
            오늘 사용량 리셋 (현재 {user.dailyCount} / 한도 {formatDailyLimit(user.dailyLimit)})
          </button>
        </div>
      </div>
    </div>
  );
}

function InfoRow({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
      <span style={{ color: 'var(--text-muted)' }}>{label}</span>
      <span
        style={{
          color: 'var(--text-primary)',
          fontFamily: mono ? 'monospace' : 'inherit',
          fontSize: mono ? '0.78rem' : '0.88rem',
          textAlign: 'right',
          wordBreak: 'break-all',
        }}
      >
        {value}
      </span>
    </div>
  );
}
