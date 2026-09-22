'use client';

import { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import FluctionSphere from '@/components/FluctionSphere';
import CosmicBackground from '@/components/CosmicBackground';

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const handleLogin = async () => {
    setError('');

    if (!username.trim()) {
      setError('ID 혹은 PW를 입력하지 않으셨습니다');
      usernameRef.current?.focus();
      return;
    }
    if (!password) {
      setError('ID 혹은 PW를 입력하지 않으셨습니다');
      passwordRef.current?.focus();
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });

      if (res.ok) {
        router.push('/generate');
        router.refresh();
      } else {
        setError('ID 혹은 PW를 잘못 입력하셨습니다');
        setPassword('');
        passwordRef.current?.focus();
      }
    } catch {
      setError('네트워크 오류가 발생했습니다');
    } finally {
      setLoading(false);
    }
  };

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleLogin();
    }
  };

  return (
    <>
      <CosmicBackground position="right" />
      <Navbar variant="minimal" />
      <FluctionSphere position="right" />

      <main
        style={{
          position: 'relative',
          zIndex: 1,
          minHeight: '100vh',
          paddingTop: '72px',
          display: 'flex',
          alignItems: 'center',
        }}
      >
        <div
          style={{
            maxWidth: '1280px',
            width: '100%',
            margin: '0 auto',
            padding: '0 1.5rem',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <div
            className="glass-card fade-in-up tech-auth-console"
            style={{
              width: '100%',
              maxWidth: '480px',
              animationDelay: '0.1s',
              opacity: 0,
            }}
          >
            <h1
              className="text-glow"
              style={{
                fontFamily: 'var(--font-audiowide), Audiowide, sans-serif',
                fontSize: 'clamp(2.5rem, 6vw, 4rem)',
                marginBottom: '1rem',
                lineHeight: 1.1,
              }}
            >
              WELCOME
            </h1>
            <p
              style={{
                fontSize: '1.05rem',
                marginBottom: '2.5rem',
                color: 'var(--text-secondary)',
              }}
            >
              FLUCTION에 다시 오신 것을 환영합니다.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  아이디
                </label>
                <input
                  ref={usernameRef}
                  type="text"
                  className="input-glass"
                  placeholder="아이디를 입력하세요"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  onKeyDown={handleKey}
                  autoComplete="username"
                  autoFocus
                />
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  비밀번호
                </label>
                <input
                  ref={passwordRef}
                  type="password"
                  className="input-glass"
                  placeholder="비밀번호를 입력하세요"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={handleKey}
                  autoComplete="current-password"
                />
              </div>

              {error && (
                <div className="error-text" role="alert">
                  {error}
                </div>
              )}

              <button
                className="btn-primary"
                onClick={handleLogin}
                disabled={loading}
                style={{ padding: '0.9rem', width: '100%', marginTop: '0.5rem' }}
              >
                {loading ? '로그인 중...' : '로그인'}
              </button>
            </div>

            <div style={{ marginTop: '1rem', display: 'flex', justifyContent: 'center', gap: '0.55rem', fontSize: '0.82rem' }}>
              <Link href="/recover?mode=id" style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}>
                아이디 찾기
              </Link>
              <span aria-hidden="true" style={{ color: 'var(--border-subtle)' }}>·</span>
              <Link href="/recover?mode=password" style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}>
                비밀번호 재설정
              </Link>
            </div>

            <p style={{ marginTop: '2rem', textAlign: 'center', fontSize: '0.9rem', color: 'var(--text-muted)' }}>
              회원이 아니신가요?{' '}
              <Link
                href="/register"
                style={{ color: 'var(--accent-violet-glow)', textDecoration: 'none' }}
              >
                회원가입
              </Link>
            </p>
          </div>

          <div style={{ flex: 1 }} aria-hidden="true" />
        </div>
      </main>
    </>
  );
}
