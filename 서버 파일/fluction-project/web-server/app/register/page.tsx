'use client';

import { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import FluctionSphere from '@/components/FluctionSphere';
import CosmicBackground from '@/components/CosmicBackground';
import { PRIVACY_VERSION, TERMS_VERSION } from '@/lib/legal';

type CheckState = 'idle' | 'checking' | 'available' | 'taken' | 'invalid';

export default function RegisterPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [email, setEmail] = useState('');
  const [agreed, setAgreed] = useState(false);

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [checkState, setCheckState] = useState<CheckState>('idle');
  const [checkMessage, setCheckMessage] = useState('');

  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const passwordConfirmRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!username) {
      setCheckState('idle');
      setCheckMessage('');
      return;
    }

    setCheckState('checking');
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/auth/check-username?username=${encodeURIComponent(username)}`);
        const data = await res.json();
        if (data.available) {
          setCheckState('available');
          setCheckMessage('사용 가능한 아이디입니다');
        } else {
          setCheckState(data.error?.includes('이미') ? 'taken' : 'invalid');
          setCheckMessage(data.error || '사용할 수 없습니다');
        }
      } catch {
        setCheckState('idle');
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [username]);

  const handleRegister = async () => {
    setError('');

    if (!username.trim()) {
      setError('아이디를 입력해주세요');
      usernameRef.current?.focus();
      return;
    }
    if (checkState === 'taken' || checkState === 'invalid') {
      setError(checkMessage || '아이디를 확인해주세요');
      usernameRef.current?.focus();
      return;
    }
    if (!password) {
      setError('비밀번호를 입력해주세요');
      passwordRef.current?.focus();
      return;
    }
    if (password !== passwordConfirm) {
      setError('비밀번호가 일치하지 않습니다');
      passwordConfirmRef.current?.focus();
      return;
    }
    if (!email.trim()) {
      setError('계정 복구에 사용할 이메일을 입력해주세요');
      emailRef.current?.focus();
      return;
    }
    if (!agreed) {
      setError('약관 및 개인정보처리방침에 동의해주세요');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          password,
          passwordConfirm,
          email,
          acceptTerms: agreed,
          acceptPrivacy: agreed,
          termsVersion: TERMS_VERSION,
          privacyVersion: PRIVACY_VERSION,
        }),
      });
      const data = await res.json();

      if (res.ok) {
        router.push('/login');
      } else {
        setError(data.error || '회원가입에 실패했습니다');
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
      handleRegister();
    }
  };

  const checkColor =
    checkState === 'available' ? 'var(--accent-highlight-glow)' :
    checkState === 'taken' || checkState === 'invalid' ? '#f87171' :
    'var(--text-muted)';

  return (
    <>
      <CosmicBackground position="center" />
      <Navbar variant="minimal" />
      <FluctionSphere position="center" />

      <main
        style={{
          position: 'relative',
          zIndex: 1,
          minHeight: '100vh',
          paddingTop: '72px',
          paddingBottom: '3rem',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          className="glass-card fade-in-up"
          style={{
            width: '100%',
            maxWidth: '440px',
            padding: '2.5rem',
            margin: '0 1.5rem',
            animationDelay: '0.1s',
            opacity: 0,
          }}
        >
          <h1
            className="text-glow"
            style={{
              fontFamily: 'var(--font-audiowide), Audiowide, sans-serif',
              fontSize: '2rem',
              marginBottom: '0.5rem',
              textAlign: 'center',
              lineHeight: 1.2,
            }}
          >
            JOIN US
          </h1>
          <p
            style={{
              textAlign: 'center',
              marginBottom: '2rem',
              fontSize: '0.9rem',
              color: 'var(--text-secondary)',
            }}
          >
            우주를 여행할 준비가 되셨나요?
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
                placeholder="영문/숫자 4-20자"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                onKeyDown={handleKey}
                autoComplete="username"
              />
              {checkMessage && (
                <p style={{ marginTop: '0.35rem', fontSize: '0.75rem', color: checkColor }}>
                  {checkState === 'checking' ? '확인 중...' : checkMessage}
                </p>
              )}
            </div>

            <div>
              <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                비밀번호
              </label>
              <input
                ref={passwordRef}
                type="password"
                className="input-glass"
                placeholder="대/소문자, 숫자, 특수문자 포함 8자 이상"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={handleKey}
                autoComplete="new-password"
              />
            </div>

            <div>
              <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                비밀번호 확인
              </label>
              <input
                ref={passwordConfirmRef}
                type="password"
                className={`input-glass ${passwordConfirm && password !== passwordConfirm ? 'error' : ''}`}
                placeholder="비밀번호를 다시 입력하세요"
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
                onKeyDown={handleKey}
                autoComplete="new-password"
              />
              {passwordConfirm && password !== passwordConfirm && (
                <p style={{ marginTop: '0.35rem', fontSize: '0.75rem', color: '#f87171' }}>
                  비밀번호가 일치하지 않습니다
                </p>
              )}
            </div>

            <div>
              <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                이메일 <span style={{ color: 'var(--accent-highlight-glow)' }}>(필수)</span>
              </label>
              <input
                ref={emailRef}
                type="email"
                className="input-glass"
                placeholder="example@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={handleKey}
                autoComplete="email"
                required
              />
              <p style={{ marginTop: '0.35rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                아이디 확인과 비밀번호 재설정에 사용됩니다.
              </p>
            </div>

            {/* 약관 + 개인정보처리방침 동의 */}
            <label
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.5rem',
                marginTop: '0.5rem',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                style={{ accentColor: 'var(--accent-violet)', marginTop: '0.2rem' }}
              />
              <span style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                <Link
                  href="/terms"
                  target="_blank"
                  onClick={(e) => e.stopPropagation()}
                  style={{ color: 'var(--accent-violet-glow)', textDecoration: 'underline', textUnderlineOffset: '2px' }}
                >
                  이용약관
                </Link>
                {' '}및{' '}
                <Link
                  href="/privacy"
                  target="_blank"
                  onClick={(e) => e.stopPropagation()}
                  style={{ color: 'var(--accent-violet-glow)', textDecoration: 'underline', textUnderlineOffset: '2px' }}
                >
                  개인정보처리방침
                </Link>
                에 동의합니다 (필수)
              </span>
            </label>

            {error && (
              <div className="error-text" role="alert">
                {error}
              </div>
            )}

            <button
              className="btn-primary"
              onClick={handleRegister}
              disabled={loading}
              style={{ padding: '0.9rem', width: '100%', marginTop: '0.5rem' }}
            >
              {loading ? '가입 중...' : '제출'}
            </button>
          </div>

          <p style={{ marginTop: '1.5rem', textAlign: 'center', fontSize: '0.9rem', color: 'var(--text-muted)' }}>
            이미 회원이신가요?{' '}
            <Link
              href="/login"
              style={{ color: 'var(--accent-violet-glow)', textDecoration: 'none' }}
            >
              로그인
            </Link>
          </p>
        </div>
      </main>
    </>
  );
}
