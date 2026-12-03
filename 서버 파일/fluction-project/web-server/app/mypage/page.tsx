'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import AmbientPage from '@/components/AmbientPage';
import GridSpotlight from '@/components/GridSpotlight';
import type { CreditAccountView } from '@/lib/credits';

interface UserInfo {
  username: string;
  email: string | null;
  role: string;
  createdAt: string;
  account: CreditAccountView | null;
}

export default function MyPage() {
  const router = useRouter();
  const [user, setUser] = useState<UserInfo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((d) => {
        if (d.username) {
          setUser({
            username: d.username,
            email: d.email,
            role: d.role,
            createdAt: d.createdAt,
            account: d.account ?? null,
          });
        }
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <AmbientPage>
        <Navbar variant="authenticated" />
        <main style={{ position: 'relative', zIndex: 1, paddingTop: '120px', textAlign: 'center', color: 'var(--text-muted)' }}>
          불러오는 중...
        </main>
      </AmbientPage>
    );
  }

  if (!user) {
    router.push('/login');
    return null;
  }

  return (
    <AmbientPage>
      <Navbar variant="authenticated" />

      <main
        className="mypage-main"
        style={{
          position: 'relative',
          zIndex: 1,
          minHeight: '100vh',
          paddingTop: '100px',
          paddingBottom: '4rem',
          paddingLeft: '1.5rem',
          paddingRight: '1.5rem',
        }}
      >
        <div className="mypage-shell" style={{ maxWidth: '820px', margin: '0 auto' }}>
          <div className="mypage-page-header">
            <span className="mypage-eyebrow">ACCOUNT CONTROL // AUTHENTICATED</span>
          <h1
            style={{
              fontFamily: 'var(--font-audiowide), Audiowide, sans-serif',
              fontSize: 'clamp(2rem, 4vw, 2.75rem)',
              marginBottom: '0.5rem',
            }}
            className="text-glow"
          >
            MY PAGE
          </h1>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '2.5rem' }}>
            계정 정보를 관리하세요.
          </p>
          </div>

          <CreditSection account={user.account} />
          <ProfileSection user={user} onUpdate={(email) => setUser({ ...user, email })} />
          <PasswordSection />
          <PolicySection />
          <DeleteSection username={user.username} />
        </div>
      </main>

      <style jsx global>{`
        .mypage-main { font-family: var(--font-body); }
        .mypage-page-header {
          position: relative;
          margin-bottom: 2rem;
          padding-left: 1rem;
          border-left: 2px solid rgba(var(--accent-highlight-rgb), .88);
        }
        .mypage-eyebrow {
          display: block;
          margin-bottom: .65rem;
          color: rgba(var(--accent-highlight-glow-rgb), .94);
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: .67rem;
          letter-spacing: .13em;
        }
        .mypage-panel {
          position: relative;
          isolation: isolate;
          border: 1px solid rgba(193,201,218,.22);
          border-radius: 0;
          background:
            linear-gradient(90deg, rgba(255,255,255,.025) 1px, transparent 1px) 0 0 / 42px 42px,
            rgba(6,9,16,.8);
          clip-path: polygon(16px 0, 100% 0, 100% calc(100% - 16px), calc(100% - 16px) 100%, 0 100%, 0 16px);
          box-shadow: 0 24px 70px rgba(0,0,0,.35), inset 0 0 42px rgba(var(--accent-highlight-rgb), .03);
        }
        .mypage-panel::before {
          content: '';
          position: absolute;
          top: 9px;
          left: 9px;
          width: 28px;
          height: 28px;
          border-top: 1px solid rgba(var(--accent-highlight-rgb), .74);
          border-left: 1px solid rgba(var(--accent-highlight-rgb), .74);
          pointer-events: none;
        }
        .mypage-panel::after {
          content: '';
          position: absolute;
          top: 0;
          right: 48px;
          width: 90px;
          height: 3px;
          background: rgba(var(--accent-highlight-rgb), .9);
          pointer-events: none;
        }
        .mypage-panel-danger {
          border-color: rgba(248,113,113,.32);
        }
        .mypage-panel-danger::before {
          border-color: rgba(248,113,113,.6);
        }
        .mypage-panel-danger::after {
          background: rgba(248,113,113,.74);
        }
        .mypage-panel h2,
        .mypage-panel label,
        .mypage-panel input,
        .mypage-panel button,
        .mypage-panel p,
        .mypage-readout {
          font-family: var(--font-body);
        }
        .mypage-panel h2 {
          padding-bottom: 1rem;
          border-bottom: 1px solid rgba(193,201,218,.14);
          letter-spacing: .015em;
        }
        .credit-overview-grid {
          display: grid;
          grid-template-columns: 1.2fr repeat(4, minmax(0, .8fr));
          gap: 1px;
          margin-bottom: 1rem;
          border: 1px solid rgba(var(--accent-highlight-rgb), .25);
          background: rgba(var(--accent-highlight-rgb), .2);
        }
        .credit-overview-cell {
          min-width: 0;
          padding: 1rem;
          background: rgba(3,7,15,.94);
        }
        .credit-overview-cell span,
        .credit-membership-copy span {
          display: block;
          margin-bottom: .35rem;
          color: var(--text-muted);
          font: .64rem/1.3 ui-monospace, SFMono-Regular, Consolas, monospace;
          letter-spacing: .06em;
        }
        .credit-overview-cell strong {
          color: var(--text-primary);
          font-size: 1rem;
          font-weight: 600;
        }
        .credit-overview-cell:first-child strong {
          color: var(--accent-highlight-glow);
          font-family: var(--font-audiowide), Audiowide, sans-serif;
          font-size: clamp(1.35rem, 4vw, 2rem);
        }
        .credit-membership-copy {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          gap: 1rem;
          align-items: center;
          padding: 1rem;
          border-left: 2px solid var(--accent-violet);
          background: rgba(139,92,246,.07);
        }
        .credit-membership-copy strong { color: var(--accent-violet-glow); }
        .credit-membership-copy p {
          margin-top: .4rem;
          color: var(--text-secondary);
          font-size: .82rem;
          line-height: 1.55;
        }
        .credit-membership-state {
          padding: .28rem .45rem;
          border: 1px solid rgba(var(--accent-highlight-rgb), .38);
          color: var(--accent-highlight-glow);
          font: .62rem/1 ui-monospace, SFMono-Regular, Consolas, monospace;
          white-space: nowrap;
        }
        .mypage-panel .input-glass,
        .mypage-readout {
          border-radius: 0 !important;
          border-color: rgba(193,201,218,.2) !important;
          background: rgba(2,5,11,.72) !important;
          clip-path: polygon(7px 0, 100% 0, 100% 100%, 0 100%, 0 7px);
        }
        .mypage-panel .input-glass:focus {
          border-color: rgba(167,139,250,.78) !important;
          box-shadow: inset 3px 0 0 var(--accent-violet), 0 0 18px rgba(139,92,246,.13);
        }
        .mypage-action-button,
        .mypage-ghost-button,
        .mypage-danger-button {
          min-height: 46px;
          padding: .7rem 1.35rem;
          border-radius: 0;
          clip-path: polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px);
          font-family: var(--font-body);
          font-weight: 700;
          cursor: pointer;
          transition: filter 160ms ease, transform 160ms ease, opacity 160ms ease;
        }
        .mypage-action-button {
          border: 1px solid var(--button-border);
          background: var(--button-gradient);
          color: var(--button-foreground);
        }
        .mypage-ghost-button {
          border: 1px solid var(--button-border);
          background: var(--button-gradient);
          color: var(--button-foreground);
        }
        .mypage-danger-button {
          border: 1px solid rgba(248,113,113,.62);
          background: rgba(127,29,29,.34);
          color: #fecaca;
        }
        .mypage-action-button:hover:not(:disabled),
        .mypage-ghost-button:hover:not(:disabled),
        .mypage-danger-button:hover:not(:disabled) {
          transform: translateY(-1px);
          filter: brightness(1.14);
        }
        .mypage-action-button:disabled,
        .mypage-ghost-button:disabled,
        .mypage-danger-button:disabled {
          cursor: not-allowed;
          opacity: .45;
        }
        .mypage-action-button:focus-visible,
        .mypage-ghost-button:focus-visible,
        .mypage-danger-button:focus-visible {
          outline: 2px solid var(--accent-violet-glow);
          outline-offset: 3px;
        }
        .mypage-policy-link {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1rem;
          min-height: 58px;
          padding: .9rem .75rem;
          color: var(--text-primary);
          text-decoration: none;
          font-size: .95rem;
          transition: background-color 160ms ease;
        }
        .mypage-policy-link + .mypage-policy-link {
          border-top: 1px solid rgba(193,201,218,.14);
        }
        .mypage-policy-link > span {
          display: flex;
          align-items: center;
          gap: .75rem;
        }
        .mypage-policy-link svg {
          flex-shrink: 0;
          color: var(--accent-highlight-glow);
        }
        .mypage-policy-link:hover { background: rgba(var(--accent-highlight-rgb), .08); }
        .mypage-policy-link:focus-visible {
          outline: 2px solid var(--accent-highlight-glow);
          outline-offset: -2px;
          background: rgba(var(--accent-highlight-rgb), .08);
        }
        @media (max-width: 560px) {
          .mypage-main { padding-left: 1rem !important; padding-right: 1rem !important; }
          .mypage-panel { padding: 1.45rem !important; }
          .mypage-shell h1 { font-size: 2rem !important; }
          .credit-overview-grid { grid-template-columns: 1fr 1fr; }
          .credit-overview-cell:first-child { grid-column: 1 / -1; }
          .credit-membership-copy { grid-template-columns: 1fr; }
        }
        @media (prefers-reduced-motion: reduce) {
          .mypage-action-button,
          .mypage-ghost-button,
          .mypage-danger-button,
          .mypage-policy-link { transition: none; }
        }
      `}</style>
    </AmbientPage>
  );
}

function PolicySection() {
  return (
    <section className="mypage-panel" style={sectionStyle} aria-labelledby="policy-section-title">
      <GridSpotlight />
      <h2 id="policy-section-title" style={sectionTitleStyle}>약관 및 정책</h2>
      <nav aria-label="약관 및 정책">
        <Link href="/terms" className="mypage-policy-link">
          <span>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
              <path d="M14 3v6h6M8 13h8M8 17h6" />
            </svg>
            이용약관
          </span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
        </Link>
        <Link href="/privacy" className="mypage-policy-link">
          <span>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="M12 3 4 6v6c0 4.5 5 8 8 9 3-1 8-4.5 8-9V6z" />
              <path d="m8.5 12 2.5 2.5 4.5-5" />
            </svg>
            개인정보처리방침
          </span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
        </Link>
      </nav>
    </section>
  );
}

function CreditSection({ account }: { account: CreditAccountView | null }) {
  if (!account) {
    return (
      <section className="mypage-panel" style={sectionStyle}>
        <GridSpotlight />
        <h2 style={sectionTitleStyle}>크레딧</h2>
        <p style={{ color: 'var(--text-muted)', fontSize: '.9rem' }}>크레딧 정보를 불러오지 못했습니다.</p>
      </section>
    );
  }

  const membershipLabel = account.isAdmin
    ? 'ADMIN EXEMPT'
    : account.membership.active
      ? 'PRO ACTIVE'
      : account.membership.state === 'expired-pro'
        ? 'PRO EXPIRED'
        : 'ORDINARY';
  return (
    <section className="mypage-panel" style={sectionStyle} aria-labelledby="credit-section-title">
      <GridSpotlight />
      <h2 id="credit-section-title" style={sectionTitleStyle}>크레딧 & 멤버십</h2>
      <div className="credit-overview-grid">
        <div className="credit-overview-cell">
          <span>AVAILABLE</span>
          <strong>{account.isAdmin ? '차감 면제' : `${account.balances.available.toLocaleString('ko-KR')} C`}</strong>
        </div>
        <div className="credit-overview-cell"><span>ORDINARY</span><strong>{account.balances.ordinary.toLocaleString('ko-KR')}</strong></div>
        <div className="credit-overview-cell"><span>PRO</span><strong>{account.balances.pro.toLocaleString('ko-KR')}</strong></div>
        <div className="credit-overview-cell"><span>반환 적립금</span><strong>{account.balances.compensation.toLocaleString('ko-KR')}</strong></div>
        <div className="credit-overview-cell"><span>RESERVED</span><strong>{account.balances.reserved.toLocaleString('ko-KR')}</strong></div>
      </div>
      <div className="credit-membership-copy">
        <div>
          <span>MEMBERSHIP WINDOW</span>
          <strong>{account.membership.active ? `${formatFullDate(account.membership.expiresAt)}까지` : membershipLabel}</strong>
          <p>
            {account.isAdmin
              ? '생성 비용은 명목가로 기록되며 실제 크레딧은 차감되지 않습니다.'
              : account.membership.active
                ? `월 활성화·갱신·재가입마다 50,000 C, 일일 3,000 C는 하루 1회 지급됩니다. 전환일에는 일반 1,000 C와 중복 지급될 수 있으며 이월 상한은 없습니다.`
                : account.membership.state === 'expired-pro'
                  ? `PRO 고급 모델 접근은 종료됐지만 남은 PRO 크레딧은 유지됩니다. 다음 일반 1,000 C 지급: ${formatFullDate(account.ordinary.nextGrantAt)}`
                  : `일반 1,000 C는 매일 지급되고 당일 만료됩니다. 다음 지급: ${formatFullDate(account.ordinary.nextGrantAt)}`}
          </p>
        </div>
        <span className="credit-membership-state">{membershipLabel}</span>
      </div>
    </section>
  );
}

function formatFullDate(value: string | null) {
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

// ────────────────────────────────────────────────
// 프로필 (이메일 변경)
// ────────────────────────────────────────────────
function ProfileSection({ user, onUpdate }: { user: UserInfo; onUpdate: (email: string | null) => void }) {
  const [email, setEmail] = useState(user.email || '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/user/email', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (res.ok) {
        setMessage({ type: 'success', text: '이메일이 변경되었습니다' });
        onUpdate(data.email);
      } else {
        setMessage({ type: 'error', text: data.error || '변경 실패' });
      }
    } catch {
      setMessage({ type: 'error', text: '네트워크 오류' });
    } finally {
      setSaving(false);
    }
  };

  const formattedDate = user.createdAt ? new Date(user.createdAt).toLocaleDateString('ko-KR') : '-';

  return (
    <section className="mypage-panel" style={sectionStyle}>
      <GridSpotlight />
      <h2 style={sectionTitleStyle}>프로필</h2>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <Field label="아이디" value={user.username} readOnly />
        <Field label="권한" value={user.role === 'admin' ? '관리자' : user.role === 'pro' ? 'Pro' : '일반 사용자'} readOnly />
        <Field label="가입일" value={formattedDate} readOnly />

        <div>
          <label style={labelStyle}>이메일</label>
          <input
            type="email"
            className="input-glass"
            placeholder="계정 복구 이메일을 입력하세요"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <p style={{ marginTop: '0.45rem', color: 'var(--text-muted)', fontSize: '0.78rem' }}>
            아이디 확인과 비밀번호 재설정에 사용됩니다.
          </p>
        </div>

        {message && (
          <div style={{
            fontSize: '0.85rem',
            color: message.type === 'success' ? 'var(--accent-highlight-glow)' : '#fca5a5',
          }}>
            {message.text}
          </div>
        )}

        <button
          className="mypage-action-button"
          onClick={handleSave}
          disabled={saving || !email.trim() || email === (user.email || '')}
          style={{ alignSelf: 'flex-start', padding: '0.7rem 1.5rem' }}
        >
          {saving ? '저장 중...' : '이메일 저장'}
        </button>
      </div>
    </section>
  );
}

// ────────────────────────────────────────────────
// 비밀번호 변경
// ────────────────────────────────────────────────
function PasswordSection() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/user/password', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword, newPasswordConfirm }),
      });
      const data = await res.json();
      if (res.ok) {
        setMessage({ type: 'success', text: '비밀번호가 변경되었습니다' });
        setCurrentPassword('');
        setNewPassword('');
        setNewPasswordConfirm('');
      } else {
        setMessage({ type: 'error', text: data.error || '변경 실패' });
      }
    } catch {
      setMessage({ type: 'error', text: '네트워크 오류' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mypage-panel" style={sectionStyle}>
      <GridSpotlight />
      <h2 style={sectionTitleStyle}>비밀번호 변경</h2>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div>
          <label style={labelStyle}>현재 비밀번호</label>
          <input
            type="password"
            className="input-glass"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            autoComplete="current-password"
          />
        </div>
        <div>
          <label style={labelStyle}>새 비밀번호</label>
          <input
            type="password"
            className="input-glass"
            placeholder="대/소문자, 숫자, 특수문자 포함 8자 이상"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            autoComplete="new-password"
          />
        </div>
        <div>
          <label style={labelStyle}>새 비밀번호 확인</label>
          <input
            type="password"
            className={`input-glass ${newPasswordConfirm && newPassword !== newPasswordConfirm ? 'error' : ''}`}
            value={newPasswordConfirm}
            onChange={(e) => setNewPasswordConfirm(e.target.value)}
            autoComplete="new-password"
          />
        </div>

        {message && (
          <div style={{
            fontSize: '0.85rem',
            color: message.type === 'success' ? 'var(--accent-highlight-glow)' : '#fca5a5',
          }}>
            {message.text}
          </div>
        )}

        <button
          className="mypage-action-button"
          onClick={handleSave}
          disabled={saving || !currentPassword || !newPassword || newPassword !== newPasswordConfirm}
          style={{ alignSelf: 'flex-start', padding: '0.7rem 1.5rem' }}
        >
          {saving ? '변경 중...' : '비밀번호 변경'}
        </button>
      </div>
    </section>
  );
}

// ────────────────────────────────────────────────
// 계정 삭제 (Danger Zone)
// ────────────────────────────────────────────────
function DeleteSection({ username }: { username: string }) {
  const router = useRouter();
  const [showConfirm, setShowConfirm] = useState(false);
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (showConfirm) passwordRef.current?.focus();
  }, [showConfirm]);

  const handleDelete = async () => {
    if (!password) {
      setError('비밀번호를 입력해주세요');
      return;
    }
    setDeleting(true);
    setError('');
    try {
      const res = await fetch('/api/user/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        router.push('/');
        router.refresh();
      } else {
        const data = await res.json();
        setError(data.error || '삭제 실패');
        setDeleting(false);
      }
    } catch {
      setError('네트워크 오류');
      setDeleting(false);
    }
  };

  return (
    <section
      className="mypage-panel mypage-panel-danger"
      style={{
        ...sectionStyle,
        borderColor: 'rgba(248, 113, 113, 0.3)',
      }}
    >
      <GridSpotlight />
      <h2 style={{ ...sectionTitleStyle, color: '#fca5a5' }}>위험 구역</h2>

      <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
        계정을 삭제하면 모든 데이터가 즉시 영구히 삭제됩니다. 이 작업은 되돌릴 수 없습니다.
      </p>

      {!showConfirm ? (
        <button
          onClick={() => setShowConfirm(true)}
          style={{
            padding: '0.7rem 1.5rem',
          }}
          className="mypage-danger-button"
        >
          계정 삭제
        </button>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div>
            <label style={labelStyle}>
              <strong>{username}</strong>님의 비밀번호를 입력하면 계정이 영구히 삭제됩니다.
            </label>
            <input
              ref={passwordRef}
              type="password"
              className="input-glass"
              placeholder="비밀번호"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleDelete(); }}
              autoComplete="current-password"
            />
          </div>

          {error && (
            <div style={{ fontSize: '0.85rem', color: '#fca5a5' }}>{error}</div>
          )}

          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              onClick={handleDelete}
              disabled={deleting}
              className="mypage-danger-button"
            >
              {deleting ? '삭제 중...' : '영구 삭제'}
            </button>
            <button
              onClick={() => { setShowConfirm(false); setPassword(''); setError(''); }}
              className="mypage-ghost-button"
              disabled={deleting}
            >
              취소
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

// ────────────────────────────────────────────────
// Sub
// ────────────────────────────────────────────────
function Field({ label, value, readOnly }: { label: string; value: string; readOnly?: boolean }) {
  return (
    <div>
      <label style={labelStyle}>{label}</label>
      <div
        style={{
          padding: '0.75rem 1rem',
          borderRadius: 0,
          background: readOnly ? 'rgba(10, 8, 20, 0.4)' : 'rgba(10, 8, 20, 0.6)',
          border: '1px solid var(--border-subtle)',
          fontSize: '0.95rem',
          color: readOnly ? 'var(--text-secondary)' : 'var(--text-primary)',
          fontFamily: 'var(--font-body)',
        }}
        className="mypage-readout"
      >
        {value}
      </div>
    </div>
  );
}

const sectionStyle: React.CSSProperties = {
  padding: '2rem',
  marginBottom: '1.5rem',
};

const sectionTitleStyle: React.CSSProperties = {
  fontFamily: 'var(--font-body)',
  fontWeight: 700,
  fontSize: '1.25rem',
  marginBottom: '1.25rem',
  color: 'var(--text-primary)',
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  marginBottom: '0.5rem',
  fontSize: '0.85rem',
  color: 'var(--text-secondary)',
};
