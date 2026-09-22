'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useEffect, useRef, useState } from 'react';
import Navbar from '@/components/Navbar';
import CosmicBackground from '@/components/CosmicBackground';
import styles from './recover.module.css';

type Mode = 'id' | 'password';

function RecoveryConsole() {
  const params = useSearchParams();
  const [mode, setMode] = useState<Mode>(params.get('mode') === 'id' ? 'id' : 'password');
  const [email, setEmail] = useState('');
  const [requestId, setRequestId] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [complete, setComplete] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => { emailRef.current?.focus(); }, [mode]);

  const chooseMode = (next: Mode) => {
    setMode(next);
    setRequestId('');
    setCode('');
    setNewPassword('');
    setNewPasswordConfirm('');
    setNotice(null);
    setComplete(false);
  };

  const requestMail = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch('/api/auth/recovery/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ purpose: mode === 'id' ? 'find-id' : 'reset-password', email }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '요청을 처리할 수 없습니다');
      setNotice({ kind: 'ok', text: data.message });
      if (mode === 'password' && data.requestId) {
        setRequestId(data.requestId);
        requestAnimationFrame(() => codeRef.current?.focus());
      }
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : '요청을 처리할 수 없습니다' });
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch('/api/auth/recovery/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, email, code, newPassword, newPasswordConfirm }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '비밀번호를 변경할 수 없습니다');
      setComplete(true);
      setNotice({ kind: 'ok', text: data.message });
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : '비밀번호를 변경할 수 없습니다' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className={styles.main}>
      <section className={`${styles.console} glass-card`} aria-labelledby="recovery-title">
        <div className={styles.eyebrow}><span /> ACCOUNT RECOVERY</div>
        <h1 id="recovery-title" className={styles.title}>계정 복구</h1>
        <p className={styles.lead}>가입할 때 등록한 이메일로 안전하게 계정을 확인하세요.</p>

        <div className={styles.tabs} role="tablist" aria-label="복구 방법">
          <button type="button" role="tab" aria-selected={mode === 'id'} className={mode === 'id' ? styles.activeTab : ''} onClick={() => chooseMode('id')}>아이디 찾기</button>
          <button type="button" role="tab" aria-selected={mode === 'password'} className={mode === 'password' ? styles.activeTab : ''} onClick={() => chooseMode('password')}>비밀번호 재설정</button>
        </div>

        <div className={styles.statusLine} aria-hidden="true">
          <span className={styles.statusDot} />
          <span>{mode === 'id' ? '아이디 안내 메일' : requestId ? '보안 코드 확인' : '보안 코드 발급'}</span>
          <span className={styles.statusCode}>{requestId ? 'STEP 02' : 'STEP 01'}</span>
        </div>

        {!complete && (!requestId || mode === 'id') && (
          <form onSubmit={requestMail} className={styles.form}>
            <label htmlFor="recovery-email">가입 이메일</label>
            <input ref={emailRef} id="recovery-email" className="input-glass" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" required placeholder="name@example.com" />
            <p className={styles.hint}>계정 존재 여부와 관계없이 동일한 안내를 표시합니다.</p>
            <button className="btn-primary" type="submit" disabled={busy || !email.trim()}>{busy ? '확인 중...' : mode === 'id' ? '아이디 안내 받기' : '보안 코드 받기'}</button>
          </form>
        )}

        {!complete && mode === 'password' && requestId && (
          <form onSubmit={resetPassword} className={styles.form}>
            <div className={styles.emailReceipt}><span>전송 대상</span><strong>{email}</strong><button type="button" onClick={() => { setRequestId(''); setNotice(null); }}>변경</button></div>
            <label htmlFor="recovery-code">6자리 보안 코드</label>
            <input ref={codeRef} id="recovery-code" className="input-glass" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} required placeholder="000000" />
            <div className={styles.passwordGrid}>
              <div><label htmlFor="new-password">새 비밀번호</label><input id="new-password" className="input-glass" type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required /></div>
              <div><label htmlFor="new-password-confirm">새 비밀번호 확인</label><input id="new-password-confirm" className="input-glass" type="password" autoComplete="new-password" value={newPasswordConfirm} onChange={(event) => setNewPasswordConfirm(event.target.value)} required /></div>
            </div>
            <p className={styles.hint}>코드는 10분 동안 유효하며 5회 틀리면 새로 발급받아야 합니다.</p>
            <button className="btn-primary" type="submit" disabled={busy || code.length !== 6 || !newPassword || !newPasswordConfirm}>{busy ? '변경 중...' : '비밀번호 변경'}</button>
          </form>
        )}

        {notice && <div className={`${styles.notice} ${notice.kind === 'error' ? styles.error : styles.ok}`} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.text}</div>}

        {complete && <Link className={`${styles.loginButton} btn-primary`} href="/login">로그인 화면으로</Link>}
        <div className={styles.footer}><Link href="/login">← 로그인으로 돌아가기</Link><span>SECURE CHANNEL / TLS</span></div>
      </section>
      <aside className={styles.brief} aria-hidden="true">
        <span className={styles.briefIndex}>01—03</span>
        <div className={styles.briefRule} />
        <p>IDENTIFY</p><p>VERIFY</p><p>RESTORE</p>
      </aside>
    </main>
  );
}

export default function RecoverPage() {
  return <><CosmicBackground position="right" /><Navbar variant="minimal" /><Suspense><RecoveryConsole /></Suspense></>;
}
