'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

type Category = 'minors' | 'sexual' | 'violence' | 'self-harm' | 'illegal' | 'custom';

interface Term {
  id: string;
  term: string;
  weight: number;
  category: Category;
  enabled: boolean;
}

interface Policy {
  enabled: boolean;
  blockThreshold: number;
  openaiEnabled: boolean;
  openaiReviewThreshold: number;
  openaiTimeoutMs: number;
  adminBypass: boolean;
  terms: Term[];
  updatedAt?: string;
}

const categories: Category[] = [
  'minors', 'sexual', 'violence', 'self-harm', 'illegal', 'custom',
];

export default function ModerationPolicyPanel() {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [newTerm, setNewTerm] = useState('');
  const [newWeight, setNewWeight] = useState(4);
  const [newCategory, setNewCategory] = useState<Category>('custom');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/admin/moderation', { cache: 'no-store' });
      if (!response.ok) throw new Error('검열 정책을 불러오지 못했습니다.');
      setPolicy(await response.json());
      setDirty(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '검열 정책 조회 실패');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const update = <K extends keyof Policy>(key: K, value: Policy[K]) => {
    setPolicy((current) => current ? { ...current, [key]: value } : current);
    setDirty(true);
  };

  const updateTerm = (id: string, changes: Partial<Term>) => {
    if (!policy) return;
    update('terms', policy.terms.map((term) => (
      term.id === id ? { ...term, ...changes } : term
    )));
  };

  const addTerm = () => {
    if (!policy || !newTerm.trim()) return;
    const normalized = newTerm.normalize('NFKC').trim();
    if (policy.terms.some((item) => item.term.toLowerCase() === normalized.toLowerCase())) {
      setMessage('이미 등록된 단어입니다.');
      return;
    }
    update('terms', [
      ...policy.terms,
      {
        id: `new-${crypto.randomUUID()}`,
        term: normalized,
        weight: newWeight,
        category: newCategory,
        enabled: true,
      },
    ]);
    setNewTerm('');
    setMessage('단어를 추가했습니다. 정책 저장을 눌러 적용하세요.');
  };

  const save = async () => {
    if (!policy || saving) return;
    setSaving(true);
    setMessage('');
    try {
      const response = await fetch('/api/admin/moderation', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(policy),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '검열 정책 저장 실패');
      setPolicy(data);
      setDirty(false);
      setMessage('저장 완료: 실행 중인 서비스에 즉시 반영되었습니다.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '검열 정책 저장 실패');
    } finally {
      setSaving(false);
    }
  };

  const visibleTerms = useMemo(() => {
    if (!policy) return [];
    const query = search.trim().toLowerCase();
    return policy.terms.filter((item) => (
      !query
      || item.term.toLowerCase().includes(query)
      || item.category.includes(query)
    ));
  }, [policy, search]);

  if (loading) {
    return <div className="glass-card" style={{ padding: '1.25rem' }}>검열 정책 로딩 중...</div>;
  }
  if (!policy) {
    return <div className="glass-card" style={{ padding: '1.25rem' }}>{message}</div>;
  }

  return (
    <section className="glass-card" style={{ padding: '1.25rem', marginBottom: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: '1.15rem', marginBottom: '0.3rem' }}>동적 검열 정책</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>
            로컬 가중치가 검토 점수 이상인 요청만 OpenAI Moderation으로 검토합니다.
          </p>
        </div>
        <button
          className="btn-primary"
          onClick={save}
          disabled={!dirty || saving}
          style={{ padding: '0.6rem 1.1rem', opacity: !dirty ? 0.5 : 1 }}
        >
          {saving ? '저장 중...' : '정책 저장'}
        </button>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: '0.75rem',
          marginTop: '1rem',
        }}
      >
        <NumberField
          label="즉시 차단 점수"
          value={policy.blockThreshold}
          min={1}
          max={1000}
          onChange={(value) => update('blockThreshold', value)}
        />
        <NumberField
          label="OpenAI 검토 점수"
          value={policy.openaiReviewThreshold}
          min={0}
          max={999}
          onChange={(value) => update('openaiReviewThreshold', value)}
        />
        <NumberField
          label="OpenAI 제한시간 (ms)"
          value={policy.openaiTimeoutMs}
          min={500}
          max={5000}
          step={100}
          onChange={(value) => update('openaiTimeoutMs', value)}
        />
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', margin: '1rem 0' }}>
        <Check label="검열 사용" checked={policy.enabled} onChange={(v) => update('enabled', v)} />
        <Check label="OpenAI 검토 사용" checked={policy.openaiEnabled} onChange={(v) => update('openaiEnabled', v)} />
        <Check label="관리자 우회" checked={policy.adminBypass} onChange={(v) => update('adminBypass', v)} />
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(160px, 1fr) 90px 130px auto',
          gap: '0.5rem',
          alignItems: 'end',
          marginBottom: '0.8rem',
        }}
      >
        <label style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
          새 단어/문구
          <input className="input-glass" value={newTerm} maxLength={80}
            onChange={(e) => setNewTerm(e.target.value)} style={{ width: '100%', marginTop: '0.3rem' }} />
        </label>
        <label style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
          가중치
          <input className="input-glass" type="number" min={1} max={100} value={newWeight}
            onChange={(e) => setNewWeight(Number(e.target.value))}
            style={{ width: '100%', marginTop: '0.3rem' }} />
        </label>
        <label style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
          분류
          <select className="input-glass" value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as Category)}
            style={{ width: '100%', marginTop: '0.3rem' }}>
            {categories.map((category) => <option key={category}>{category}</option>)}
          </select>
        </label>
        <button className="btn-ghost" onClick={addTerm} style={{ padding: '0.6rem 1rem' }}>추가</button>
      </div>

      <input
        className="input-glass"
        placeholder="단어 또는 분류 검색"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        style={{ width: '100%', marginBottom: '0.6rem' }}
      />

      <div style={{ maxHeight: '360px', overflow: 'auto', borderTop: '1px solid var(--border-subtle)' }}>
        {visibleTerms.map((item) => (
          <div key={item.id} style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(140px, 1fr) 85px 110px 70px 55px',
            gap: '0.5rem',
            alignItems: 'center',
            padding: '0.55rem 0',
            borderBottom: '1px solid var(--border-subtle)',
            opacity: item.enabled ? 1 : 0.5,
          }}>
            <span style={{ wordBreak: 'break-all' }}>{item.term}</span>
            <input className="input-glass" type="number" min={1} max={100} value={item.weight}
              onChange={(e) => updateTerm(item.id, { weight: Number(e.target.value) })}
              style={{ width: '100%' }} />
            <select className="input-glass" value={item.category}
              onChange={(e) => updateTerm(item.id, { category: e.target.value as Category })}
              style={{ width: '100%' }}>
              {categories.map((category) => <option key={category}>{category}</option>)}
            </select>
            <button className="btn-ghost" onClick={() => updateTerm(item.id, { enabled: !item.enabled })}
              style={{ padding: '0.35rem' }}>
              {item.enabled ? '사용' : '중지'}
            </button>
            <button className="btn-ghost"
              onClick={() => update('terms', policy.terms.filter((term) => term.id !== item.id))}
              style={{ padding: '0.35rem', color: '#f87171' }}>삭제</button>
          </div>
        ))}
      </div>
      <p style={{ color: 'var(--text-muted)', fontSize: '0.75rem', marginTop: '0.5rem' }}>
        전체 {policy.terms.length}개 · 표시 {visibleTerms.length}개
        {policy.updatedAt ? ` · 최근 저장 ${new Date(policy.updatedAt).toLocaleString('ko-KR')}` : ''}
      </p>
      {message && <p style={{ marginTop: '0.7rem', color: 'var(--accent-green-glow)', fontSize: '0.82rem' }}>{message}</p>}
    </section>
  );
}

function NumberField({
  label, value, min, max, step = 1, onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  return (
    <label style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>
      {label}
      <input className="input-glass" type="number" value={value} min={min} max={max} step={step}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ display: 'block', width: '100%', marginTop: '0.3rem' }} />
    </label>
  );
}

function Check({
  label, checked, onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', fontSize: '0.82rem' }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
