'use client';

// app/history/page.tsx
//
// 사용자별 이미지 생성 기록
// - 한 줄에: 체크박스 · 썸네일 · 프롬프트 · 메타 · 재생성 버튼
// - 다중 선택 + 일괄 삭제
// - 최대 30개, 7일 자동 삭제 (TTL)

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import CosmicBackground from '@/components/CosmicBackground';

interface HistoryItem {
  id: string;
  prompt: string;
  ratio: string;
  quality: string;
  steps: number;
  seed: number;
  thumbnail: string;
  createdAt: string;
  profile?: 'turbo' | 'base-dev';
  originalUrl?: string | null;
  expiresAt?: string | null;
  credits?: number | null;
  creditStatus?: 'unknown' | 'pending' | 'charged' | 'exempt' | 'refunded';
  generation?: {
    profile?: 'turbo' | 'base-dev';
    steps?: number;
    credits?: number;
  };
}

export default function HistoryPage() {
  const router = useRouter();
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [authChecking, setAuthChecking] = useState(true);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);

  // 인증 확인
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/auth/me');
        if (!res.ok) {
          router.replace('/login');
          return;
        }
        const accountData = await res.json();
        setTotalCount(Number.isFinite(accountData.totalCount) ? accountData.totalCount : 0);
        setAuthChecking(false);
      } catch {
        router.replace('/login');
      }
    })();
  }, [router]);

  const loadItems = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/history');
      if (!res.ok) {
        setError('기록을 불러올 수 없습니다');
        setItems([]);
        return;
      }
      const data = await res.json();
      setItems(data.items || []);
      setHasMore(data.hasMore === true);
      setNextOffset(data.nextOffset || 0);
      setSelected(new Set());
    } catch {
      setError('네트워크 오류');
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMore = async () => {
    setWorking(true);
    try {
      const res = await fetch(`/api/history?offset=${nextOffset}`, { cache: 'no-store' });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setItems(previous => [...new Map([...previous, ...data.items].map(item => [item.id, item])).values()]);
      setHasMore(data.hasMore === true); setNextOffset(data.nextOffset);
    } catch { setError('추가 기록을 불러오지 못했습니다. 다시 시도해주세요.'); }
    finally { setWorking(false); }
  };

  useEffect(() => {
    if (!authChecking) loadItems();
  }, [authChecking, loadItems]);

  // 전체 선택 토글
  const toggleSelectAll = () => {
    if (selected.size === items.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(items.map((i) => i.id)));
    }
  };

  // 개별 토글
  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // 선택 삭제
  const handleDeleteSelected = async () => {
    if (selected.size === 0) return;
    if (!confirm(`선택한 ${selected.size}개 기록을 삭제할까요?`)) return;

    setWorking(true);
    try {
      const res = await fetch('/api/history', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: Array.from(selected) }),
      });
      if (res.ok) {
        await loadItems();
      } else {
        setError('삭제 실패');
      }
    } catch {
      setError('네트워크 오류');
    } finally {
      setWorking(false);
    }
  };

  // 전체 삭제
  const handleDeleteAll = async () => {
    if (items.length === 0) return;
    if (!confirm(`모든 기록 ${items.length}개를 삭제할까요? 이 작업은 되돌릴 수 없습니다.`)) return;

    setWorking(true);
    try {
      const res = await fetch('/api/history/all', { method: 'DELETE' });
      if (res.ok) {
        await loadItems();
      } else {
        setError('전체 삭제 실패');
      }
    } catch {
      setError('네트워크 오류');
    } finally {
      setWorking(false);
    }
  };

  // 재생성 — /generate 페이지로 파라미터 전달
  const handleRegenerate = (item: HistoryItem) => {
    const profile = item.generation?.profile ?? item.profile;
    const params = new URLSearchParams({
      prompt: item.prompt,
      ratio: item.ratio,
      quality: item.quality,
      steps: String(item.steps),
      seed: String(item.seed),
    });
    if (profile) params.set('profile', profile);
    router.push(`/generate?${params}`);
  };

  if (authChecking) {
    return (
      <>
        <CosmicBackground position="center" />
        <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
          <p>인증 확인 중...</p>
        </main>
      </>
    );
  }

  const allSelected = items.length > 0 && selected.size === items.length;
  const anySelected = selected.size > 0;

  return (
    <>
      <CosmicBackground position="center" />
      <Navbar variant="authenticated" />

      <main
        className="tech-page tech-history-page"
        style={{
          position: 'relative',
          zIndex: 1,
          minHeight: '100vh',
          padding: '100px 1.5rem 4rem',
        }}
      >
        <div style={{ maxWidth: '900px', margin: '0 auto' }}>
          {/* 헤더 */}
          <div className="tech-page-header" style={{ marginBottom: '1.5rem' }}>
            <h1
              className="text-glow"
              style={{
                fontFamily: 'var(--font-audiowide), Audiowide, sans-serif',
                fontSize: 'clamp(1.75rem, 4vw, 2.5rem)',
                marginBottom: '0.4rem',
              }}
            >
              MY HISTORY
            </h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              원본 보관 · FREE 7일 / PRO 30일 · 만료 전에 다운로드해주세요
            </p>
          </div>

          {/* 툴바 */}
          <div
            className="glass-card"
            style={{
              padding: '0.85rem 1rem',
              marginBottom: '1rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              flexWrap: 'wrap',
            }}
          >
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                cursor: 'pointer',
                color: 'var(--text-secondary)',
                fontSize: '0.88rem',
              }}
            >
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleSelectAll}
                disabled={items.length === 0 || working}
                style={{
                  accentColor: 'var(--accent-violet)',
                  width: '16px',
                  height: '16px',
                  cursor: 'pointer',
                }}
              />
              전체 선택
            </label>

            <button
              onClick={handleDeleteSelected}
              disabled={!anySelected || working}
              className="btn-ghost"
              style={{
                padding: '0.45rem 0.9rem',
                fontSize: '0.85rem',
                color: anySelected ? '#fca5a5' : 'var(--text-muted)',
              }}
            >
              선택 삭제 {anySelected ? `(${selected.size})` : ''}
            </button>

            <button
              onClick={handleDeleteAll}
              disabled={items.length === 0 || working}
              className="btn-ghost"
              style={{
                padding: '0.45rem 0.9rem',
                fontSize: '0.85rem',
                color: items.length > 0 ? '#fca5a5' : 'var(--text-muted)',
              }}
            >
              전체 삭제
            </button>

            <div style={{ flex: 1 }} />

            <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
              누적 {totalCount.toLocaleString('ko-KR')}회 · 표시 {items.length}개
            </span>
          </div>

          {error && (
            <div
              role="alert"
              style={{
                padding: '0.75rem 1rem',
                marginBottom: '1rem',
                borderRadius: '0.5rem',
                fontSize: '0.85rem',
                background: 'rgba(248, 113, 113, 0.1)',
                border: '1px solid rgba(248, 113, 113, 0.3)',
                color: '#fca5a5',
              }}
            >
              {error}
            </div>
          )}

          {/* 목록 */}
          {loading ? (
            <div className="glass-card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>
              로딩 중...
            </div>
          ) : items.length === 0 ? (
            <div className="glass-card" style={{ padding: '3rem', textAlign: 'center' }}>
              <div style={{ fontSize: '3rem', marginBottom: '1rem', opacity: 0.3, color: 'var(--accent-violet-glow)' }}>◇</div>
              <p style={{ color: 'var(--text-secondary)', marginBottom: '0.4rem' }}>아직 기록이 없습니다</p>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>이미지를 생성하면 자동으로 기록됩니다</p>
            </div>
          ) : (
            <div className="glass-card" style={{ padding: 0, overflow: 'hidden' }}>
              {items.map((item, idx) => (
                <HistoryRow
                  key={item.id}
                  item={item}
                  selected={selected.has(item.id)}
                  onToggle={() => toggleSelect(item.id)}
                  onRegenerate={() => handleRegenerate(item)}
                  isLast={idx === items.length - 1}
                  disabled={working}
                />
              ))}
            </div>
          )}
          {hasMore && <button className="btn-ghost" disabled={working} onClick={() => void loadMore()} style={{ marginTop: '1rem', width: '100%' }}>이전 기록 더 보기</button>}
        </div>
      </main>
    </>
  );
}

function HistoryRow({
  item,
  selected,
  onToggle,
  onRegenerate,
  isLast,
  disabled,
}: {
  item: HistoryItem;
  selected: boolean;
  onToggle: () => void;
  onRegenerate: () => void;
  isLast: boolean;
  disabled: boolean;
}) {
  const actualProfile = item.generation?.profile ?? item.profile;
  const actualSteps = item.generation?.steps ?? item.steps;
  const actualCredits = item.generation?.credits ?? item.credits;
  return (
    <div
      className="tech-list-row history-row"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '1rem',
        padding: '0.85rem 1rem',
        borderBottom: isLast ? 'none' : '1px solid var(--border-subtle)',
        background: selected ? 'rgba(139, 92, 246, 0.08)' : 'transparent',
        transition: 'background 0.15s',
      }}
    >
      {/* 체크박스 */}
      <input
        type="checkbox"
        checked={selected}
        onChange={onToggle}
        disabled={disabled}
        style={{
          accentColor: 'var(--accent-violet)',
          width: '16px',
          height: '16px',
          cursor: 'pointer',
          flexShrink: 0,
        }}
      />

      {/* 썸네일 */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="history-thumbnail"
        src={item.thumbnail}
        alt="썸네일"
        style={{
          width: '64px',
          height: '64px',
          objectFit: 'cover',
          borderRadius: '6px',
          flexShrink: 0,
          background: '#000',
          border: '1px solid var(--border-subtle)',
        }}
      />

      {/* 프롬프트 + 메타 */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <p
          style={{
            color: 'var(--text-primary)',
            fontSize: '0.9rem',
            marginBottom: '0.3rem',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            wordBreak: 'break-word',
          }}
          title={item.prompt}
        >
          {item.prompt}
        </p>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
          {actualProfile ? (actualProfile === 'base-dev' ? 'ADVANCED' : 'FAST') : '기존 모델 기록'} · {item.ratio} · {({ low: '낮음', medium: '표준', high: '높음' } as Record<string, string>)[item.quality] ?? item.quality} · Steps {actualSteps}
          {' · '}Seed {item.seed} · {formatRelative(item.createdAt)}
        </p>
        <Link href="/credit" style={{ display: 'inline-block', marginTop: '0.4rem', padding: '0.3rem 0', color: 'var(--accent-green-glow)', fontSize: '0.75rem', textDecoration: 'underline', textUnderlineOffset: '3px' }}>
          {typeof actualCredits === 'number'
            ? `사용 ${actualCredits.toLocaleString('ko-KR')} C${item.creditStatus === 'refunded' ? ' · 전액 반환' : item.creditStatus === 'exempt' ? ' · 관리자 면제' : ''}`
            : item.creditStatus === 'pending' ? '크레딧 정산 중' : '사용 크레딧 · 기록 없음'}
          {' '}<span aria-hidden="true">↗</span>
        </Link>
        {item.originalUrl && <div style={{ marginTop: '.35rem', fontSize: '.74rem', lineHeight: 1.7 }}>
          <a href={item.originalUrl} style={{ color: 'var(--accent-green-glow)', textDecoration: 'underline' }}>원본 다운로드</a>
          {item.expiresAt && <span style={{ marginLeft: '.5rem', color: new Date(item.expiresAt).getTime() - Date.now() < 2 * 86400_000 ? '#f1d799' : 'var(--text-muted)' }}>
            {new Date(item.expiresAt).toLocaleDateString('ko-KR')}까지 보관
            {new Date(item.expiresAt).getTime() - Date.now() < 2 * 86400_000 ? ' · 곧 만료됩니다. 지금 저장해주세요.' : ''}
          </span>}
        </div>}
      </div>

      {/* 재생성 버튼 */}
      <button
        onClick={onRegenerate}
        disabled={disabled}
        className="btn-ghost"
        style={{
          padding: '0.5rem 0.9rem',
          fontSize: '0.82rem',
          flexShrink: 0,
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.35rem',
          color: 'var(--accent-violet-glow)',
        }}
        title="같은 설정으로 재생성"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="23 4 23 10 17 10" />
          <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
        </svg>
        재생성
      </button>
    </div>
  );
}

function formatRelative(iso: string): string {
  const now = Date.now();
  const t = new Date(iso).getTime();
  const diff = Math.floor((now - t) / 1000);
  if (diff < 60) return '방금 전';
  if (diff < 3600) return `${Math.floor(diff / 60)}분 전`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}시간 전`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}일 전`;
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}
