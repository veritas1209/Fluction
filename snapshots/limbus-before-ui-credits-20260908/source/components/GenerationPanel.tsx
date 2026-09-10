'use client';

// 이미지 생성 파라미터 좌측 패널
// 데스크탑: 항상 펼쳐진 사이드바
// 모바일: 좌측 슬라이드 인 + 오버레이

import { useEffect } from 'react';
import {
  Ratio, Quality,
  RESOLUTION_PRESETS,
} from '@/lib/workflow';
import { PublicGenerationProfile } from '@/lib/generation-profile';
import type { CreditAccountView } from '@/lib/credits';

export interface GenParams {
  ratio: Ratio;
  quality: Quality;
  profile: PublicGenerationProfile['id'];
  steps: number;
  seed: string;   // 빈 문자열이면 랜덤
}

interface Props {
  params: GenParams;
  profiles: PublicGenerationProfile[];
  account: CreditAccountView | null;
  onChange: (params: GenParams) => void;
  mobileOpen: boolean;
  onMobileClose: () => void;
}

const RATIOS: Ratio[] = ['1:1', '16:9', '9:16', '4:3', '3:4'];
const QUALITIES: { value: Quality; label: string }[] = [
  { value: 'low',    label: 'Low'    },
  { value: 'medium', label: 'Medium' },
  { value: 'high',   label: 'High'   },
];

export default function GenerationPanel({ params, profiles, account, onChange, mobileOpen, onMobileClose }: Props) {
  const profile = profiles.find((item) => item.id === params.profile) ?? null;
  // ESC로 모바일 패널 닫기
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onMobileClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileOpen, onMobileClose]);

  // 패널 본문 렌더링
  const panel = (
    <div className="panel-inner">
      <div className="panel-status" aria-hidden="true">
        <span>GENERATION CONTROL</span>
        <span>ONLINE</span>
      </div>
      <Section title="생성 모델 (Model)">
        <div className="model-options" role="radiogroup" aria-label="생성 모델">
          {profiles.map((item) => {
            const advanced = item.id === 'base-dev';
            const locked = advanced && !account?.canUseAdvanced;
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={params.profile === item.id}
                aria-describedby={locked ? 'pro-model-help' : undefined}
                disabled={locked}
                onClick={() => onChange({
                  ...params,
                  profile: item.id,
                  steps: item.defaultSteps,
                })}
                className={`model-option ${params.profile === item.id ? 'active' : ''}`}
              >
                <span className="model-option-copy">
                  <strong>{item.id === 'turbo' ? 'FAST · TURBO' : 'ADVANCED · DEV'}</strong>
                  <small>{item.id === 'turbo' ? '8 steps 고정 · 100 C' : '10–40 steps · 150 C부터'}</small>
                </span>
                <span className={`model-access ${advanced ? 'pro' : ''}`}>
                  {locked ? 'PRO' : advanced ? 'OPEN' : 'ALL'}
                </span>
              </button>
            );
          })}
        </div>
        {!account?.canUseAdvanced && (
          <p id="pro-model-help" className="hint">Advanced 모델은 PRO 활성 기간에만 사용할 수 있습니다.</p>
        )}
      </Section>

      <Divider />
      {/* ─── 비율 ─── */}
      <Section title="비율 (Ratio)">
        <div className="grid-3">
          {RATIOS.map((r) => (
            <button
              key={r}
              onClick={() => onChange({ ...params, ratio: r })}
              className={`option-btn ${params.ratio === r ? 'active' : ''}`}
              title={`${r} 비율`}
            >
              {r}
            </button>
          ))}
        </div>
      </Section>

      <Divider />

      {/* ─── 해상도 ─── */}
      <Section title="해상도 (Quality)">
        <div className="grid-3">
          {QUALITIES.map((q) => {
            const dim = RESOLUTION_PRESETS[params.ratio][q.value];
            return (
              <button
                key={q.value}
                onClick={() => onChange({ ...params, quality: q.value })}
                className={`option-btn ${params.quality === q.value ? 'active' : ''}`}
                title={`${dim.width}×${dim.height}`}
              >
                {q.label}
              </button>
            );
          })}
        </div>
        <p className="hint">
          {(() => {
            const dim = RESOLUTION_PRESETS[params.ratio][params.quality];
            return `${dim.width} × ${dim.height}`;
          })()}
        </p>
      </Section>

      <Divider />

      {/* ─── Steps ─── */}
      <Section title="Steps">
        <div className="steps-row">
          <span className="steps-value">{params.steps}</span>
          <span className="profile-label">{profile?.label ?? '설정 로드 중'}</span>
        </div>
        {profile?.fixedSteps ? (
          <div className="fixed-step-track" aria-label={`${profile.defaultSteps}단계 고정`}>
            <span />
          </div>
        ) : (
          <>
            <input
              type="range"
              min={profile?.minSteps ?? params.steps}
              max={profile?.maxSteps ?? params.steps}
              value={params.steps}
              disabled={!profile}
              onChange={(e) => onChange({ ...params, steps: parseInt(e.target.value) })}
              className="slider"
            />
            <div className="range-labels">
              <span>{profile?.minSteps ?? '-'}</span>
              <span>{profile?.maxSteps ?? '-'}</span>
            </div>
          </>
        )}
        <p className="hint">
          {profile?.fixedSteps ? 'Turbo 최적화 · 8단계 고정' : '28 steps 기본 · 초과 1 step당 10 C'}
        </p>
      </Section>

      <Divider />

      {account && (
        <section className="credit-readout" aria-label="크레딧 현황">
          <div className="credit-readout-head">
            <span>AVAILABLE CREDIT</span>
            <strong>{account.isAdmin ? 'ADMIN' : `${account.balances.available.toLocaleString('ko-KR')} C`}</strong>
          </div>
          {!account.isAdmin && (
            <div className="credit-buckets">
              <span>일반 {account.balances.ordinary.toLocaleString('ko-KR')}</span>
              <span>PRO {account.balances.pro.toLocaleString('ko-KR')}</span>
              {account.balances.compensation > 0 && <span>보상 {account.balances.compensation.toLocaleString('ko-KR')}</span>}
              {account.balances.reserved > 0 && <span>예약 {account.balances.reserved.toLocaleString('ko-KR')}</span>}
            </div>
          )}
          <p className="hint">
            {account.membership.active
              ? `PRO ACCESS · ${formatPanelDate(account.membership.expiresAt)}까지`
              : account.membership.state === 'expired-pro'
                ? 'PRO ACCESS 종료 · 남은 PRO 크레딧은 유지됩니다'
                : `다음 일반 지급 · ${formatPanelDate(account.ordinary.nextGrantAt)}`}
          </p>
        </section>
      )}

      <Divider />

      {/* ─── Seed ─── */}
      <Section title="Seed">
        <div className="seed-row">
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder="비워두면 매번 랜덤"
            value={params.seed}
            onChange={(e) => {
              // 숫자만 허용
              const v = e.target.value.replace(/[^0-9]/g, '');
              onChange({ ...params, seed: v });
            }}
            className="input-glass"
            style={{ flex: 1, fontSize: '0.85rem', padding: '0.5rem 0.7rem' }}
          />
          <button
            onClick={() => onChange({ ...params, seed: String(Math.floor(Math.random() * 1_000_000_000)) })}
            className="dice-btn"
            title="랜덤 seed 생성"
            aria-label="랜덤 seed"
          >
            🎲
          </button>
        </div>
        <p className="hint">
          같은 seed + 프롬프트 → 같은 결과
        </p>
      </Section>
    </div>
  );

  return (
    <>
      {/* 데스크탑 — 항상 펼쳐진 사이드바 */}
      <aside className="panel-desktop">
        {panel}
      </aside>

      {/* 모바일 — 오버레이 + 슬라이드 패널 */}
      {mobileOpen && (
        <div
          className="mobile-overlay"
          onClick={onMobileClose}
          aria-hidden="true"
        />
      )}
      <aside className={`panel-mobile ${mobileOpen ? 'open' : ''}`}>
        <div className="mobile-header">
          <span className="mobile-title">설정</span>
          <button onClick={onMobileClose} className="close-btn" aria-label="닫기">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
        {panel}
      </aside>

      <style jsx>{`
        /* ────────────────────────────────
           패널 본문 (데탑/모바일 공통)
           ──────────────────────────────── */
        :global(.panel-inner) {
          padding: 1.75rem 1.5rem;
          box-sizing: border-box;
          width: 100%;
        }

        :global(.panel-status) {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 0.75rem;
          margin: -0.25rem 0 1.4rem;
          padding-bottom: 0.8rem;
          border-bottom: 1px solid rgba(0, 255, 106, 0.52);
          color: var(--accent-green-glow);
          font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
          font-size: 0.62rem;
          letter-spacing: 0.11em;
        }

        :global(.panel-status span:last-child)::before {
          content: '';
          display: inline-block;
          width: 5px;
          height: 5px;
          margin-right: 0.4rem;
          background: var(--accent-green);
          box-shadow: 0 0 9px var(--accent-green);
        }

        /* ────────────────────────────────
           데스크탑 — 좌측 고정 사이드바
           ──────────────────────────────── */
        .panel-desktop {
          display: none;
          position: fixed;
          top: 88px;
          left: 16px;
          bottom: 16px;
          width: 280px;
          box-sizing: border-box;
          border-radius: 16px;
          border: 1px solid rgba(131, 96, 220, 0.42);
          background:
            linear-gradient(rgba(0, 255, 106, 0.045) 1px, transparent 1px),
            linear-gradient(90deg, rgba(0, 255, 106, 0.045) 1px, transparent 1px),
            linear-gradient(145deg, rgba(22, 16, 45, 0.94), rgba(8, 7, 20, 0.9));
          background-size: 26px 26px, 26px 26px, auto;
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          border-right: 1px solid var(--border-subtle);
          overflow-y: auto;
          z-index: 5;
          box-shadow:
            0 0 24px rgba(143, 76, 255, 0.2),
            inset 0 1px rgba(0, 255, 106, 0.18);
        }

        @media (min-width: 1024px) {
          .panel-desktop {
            display: block;
          }
        }

        /* ────────────────────────────────
           모바일 — 슬라이드 인 + 오버레이
           ──────────────────────────────── */
        .mobile-overlay {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.55);
          backdrop-filter: blur(4px);
          z-index: 60;
          animation: fadeIn 0.2s ease-out;
        }

        .panel-mobile {
          position: fixed;
          top: 0;
          left: 0;
          bottom: 0;
          width: min(320px, 85vw);
          background: linear-gradient(145deg, rgba(22, 16, 45, 0.98), rgba(8, 7, 20, 0.98));
          backdrop-filter: blur(16px);
          -webkit-backdrop-filter: blur(16px);
          border-right: 1px solid rgba(139, 92, 246, 0.25);
          overflow-y: auto;
          z-index: 61;
          transform: translateX(-100%);
          transition: transform 0.25s ease-out;
          padding-top: 0;
          box-shadow:
            0 0 24px rgba(139, 92, 246, 0.15),
            0 0 60px rgba(139, 92, 246, 0.07),
            inset 0 0 30px rgba(139, 92, 246, 0.05);
        }

        .panel-mobile.open {
          transform: translateX(0);
        }

        @media (min-width: 1024px) {
          .panel-mobile, .mobile-overlay {
            display: none !important;
          }
        }

        .mobile-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 1rem 1.25rem;
          border-bottom: 1px solid var(--border-subtle);
          position: sticky;
          top: 0;
          background: rgba(17, 13, 36, 0.8);
          backdrop-filter: blur(12px);
          z-index: 1;
        }

        .mobile-title {
          font-family: var(--font-audiowide), Audiowide, sans-serif;
          font-size: 1rem;
          letter-spacing: 0.05em;
          color: var(--text-primary);
        }

        .close-btn {
          background: transparent;
          border: 1px solid var(--border-subtle);
          color: var(--text-primary);
          width: 32px;
          height: 32px;
          border-radius: 8px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: all 0.15s;
        }

        .close-btn:hover {
          background: var(--bg-hover);
        }

        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        /* ────────────────────────────────
           공용 — 섹션 / 버튼 / 슬라이더
           ──────────────────────────────── */
        :global(.section-title) {
          font-family: var(--font-body);
          font-size: 0.72rem;
          letter-spacing: 0.05em;
          color: var(--text-secondary);
          text-transform: uppercase;
          margin-bottom: 0.6rem;
          display: block;
          padding-left: 0.1rem;
        }

        :global(.grid-3) {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 0.4rem;
        }

        :global(.option-btn) {
          padding: 0.5rem 0;
          border-radius: 8px;
          border: 1px solid var(--border-subtle);
          background: rgba(10, 8, 20, 0.4);
          color: var(--text-secondary);
          font-family: var(--font-body);
          font-size: 0.8rem;
          cursor: pointer;
          transition: all 0.15s;
        }

        :global(.option-btn:hover) {
          border-color: var(--accent-violet);
          color: var(--text-primary);
        }

        :global(.option-btn:disabled) {
          cursor: not-allowed;
          opacity: 0.38;
        }

        :global(.option-btn.active) {
          background: linear-gradient(135deg, rgba(139, 92, 246, 0.3), rgba(109, 40, 217, 0.2));
          border-color: var(--accent-violet);
          color: var(--text-primary);
          font-weight: 700;
          box-shadow: 0 0 12px rgba(139, 92, 246, 0.25);
        }

        :global(.hint) {
          margin-top: 0.5rem;
          font-size: 0.7rem;
          color: var(--text-muted);
        }

        :global(.divider) {
          height: 1px;
          background: linear-gradient(90deg, transparent, rgba(0, 255, 106, 0.62), transparent);
          margin: 1.25rem 0;
        }

        /* Steps 슬라이더 */
        :global(.steps-row) {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 0.75rem;
          margin-bottom: 0.4rem;
        }

        :global(.steps-value) {
          font-family: var(--font-audiowide), Audiowide, sans-serif;
          color: var(--accent-violet-glow);
          font-size: 1rem;
        }

        :global(.profile-label) {
          color: var(--accent-green-glow);
          font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
          font-size: 0.62rem;
          letter-spacing: 0.04em;
          text-align: right;
        }

        :global(.model-options) {
          display: grid;
          gap: 0.45rem;
        }

        :global(.model-option) {
          display: flex;
          min-height: 58px;
          align-items: center;
          justify-content: space-between;
          gap: 0.7rem;
          width: 100%;
          padding: 0.65rem 0.7rem;
          border: 1px solid var(--border-subtle);
          background: rgba(3, 7, 15, 0.72);
          color: var(--text-secondary);
          font-family: var(--font-body);
          text-align: left;
          cursor: pointer;
          clip-path: polygon(0 7px, 7px 0, 100% 0, 100% 100%, 0 100%);
        }

        :global(.model-option.active) {
          border-color: rgba(0, 255, 106, 0.58);
          background: linear-gradient(90deg, rgba(0, 255, 106, 0.1), transparent), rgba(9, 8, 22, 0.88);
          box-shadow: inset 3px 0 var(--accent-green);
        }

        :global(.model-option:disabled) {
          cursor: not-allowed;
          opacity: 0.48;
        }

        :global(.model-option:focus-visible),
        .close-btn:focus-visible,
        :global(.option-btn:focus-visible),
        :global(.dice-btn:focus-visible),
        :global(.slider:focus-visible) {
          outline: 2px solid var(--accent-green-glow);
          outline-offset: 2px;
        }

        :global(.model-option-copy) {
          display: grid;
          gap: 0.18rem;
          min-width: 0;
        }

        :global(.model-option-copy strong) {
          color: var(--text-primary);
          font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
          font-size: 0.68rem;
          letter-spacing: 0.07em;
        }

        :global(.model-option-copy small) {
          color: var(--text-muted);
          font-size: 0.68rem;
        }

        :global(.model-access) {
          flex: 0 0 auto;
          padding: 0.15rem 0.34rem;
          border: 1px solid rgba(0, 255, 106, 0.35);
          color: var(--accent-green-glow);
          font: 0.58rem/1.3 ui-monospace, SFMono-Regular, Consolas, monospace;
          letter-spacing: 0.08em;
        }

        :global(.model-access.pro) {
          border-color: rgba(188, 156, 255, 0.4);
          color: var(--accent-violet-glow);
        }

        :global(.locked-hint) { color: var(--accent-violet-glow); }

        :global(.credit-readout) {
          padding: 0.75rem;
          border: 1px solid rgba(0, 255, 106, 0.3);
          background: linear-gradient(90deg, rgba(0, 255, 106, 0.07), transparent), rgba(3, 8, 16, 0.72);
        }

        :global(.credit-readout-head) {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          gap: 0.7rem;
          color: var(--accent-green-glow);
          font: 0.62rem/1.4 ui-monospace, SFMono-Regular, Consolas, monospace;
          letter-spacing: 0.08em;
        }

        :global(.credit-readout-head strong) {
          color: var(--text-primary);
          font-size: 0.85rem;
        }

        :global(.credit-buckets) {
          display: flex;
          flex-wrap: wrap;
          gap: 0.3rem 0.7rem;
          margin-top: 0.45rem;
          color: var(--text-muted);
          font-size: 0.67rem;
        }

        :global(.fixed-step-track) {
          position: relative;
          height: 4px;
          margin: 0.55rem 0 0.2rem;
          border-radius: 999px;
          background: linear-gradient(90deg, var(--accent-violet), var(--accent-green));
          box-shadow: 0 0 12px rgba(139, 92, 246, 0.3);
        }

        :global(.fixed-step-track span) {
          position: absolute;
          top: 50%;
          right: 0;
          width: 14px;
          height: 14px;
          border: 2px solid #fff;
          border-radius: 50%;
          background: var(--accent-green);
          transform: translateY(-50%);
        }

        :global(.slider) {
          width: 100%;
          -webkit-appearance: none;
          appearance: none;
          height: 4px;
          background: rgba(255, 255, 255, 0.1);
          border-radius: 2px;
          outline: none;
        }

        :global(.slider::-webkit-slider-thumb) {
          -webkit-appearance: none;
          appearance: none;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: var(--accent-violet);
          cursor: pointer;
          box-shadow: 0 0 12px rgba(139, 92, 246, 0.5);
          border: 2px solid #fff;
        }

        :global(.slider::-moz-range-thumb) {
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: var(--accent-violet);
          cursor: pointer;
          border: 2px solid #fff;
        }

        :global(.range-labels) {
          display: flex;
          justify-content: space-between;
          margin-top: 0.3rem;
          font-size: 0.65rem;
          color: var(--text-muted);
        }

        /* Seed */
        :global(.seed-row) {
          display: flex;
          gap: 0.4rem;
          align-items: stretch;
        }

        :global(.dice-btn) {
          width: 36px;
          background: rgba(10, 8, 20, 0.6);
          border: 1px solid var(--border-subtle);
          border-radius: 8px;
          font-size: 1rem;
          cursor: pointer;
          transition: all 0.15s;
        }

        :global(.dice-btn:hover) {
          background: var(--bg-hover);
          border-color: var(--accent-violet);
        }
      `}</style>
    </>
  );
}

// ─── 보조 컴포넌트 ───
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="section-title">{title}</span>
      {children}
    </div>
  );
}

function Divider() {
  return <div className="divider" />;
}

function formatPanelDate(value: string | null) {
  if (!value) return '-';
  return new Intl.DateTimeFormat('ko-KR', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}
