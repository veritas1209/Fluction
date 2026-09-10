'use client';

// app/admin/page.tsx
// 관리자 대시보드 — 통계 + 사용자 목록 + 액션

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Navbar from '@/components/Navbar';
import CosmicBackground from '@/components/CosmicBackground';
import ModerationPolicyPanel from '@/components/admin/ModerationPolicyPanel';
import OperationalAlertsPanel from '@/components/admin/OperationalAlertsPanel';
import type { CreditAccountView } from '@/lib/credits';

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
  totalCount: number;
  inFlight: boolean;
  createdAt: string;
  account: CreditAccountView | null;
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

  const handleMembership = async (
    userId: string,
    action: 'activate' | 'renew' | 'rejoin' | 'revoke',
    operationId: string
  ) => {
    setError('');
    try {
      const res = await fetch(`/api/admin/users/${userId}/membership`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, operationId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '멤버십 변경 실패');
        return res.status >= 500 || res.status === 408 || res.status === 429 ? 'unknown' as const : 'rejected' as const;
      }
      if (data.account) {
        setSelectedUser((current) => current?.id === userId ? { ...current, account: data.account } : current);
      }
      await loadUsers();
      return 'success' as const;
    } catch {
      setError('네트워크 오류 · 같은 작업 ID로 다시 시도할 수 있습니다');
      return 'unknown' as const;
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
          overflowX: 'hidden',
        }}
      >
        <div style={{ maxWidth: '1100px', margin: '0 auto' }}>
          {/* 헤더 */}
          <div className="tech-page-header" style={{ marginBottom: '2rem', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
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
                    <Th>멤버십</Th>
                    <Th align="right">사용 가능 C</Th>
                    <Th align="right">누적</Th>
                    <Th>가입일</Th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={6} style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                        로딩 중...
                      </td>
                    </tr>
                  ) : users.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>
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
                        <Td><MembershipBadge account={u.account} /></Td>
                        <Td align="right">{u.account?.isAdmin ? '차감 면제' : `${(u.account?.balances.available ?? 0).toLocaleString('ko-KR')} C`}</Td>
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
          onMembership={handleMembership}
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

function MembershipBadge({ account }: { account: CreditAccountView | null }) {
  const label = account?.isAdmin
    ? 'ADMIN'
    : account?.membership.active
      ? 'PRO ACTIVE'
      : account?.membership.state === 'expired-pro'
        ? 'PRO EXPIRED'
        : 'ORDINARY';
  return (
    <span style={{
      display: 'inline-block',
      padding: '0.15rem 0.45rem',
      border: `1px solid ${account?.membership.active ? 'rgba(0,255,106,.46)' : 'rgba(148,163,184,.28)'}`,
      color: account?.membership.active ? 'var(--accent-green-glow)' : 'var(--text-muted)',
      font: '0.64rem/1.4 ui-monospace, SFMono-Regular, Consolas, monospace',
      whiteSpace: 'nowrap',
    }}>
      {label}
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

// ─── 사용자 상세 모달 ───
function UserModal({
  user,
  onClose,
  onUpdate,
  onMembership,
  error,
}: {
  user: AdminUser;
  onClose: () => void;
  onUpdate: (userId: string, updates: { role?: string; resetDaily?: boolean }) => void;
  onMembership: (userId: string, action: 'activate' | 'renew' | 'rejoin' | 'revoke', operationId: string) => Promise<'success' | 'rejected' | 'unknown'>;
  error: string;
}) {
  const [working, setWorking] = useState(false);
  const [lastMembershipOperation, setLastMembershipOperation] = useState<{
    action: 'activate' | 'renew' | 'rejoin' | 'revoke';
    operationId: string;
  } | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const effectiveAdminRole = user.account?.isAdmin || user.role === 'admin' ? 'admin' : 'user';
  const closeBlocked = working || lastMembershipOperation !== null;

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !closeBlocked) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [closeBlocked, onClose]);

  const handleRole = async (role: string) => {
    if (role === effectiveAdminRole || closeBlocked) return;
    setWorking(true);
    await onUpdate(user.id, { role });
    setWorking(false);
  };

  const handleMembershipAction = async (action: 'activate' | 'renew' | 'rejoin' | 'revoke') => {
    const actionLabel = { activate: 'PRO 활성화', renew: 'PRO 갱신', rejoin: 'PRO 재가입', revoke: 'PRO 접근 회수' }[action];
    const grantCopy = action === 'revoke'
      ? '남은 크레딧은 유지되지만 Advanced 모델 접근은 즉시 종료됩니다.'
      : '50,000 C가 지급됩니다. 일일 3,000 C는 하루 1회만 지급되며 전환일 일반 1,000 C와 중복될 수 있습니다.';
    if (!confirm(`${user.username} 계정에서 ${actionLabel}를 실행할까요?\n\n${grantCopy}`)) return;
    const operationId = lastMembershipOperation?.action === action
      ? lastMembershipOperation.operationId
      : createAdminOperationId();
    setLastMembershipOperation({ action, operationId });
    setWorking(true);
    const outcome = await onMembership(user.id, action, operationId);
    if (outcome !== 'unknown') setLastMembershipOperation(null);
    setWorking(false);
  };

  const requestClose = () => {
    if (!closeBlocked) onClose();
  };

  return (
    <div
      onClick={requestClose}
      role="presentation"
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
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-user-modal-title"
        style={{
          width: '100%',
          maxWidth: '480px',
          minWidth: 0,
          padding: '2rem',
          maxHeight: '90vh',
          overflow: 'auto',
        }}
      >
        {/* 헤더 */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.5rem' }}>
          <div>
            <h2
              id="admin-user-modal-title"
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
            ref={closeRef}
            onClick={requestClose}
            disabled={closeBlocked}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              fontSize: '1.5rem',
              cursor: closeBlocked ? 'not-allowed' : 'pointer',
              opacity: closeBlocked ? 0.4 : 1,
              padding: '0',
              lineHeight: 1,
            }}
            aria-label="닫기"
            title={closeBlocked ? '멤버십 작업 상태를 먼저 확정해주세요' : undefined}
          >
            ×
          </button>
        </div>

        {/* 정보 */}
        <div style={{ display: 'grid', gap: '0.7rem', marginBottom: '1.5rem', fontSize: '0.88rem' }}>
          <InfoRow label="ID" value={user.id} mono />
          <InfoRow label="역할" value={<RoleBadge role={user.role} />} />
          <InfoRow label="멤버십" value={<MembershipBadge account={user.account} />} />
          <InfoRow label="사용 가능 크레딧" value={user.account?.isAdmin ? '관리자 차감 면제' : `${(user.account?.balances.available ?? 0).toLocaleString('ko-KR')} C`} />
          <InfoRow label="예약 크레딧" value={`${(user.account?.balances.reserved ?? 0).toLocaleString('ko-KR')} C`} />
          <InfoRow label="PRO 만료" value={formatAdminDate(user.account?.membership.expiresAt ?? null)} />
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

        {/* 액션: 관리자 권한 변경 — PRO 멤버십과 분리 */}
        <div style={{ marginBottom: '1rem' }}>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
            관리자 권한 변경
          </p>
          <div style={{ display: 'flex', gap: '0.4rem' }}>
            {(['user', 'admin'] as const).map((r) => (
              <button
                key={r}
                onClick={() => handleRole(r)}
                disabled={closeBlocked || r === effectiveAdminRole}
                className={r === effectiveAdminRole ? 'btn-primary' : 'btn-ghost'}
                style={{
                  flex: 1,
                  padding: '0.55rem',
                  fontSize: '0.82rem',
                  opacity: r === effectiveAdminRole ? 1 : 0.85,
                }}
              >
                {r.toUpperCase()}
              </button>
            ))}
          </div>
          <p style={{ marginTop: '.45rem', color: 'var(--text-muted)', fontSize: '.72rem', lineHeight: 1.5 }}>
            PRO는 아래 멤버십 제어로만 변경됩니다. 역할 편집만으로 갱신되거나 크레딧이 지급되지 않습니다.
          </p>
        </div>

        {/* 액션: 월 멤버십 */}
        <div style={{ paddingTop: '1rem', borderTop: '1px solid var(--border-subtle)' }}>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
            월 PRO 멤버십
          </p>
          <p style={{ marginBottom: '.75rem', color: 'var(--text-muted)', fontSize: '.75rem', lineHeight: 1.55 }}>
            활성화·갱신·재가입마다 50,000 C 지급 · 일일 3,000 C는 하루 1회 · 전환일 일반 1,000 C와 중복 가능 · 이월 상한 없음
          </p>
          {user.account?.membership.active && (
            <p style={{ marginBottom: '.7rem', color: 'var(--accent-green-glow)', fontSize: '.78rem' }}>
              현재 만료: {formatAdminDate(user.account.membership.expiresAt)}
            </p>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '.45rem' }}>
            {!user.account?.membership.active && user.account?.membership.state !== 'expired-pro' && !user.account?.isAdmin && (
              <button onClick={() => handleMembershipAction('activate')} disabled={working || (lastMembershipOperation !== null && lastMembershipOperation.action !== 'activate')} className="btn-primary" style={{ gridColumn: '1 / -1', padding: '.6rem', fontSize: '.82rem' }}>PRO 활성화</button>
            )}
            {user.account?.membership.state === 'expired-pro' && !user.account?.isAdmin && (
              <button onClick={() => handleMembershipAction('rejoin')} disabled={working || (lastMembershipOperation !== null && lastMembershipOperation.action !== 'rejoin')} className="btn-primary" style={{ gridColumn: '1 / -1', padding: '.6rem', fontSize: '.82rem' }}>PRO 재가입</button>
            )}
            {user.account?.membership.active && !user.account?.isAdmin && (
              <>
                <button onClick={() => handleMembershipAction('renew')} disabled={working || (lastMembershipOperation !== null && lastMembershipOperation.action !== 'renew')} className="btn-primary" style={{ padding: '.6rem', fontSize: '.82rem' }}>1개월 갱신</button>
                <button onClick={() => handleMembershipAction('revoke')} disabled={working || (lastMembershipOperation !== null && lastMembershipOperation.action !== 'revoke')} className="btn-ghost" style={{ padding: '.6rem', fontSize: '.82rem', color: '#fca5a5' }}>접근 회수</button>
              </>
            )}
            {user.account?.isAdmin && <p style={{ gridColumn: '1 / -1', color: 'var(--text-muted)', fontSize: '.78rem' }}>관리자 계정은 생성 크레딧 차감이 면제됩니다.</p>}
          </div>
          {lastMembershipOperation && (
            <p style={{ marginTop: '.6rem', color: 'var(--accent-violet-glow)', fontSize: '.7rem', wordBreak: 'break-all' }}>
              처리 결과 미확정 · 닫지 말고 같은 명령으로 재시도하세요.<br />작업 ID: {lastMembershipOperation.operationId}
            </p>
          )}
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

function formatAdminDate(value: string | null) {
  if (!value) return '-';
  return new Intl.DateTimeFormat('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(value));
}

function createAdminOperationId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
