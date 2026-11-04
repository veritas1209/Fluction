'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import AnimatedLogoutButton from './AnimatedLogoutButton';
import type { CreditAccountView } from '@/lib/credits';

interface UserInfo {
  username: string;
  email: string | null;
  role: string;
  account: CreditAccountView | null;
}

interface Props {
  user: UserInfo;
}

export default function UserDropdown({ user }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [logoutBusy, setLogoutBusy] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // 외부 클릭 시 닫기
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!logoutBusy && dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open, logoutBusy]);

  // ESC로 닫기
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !logoutBusy) setOpen(false);
    };
    if (open) document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, logoutBusy]);

  const handleLogout = async (animation: Promise<void>): Promise<boolean> => {
    setLogoutError('');
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST', signal: controller.signal, keepalive: true });
      if (!response.ok) throw new Error('logout failed');
    } catch {
      setLogoutError('로그아웃하지 못했습니다. 잠시 후 다시 시도해주세요.');
      return false;
    } finally {
      window.clearTimeout(timeout);
    }
    await animation;
    setOpen(false);
    window.dispatchEvent(new CustomEvent('user:refresh', { detail: { signedOut: true } }));
    router.replace('/');
    router.refresh();
    return true;
  };

  const initials = user.username.slice(0, 2).toUpperCase();

  const availableCredits = user.account?.balances.available ?? null;
  const creditText = user.account?.isAdmin
    ? 'ADMIN'
    : availableCredits === null
      ? '- C'
      : `${availableCredits.toLocaleString('ko-KR')} C`;
  const dropdownCreditText = user.account?.isAdmin ? '차감 면제' : creditText;

  return (
    <div ref={dropdownRef} style={{ position: 'relative' }}>
      {/* 트리거 — 사용자명 + 아바타 */}
      <button
        className="user-trigger"
        disabled={logoutBusy}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.6rem',
          background: 'transparent',
          border: '1px solid var(--border-subtle)',
          borderRadius: '10px',
          padding: '0.35rem 0.6rem 0.35rem 0.4rem',
          cursor: 'pointer',
          color: 'var(--text-primary)',
          fontFamily: 'var(--font-body)',
          fontSize: '0.9rem',
          transition: 'all 0.2s ease',
        }}
        onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-hover)'; }}
        onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
      >
        {/* 아바타 */}
        <div
          style={{
            width: '28px',
            height: '28px',
            borderRadius: '50%',
            background: 'var(--button-gradient)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '0.7rem',
            fontWeight: 700,
            color: 'white',
            flexShrink: 0,
          }}
        >
          {initials}
        </div>
        <span>{user.username}</span>
        <span className="nav-credit-readout">{creditText}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ opacity: 0.6, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}>
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {/* 드롭다운 패널 */}
      {open && (
        <div
          className="glass-card user-console"
          onClickCapture={event => {
            if (logoutBusy && !(event.target as Element).closest('[data-animated-logout]')) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
          style={{
            position: 'absolute',
            top: 'calc(100% + 0.5rem)',
            right: 0,
            width: '300px',
            padding: '1rem',
            zIndex: 100,
            boxShadow: '0 10px 40px rgba(0, 0, 0, 0.5), 0 0 30px rgba(139, 92, 246, 0.15)',
            animation: 'dropdownFadeIn 0.18s ease-out',
          }}
        >
          {/* 프로필 헤더 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
            <div
              style={{
                width: '48px',
                height: '48px',
                borderRadius: '50%',
                background: 'var(--button-gradient)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '1.1rem',
                fontWeight: 700,
                color: 'white',
                flexShrink: 0,
              }}
            >
              {initials}
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.15rem' }}>
                <span style={{ fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {user.username}
                </span>
                {user.account?.isAdmin && (
                  <span
                    style={{
                      fontSize: '0.65rem',
                      padding: '0.1rem 0.4rem',
                      borderRadius: '4px',
                      background: 'rgba(167, 139, 250, 0.2)',
                      color: 'var(--accent-violet-glow)',
                      border: '1px solid rgba(167, 139, 250, 0.3)',
                      fontWeight: 700,
                      flexShrink: 0,
                    }}
                  >
                    ADMIN
                  </span>
                )}
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {user.email || '이메일 미등록'}
              </div>
            </div>
          </div>

          {/* 크레딧 카드 */}
          <Link
            href="/credit"
            onClick={() => setOpen(false)}
            aria-label="크레딧 잔액 확인 및 충전 페이지"
            className="tech-status-badge credit-link"
            style={{
              padding: '0.75rem 1rem',
              borderRadius: '10px',
              background: 'rgba(139, 92, 246, 0.08)',
              border: '1px solid rgba(139, 92, 246, 0.2)',
              marginBottom: '0.75rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              textDecoration: 'none',
            }}
          >
            <div>
              <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginBottom: '0.15rem' }}>
                사용 가능한 크레딧
              </div>
              <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--accent-violet-glow)' }}>
                {dropdownCreditText}
              </div>
            </div>
            <span className="membership-chip">
              {user.account?.isAdmin ? 'ADMIN' : user.account?.membership.active ? 'PRO' : 'FREE'} <span aria-hidden="true">↗</span>
            </span>
          </Link>

          {user.account && !user.account.isAdmin && (
            <div className="credit-bucket-list">
              <span>일반 <b>{user.account.balances.ordinary.toLocaleString('ko-KR')}</b></span>
              <span>PRO <b>{user.account.balances.pro.toLocaleString('ko-KR')}</b></span>
              <span>반환 적립금 <b>{user.account.balances.compensation.toLocaleString('ko-KR')}</b></span>
              {user.account.balances.reserved > 0 && <span>예약 <b>{user.account.balances.reserved.toLocaleString('ko-KR')}</b></span>}
            </div>
          )}

          {user.account?.membership.active && (
            <p className="membership-expiry">PRO ACCESS · {formatAccountDate(user.account.membership.expiresAt)}까지</p>
          )}

          {/* 메뉴 */}
          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.5rem' }}>
            <Link
              href="/mypage"
              onClick={() => setOpen(false)}
              style={menuItemStyle}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-hover)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
              마이페이지
            </Link>
            <Link
              href="/history"
              onClick={() => setOpen(false)}
              style={menuItemStyle}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-hover)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                <polyline points="21 3 21 9 15 9" />
              </svg>
              내 기록
            </Link>
            {user.role === 'admin' && (
               <Link
                 href="/admin"
                 onClick={() => setOpen(false)}
                 style={{ ...menuItemStyle, color: 'var(--accent-violet-glow)' }}
                 onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-hover)'; }}
                 onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
               >
                 <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                   <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                   <path d="M9 12l2 2 4-4" />
                 </svg>
                 관리자 페이지
               </Link>
             )}
            {logoutError && <p role="alert" style={{ padding: '0.75rem', color: '#fca5a5', fontSize: '0.85rem' }}>{logoutError}</p>}
            <AnimatedLogoutButton onLogout={handleLogout} onBusyChange={setLogoutBusy} />
          </div>
        </div>
      )}

      <style jsx>{`
        .nav-credit-readout {
          padding-left: 0.55rem;
          border-left: 1px solid rgba(var(--accent-highlight-rgb), 0.35);
          color: var(--accent-highlight-glow);
          font: 0.7rem/1 ui-monospace, SFMono-Regular, Consolas, monospace;
          white-space: nowrap;
        }

        .membership-chip {
          padding: 0.2rem 0.38rem;
          border: 1px solid rgba(var(--accent-highlight-rgb), 0.34);
          color: var(--accent-highlight-glow);
          font: 0.57rem/1.2 ui-monospace, SFMono-Regular, Consolas, monospace;
          letter-spacing: 0.05em;
        }

        .credit-link:hover { border-color: var(--accent-highlight-glow) !important; }
        .credit-link:focus-visible { outline: 2px solid var(--accent-highlight-glow); outline-offset: 3px; }

        .credit-bucket-list {
          display: flex;
          flex-wrap: wrap;
          gap: 0.3rem 0.75rem;
          margin: -0.3rem 0 0.7rem;
          color: var(--text-muted);
          font-size: 0.68rem;
        }

        .credit-bucket-list b { color: var(--text-secondary); font-weight: 500; }

        .membership-expiry {
          margin: -0.2rem 0 0.75rem;
          color: var(--accent-violet-glow);
          font: 0.64rem/1.4 ui-monospace, SFMono-Regular, Consolas, monospace;
        }

        .user-trigger:focus-visible {
          outline: 2px solid var(--accent-highlight-glow);
          outline-offset: 3px;
        }

        @keyframes dropdownFadeIn {
          from { opacity: 0; transform: translateY(-8px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @media (max-width: 520px) {
          .user-console { width: min(300px, calc(100vw - 1.7rem)) !important; }
          .user-trigger > span:first-of-type { display: none; }
          .nav-credit-readout { border-left: 0; padding-left: 0; }
        }

        @media (prefers-reduced-motion: reduce) {
          .user-console { animation: none !important; }
        }
      `}</style>
    </div>
  );
}

const menuItemStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '0.6rem',
  padding: '0.6rem 0.75rem',
  borderRadius: '8px',
  fontSize: '0.9rem',
  color: 'var(--text-primary)',
  background: 'transparent',
  border: 'none',
  cursor: 'pointer',
  fontFamily: 'var(--font-body)',
  textDecoration: 'none',
  transition: 'background 0.15s',
  width: '100%',
};

function formatAccountDate(value: string | null) {
  if (!value) return '-';
  return new Intl.DateTimeFormat('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}
