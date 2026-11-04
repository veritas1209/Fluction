'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import UserDropdown from './UserDropdown';
import type { CreditAccountView } from '@/lib/credits';

type Variant = 'default' | 'minimal' | 'authenticated';

interface Props {
  variant?: Variant;
}

interface UserInfo {
  username: string;
  email: string | null;
  role: string;
  account: CreditAccountView | null;
}

export default function Navbar({ variant = 'default' }: Props) {
  const [user, setUser] = useState<UserInfo | null>(null);

  // default + authenticated 모두 사용자 정보 fetch
  // minimal (로그인/회원가입 페이지)은 fetch 안 함
  useEffect(() => {
    if (variant === 'minimal') return;

    let active = true;
    let requestVersion = 0;
    const fetchUser = async () => {
      const version = ++requestVersion;
      try {
        const response = await fetch('/api/auth/me', { cache: 'no-store' });
        const data = response.ok ? await response.json() : null;
        if (!active || version !== requestVersion) return;
        setUser(data?.username ? {
          username: data.username, email: data.email, role: data.role, account: data.account ?? null,
        } : null);
      } catch {
        if (active && version === requestVersion) setUser(null);
      }
    };

    fetchUser();

    const onRefresh = (event: Event) => {
      if ((event as CustomEvent<{ signedOut?: boolean }>).detail?.signedOut) {
        requestVersion++;
        setUser(null);
      } else void fetchUser();
    };
    window.addEventListener('user:refresh', onRefresh);
    return () => { active = false; requestVersion++; window.removeEventListener('user:refresh', onRefresh); };
  }, [variant]);

  return (
    <nav
      className="site-navbar"
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 50,
        height: '72px',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        borderBottom: '1px solid var(--border-subtle)',
        background: 'rgba(10, 8, 20, 0.5)',
      }}
    >
      <div
        className="site-navbar-inner"
        style={{
          maxWidth: '1280px',
          height: '100%',
          margin: '0 auto',
          padding: '0 1.5rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        {/* 로고 — 항상 메인(/)으로 */}
        <Link href="/" style={{ textDecoration: 'none' }}>
          <span
            className="site-logo"
            style={{
              fontFamily: 'var(--font-audiowide), Audiowide, sans-serif',
              fontSize: '1.5rem',
              letterSpacing: '0.05em',
              color: 'var(--text-primary)',
              textShadow: '0 0 20px rgba(167, 139, 250, 0.5)',
            }}
          >
            FLUCTION
          </span>
        </Link>

        {/* 우측 — variant + 로그인 상태에 따라 분기 */}
        {variant !== 'minimal' && (
          user ? (
            // 로그인 됨 → 사용자 드롭다운 (default/authenticated 동일)
            <UserDropdown user={user} />
          ) : (
            variant === 'default' && (
              // 로그인 안 됨 + 메인 페이지 → 로그인/회원가입 버튼
              <div className="site-navbar-actions" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <Link href="/login" className="btn-ghost site-navbar-action">
                  로그인
                </Link>
                <Link href="/register" className="btn-primary site-navbar-action">
                  회원가입
                </Link>
              </div>
            )
            // authenticated인데 user가 없는 경우 (세션 만료 등) → 아무것도 안 보임, 미들웨어가 곧 /login으로 보낼 것
          )
        )}
      </div>
      <style jsx>{`
        .site-logo,
        .site-navbar-actions,
        .site-navbar-action {
          flex-shrink: 0;
          white-space: nowrap;
          word-break: keep-all;
        }

        .site-navbar-actions :global(.site-navbar-action) {
          width:104px;
          height:44px;
          min-height:44px;
          padding:0 !important;
          font-size:.9rem;
          font-weight:700;
          line-height:1;
          clip-path:none;
        }

        @media (max-width: 520px) {
          .site-navbar-inner {
            padding: 0 0.85rem !important;
          }

          .site-logo {
            font-size: 1.05rem !important;
            letter-spacing: 0.03em !important;
          }

          .site-navbar-actions {
            gap: 0.35rem !important;
          }

          .site-navbar-actions :global(.site-navbar-action) {
            width:84px;
            height:40px;
            min-height:40px;
            font-size: 0.8rem !important;
          }
        }
        @media (max-width:360px) {
          .site-navbar-actions :global(.site-navbar-action) { width:76px; }
        }
      `}</style>
    </nav>
  );
}
