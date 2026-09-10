'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Navbar from '@/components/Navbar';
import CosmicBackground from '@/components/CosmicBackground';

interface UserInfo {
  username: string;
  email: string | null;
  role: string;
  totalCount: number;
  createdAt: string;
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
            totalCount: d.totalCount || 0,
            createdAt: d.createdAt,
          });
        }
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <>
        <CosmicBackground position="center" />
        <Navbar variant="authenticated" />
        <main style={{ position: 'relative', zIndex: 1, paddingTop: '120px', textAlign: 'center', color: 'var(--text-muted)' }}>
          불러오는 중...
        </main>
      </>
    );
  }

  if (!user) {
    router.push('/login');
    return null;
  }

  return (
    <>
      <CosmicBackground position="center" />
      <Navbar variant="authenticated" />

      <main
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
        <div style={{ maxWidth: '720px', margin: '0 auto' }}>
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

          <ProfileSection user={user} onUpdate={(email) => setUser({ ...user, email })} />
          <PasswordSection />
          <DeleteSection username={user.username} />
        </div>
      </main>
    </>
  );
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
    <section className="glass-card" style={sectionStyle}>
      <h2 style={sectionTitleStyle}>프로필</h2>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <Field label="아이디" value={user.username} readOnly />
        <Field label="권한" value={user.role === 'admin' ? '관리자' : user.role === 'pro' ? 'Pro' : '일반 사용자'} readOnly />
        <Field label="가입일" value={formattedDate} readOnly />
        <Field label="누적 생성 수" value={`${user.totalCount}장`} readOnly />

        <div>
          <label style={labelStyle}>이메일</label>
          <input
            type="email"
            className="input-glass"
            placeholder="이메일을 입력하세요 (선택)"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        {message && (
          <div style={{
            fontSize: '0.85rem',
            color: message.type === 'success' ? 'var(--accent-green-glow)' : '#fca5a5',
          }}>
            {message.text}
          </div>
        )}

        <button
          className="btn-primary"
          onClick={handleSave}
          disabled={saving || email === (user.email || '')}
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
    <section className="glass-card" style={sectionStyle}>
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
            color: message.type === 'success' ? 'var(--accent-green-glow)' : '#fca5a5',
          }}>
            {message.text}
          </div>
        )}

        <button
          className="btn-primary"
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
      className="glass-card"
      style={{
        ...sectionStyle,
        borderColor: 'rgba(248, 113, 113, 0.3)',
      }}
    >
      <h2 style={{ ...sectionTitleStyle, color: '#fca5a5' }}>위험 구역</h2>

      <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
        계정을 삭제하면 모든 데이터가 즉시 영구히 삭제됩니다. 이 작업은 되돌릴 수 없습니다.
      </p>

      {!showConfirm ? (
        <button
          onClick={() => setShowConfirm(true)}
          style={{
            padding: '0.7rem 1.5rem',
            borderRadius: '10px',
            background: 'transparent',
            color: '#fca5a5',
            border: '1px solid rgba(248, 113, 113, 0.4)',
            cursor: 'pointer',
            fontFamily: 'var(--font-body)',
            fontWeight: 500,
            transition: 'all 0.2s',
          }}
          onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(248, 113, 113, 0.1)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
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
              style={{
                padding: '0.7rem 1.5rem',
                borderRadius: '10px',
                background: '#dc2626',
                color: 'white',
                border: 'none',
                cursor: 'pointer',
                fontFamily: 'var(--font-body)',
                fontWeight: 700,
                opacity: deleting ? 0.5 : 1,
              }}
            >
              {deleting ? '삭제 중...' : '영구 삭제'}
            </button>
            <button
              onClick={() => { setShowConfirm(false); setPassword(''); setError(''); }}
              className="btn-ghost"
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
          borderRadius: '10px',
          background: readOnly ? 'rgba(10, 8, 20, 0.4)' : 'rgba(10, 8, 20, 0.6)',
          border: '1px solid var(--border-subtle)',
          fontSize: '0.95rem',
          color: readOnly ? 'var(--text-secondary)' : 'var(--text-primary)',
        }}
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
  fontFamily: 'var(--font-audiowide), Audiowide, sans-serif',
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
