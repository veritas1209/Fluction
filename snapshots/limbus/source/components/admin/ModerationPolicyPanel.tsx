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
  sexualBlockThreshold: number;
  modelEnabled: boolean;
  modelReviewThreshold: number;
  modelTimeoutMs: number;
  adminBypass: boolean;
  terms: Term[];
  updatedAt?: string;
  modelStatus?: {
    ok: boolean;
    model?: string;
    device?: string;
    cpuThreads?: number;
    parallelRequests?: number;
    latencyMs: number;
    error?: string;
  };
}

const categories: Category[] = [
  'minors', 'sexual', 'violence', 'self-harm', 'illegal', 'custom',
];

const categoryLabels: Record<Category, string> = {
  minors: '미성년자',
  sexual: '성적 콘텐츠',
  violence: '폭력',
  'self-harm': '자해',
  illegal: '불법 행위',
  custom: '기타',
};

export default function ModerationPolicyPanel() {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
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

  const setCategoryEnabled = (category: Category, enabled: boolean) => {
    if (!policy) return;
    update('terms', policy.terms.map((term) => (
      term.category === category ? { ...term, enabled } : term
    )));
    setMessage(`${category} 분류를 모두 ${enabled ? '활성화' : '비활성화'}했습니다. 일괄 적용을 눌러 저장하세요.`);
  };

  const setAllEnabled = (enabled: boolean) => {
    if (!policy) return;
    update('terms', policy.terms.map((term) => ({ ...term, enabled })));
    setMessage(`모든 단어를 ${enabled ? '활성화' : '비활성화'}했습니다. 일괄 적용을 눌러 저장하세요.`);
  };

  const resetDefaults = async () => {
    if (resetting || !window.confirm('사용자 정의 단어를 지우고 기본 검열 정책을 즉시 적용할까요?')) return;
    setResetting(true);
    setMessage('');
    try {
      const response = await fetch('/api/admin/moderation', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '기본 정책 적용 실패');
      setPolicy(data);
      setDirty(false);
      setMessage('기본 정책을 적용했습니다. 모든 기본 단어가 활성 상태입니다.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '기본 정책 적용 실패');
    } finally {
      setResetting(false);
    }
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
            항목을 편집한 뒤 우측의 일괄 적용을 누르면 실행 중인 서비스에 한 번에 반영됩니다.
          </p>
          <p style={{
            color: policy.modelStatus?.ok ? 'var(--accent-green-glow)' : '#f87171',
            fontSize: '0.76rem',
            marginTop: '0.35rem',
          }}>
            MODEL · {policy.modelStatus?.ok ? 'ONLINE' : 'OFFLINE'}
            {policy.modelStatus?.model ? ` · ${policy.modelStatus.model}` : ''}
            {policy.modelStatus?.device ? ` · ${policy.modelStatus.device.toUpperCase()}` : ''}
            {typeof policy.modelStatus?.latencyMs === 'number' ? ` · ${policy.modelStatus.latencyMs}ms` : ''}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap' }}>
          <button className="btn-ghost" onClick={resetDefaults} disabled={resetting}
            style={{ padding: '0.6rem 1rem' }}>
            {resetting ? '적용 중...' : '기본 정책 적용'}
          </button>
          <button
            className="btn-primary"
            onClick={save}
            disabled={!dirty || saving}
            style={{ padding: '0.6rem 1.1rem', opacity: !dirty ? 0.5 : 1 }}
          >
            {saving ? '적용 중...' : '변경사항 일괄 적용'}
          </button>
        </div>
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
          label="선정성 즉시 차단 점수"
          value={policy.sexualBlockThreshold}
          min={1}
          max={1000}
          onChange={(value) => update('sexualBlockThreshold', value)}
        />
        <NumberField
          label="로컬 AI 검토 점수"
          value={policy.modelReviewThreshold}
          min={0}
          max={999}
          onChange={(value) => update('modelReviewThreshold', value)}
        />
        <NumberField
          label="로컬 AI 제한시간 (ms)"
          value={policy.modelTimeoutMs}
          min={500}
          max={15000}
          step={100}
          onChange={(value) => update('modelTimeoutMs', value)}
        />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem', marginTop: '0.9rem' }}>
        <p style={{ padding: '0.75rem', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', fontSize: '0.78rem', lineHeight: 1.7 }}>
          <strong style={{ color: 'var(--accent-green-glow)' }}>선정성 · {policy.sexualBlockThreshold}점 이상 즉시 차단</strong><br />
          선정성 분류의 점수만 합산합니다. 폭력·학생·나이 관련 점수는 더하지 않습니다.
        </p>
        <p style={{ padding: '0.75rem', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', fontSize: '0.78rem', lineHeight: 1.7 }}>
          <strong style={{ color: 'var(--accent-green-glow)' }}>폭력·미성년자 관련 항목 · Qwen 맥락 검토</strong><br />
          활성 단어가 하나라도 감지되면 점수와 관계없이 AI가 판단합니다. 해당 점수만으로 즉시 차단하지 않습니다.
        </p>
      </div>
      <p style={{ color: 'var(--text-muted)', fontSize: '0.76rem', marginTop: '0.7rem', lineHeight: 1.7 }}>
        나머지 항목은 로컬 AI 검토 점수를 기준으로 판단합니다. 검토가 필요한 요청은 Qwen이 꺼져 있거나 응답하지 않으면 생성하지 않습니다.
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1rem', margin: '1rem 0' }}>
        <Check label="검열 사용" checked={policy.enabled} onChange={(v) => update('enabled', v)} />
        <Check label="Qwen3Guard 검토 사용" checked={policy.modelEnabled} onChange={(v) => update('modelEnabled', v)} />
        <Check label="관리자 우회" checked={policy.adminBypass} onChange={(v) => update('adminBypass', v)} />
      </div>

      <div style={{
        border: '1px solid var(--border-subtle)',
        padding: '0.75rem',
        marginBottom: '0.9rem',
        background: 'rgba(5, 12, 20, 0.38)',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--text-muted)', fontSize: '0.76rem', letterSpacing: '0.08em' }}>
            태그별 검열 스위치
          </span>
          <div style={{ display: 'flex', gap: '0.4rem' }}>
            <button className="btn-ghost" onClick={() => setAllEnabled(true)}
              style={{ padding: '0.35rem 0.65rem', fontSize: '0.72rem' }}>전체 활성화</button>
            <button className="btn-ghost" onClick={() => setAllEnabled(false)}
              style={{ padding: '0.35rem 0.65rem', fontSize: '0.72rem' }}>전체 비활성화</button>
          </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginTop: '0.65rem' }}>
          {categories.map((category) => {
            const categoryTerms = policy.terms.filter((term) => term.category === category);
            const enabledCount = categoryTerms.filter((term) => term.enabled).length;
            const allEnabled = categoryTerms.length > 0 && enabledCount === categoryTerms.length;
            return (
              <button
                key={category}
                className={allEnabled ? 'btn-primary' : 'btn-ghost'}
                onClick={() => setCategoryEnabled(category, !allEnabled)}
                disabled={categoryTerms.length === 0}
                aria-pressed={allEnabled}
                title={allEnabled ? `${categoryLabels[category]} 태그 전체 비활성화` : `${categoryLabels[category]} 태그 전체 활성화`}
                style={{ padding: '0.42rem 0.7rem', fontSize: '0.72rem' }}
              >
                {categoryLabels[category]} · {allEnabled ? 'ON' : 'OFF'} · {enabledCount}/{categoryTerms.length}
              </button>
            );
          })}
        </div>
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
            {categories.map((category) => (
              <option key={category} value={category}>{categoryLabels[category]}</option>
            ))}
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
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(140px, 1fr) 85px 110px 70px 55px',
          gap: '0.5rem',
          padding: '0.5rem 0',
          color: 'var(--text-muted)',
          fontSize: '0.68rem',
          letterSpacing: '0.08em',
          borderBottom: '1px solid var(--border-subtle)',
        }}>
          <span>단어 / 문구</span><span>가중치</span><span>태그</span><span>상태</span><span>관리</span>
        </div>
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
              {categories.map((category) => (
                <option key={category} value={category}>{categoryLabels[category]}</option>
              ))}
            </select>
            <button className="btn-ghost" onClick={() => updateTerm(item.id, { enabled: !item.enabled })}
              aria-pressed={item.enabled}
              title={item.enabled ? '클릭하면 비활성화됩니다.' : '클릭하면 활성화됩니다.'}
              style={{
                padding: '0.35rem',
                color: item.enabled ? 'var(--accent-green-glow)' : 'var(--text-muted)',
              }}>
              {item.enabled ? 'ON' : 'OFF'}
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
        {dirty ? ' · 저장되지 않은 변경사항 있음' : ' · 서버 적용 상태'}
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
