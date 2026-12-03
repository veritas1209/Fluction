'use client';

// 이미지 생성 파라미터 좌측 패널
// 데스크탑: 항상 펼쳐진 사이드바
// 모바일: 좌측 슬라이드 인 + 오버레이

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Ratio, Quality,
  RESOLUTION_PRESETS,
} from '@/lib/workflow';
import { PublicGenerationProfile } from '@/lib/generation-profile';
import type { CreditAccountView } from '@/lib/credits';
import StepsControl from './StepsControl';
import GridSpotlight from './GridSpotlight';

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
  aiPaused?: boolean;
}

const RATIOS: Ratio[] = ['1:1', '16:9', '9:16', '4:3', '3:4'];
const QUALITIES: { value: Quality; label: string }[] = [
  { value: 'low',    label: '낮음' },
  { value: 'medium', label: '표준' },
  { value: 'high',   label: '높음' },
];

export default function GenerationPanel({ params, profiles, account, onChange, mobileOpen, onMobileClose, aiPaused = false }: Props) {
  const profile = profiles.find((item) => item.id === params.profile) ?? null;
  const [portalReady, setPortalReady] = useState(false);
  const [proModalOpen, setProModalOpen] = useState(false);
  const proModalRef = useRef<HTMLDivElement>(null);
  const lockedTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mobilePanelRef = useRef<HTMLElement>(null);
  const mobileCloseRef = useRef(onMobileClose);
  const proModalOpenRef = useRef(proModalOpen);
  mobileCloseRef.current = onMobileClose;
  proModalOpenRef.current = proModalOpen;

  useEffect(() => setPortalReady(true), []);

  const closeProModal = useCallback(() => {
    setProModalOpen(false);
    window.requestAnimationFrame(() => lockedTriggerRef.current?.focus());
  }, []);

  // A translated-offscreen panel is still keyboard-accessible unless made inert.
  useEffect(() => {
    if (!mobileOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const panelElement = mobilePanelRef.current;
    const media = window.matchMedia('(min-width: 1100px)');
    const focusable = () => Array.from(panelElement?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) ?? []).filter(item => item.getClientRects().length > 0);
    const frame = window.requestAnimationFrame(() => focusable()[0]?.focus());
    const onResize = () => { if (media.matches) mobileCloseRef.current(); };
    const onKey = (e: KeyboardEvent) => {
      if (proModalOpenRef.current) return;
      if (e.key === 'Escape') { e.preventDefault(); mobileCloseRef.current(); }
      if (e.key !== 'Tab') return;
      const items = focusable();
      const first = items[0]; const last = items[items.length - 1];
      if (!first || !panelElement?.contains(document.activeElement)
        || (e.shiftKey && document.activeElement === first)
        || (!e.shiftKey && document.activeElement === last)) {
        e.preventDefault();
        (e.shiftKey ? last : first)?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    media.addEventListener('change', onResize);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKey);
      media.removeEventListener('change', onResize);
      if (previousFocus?.isConnected && previousFocus.getClientRects().length > 0) previousFocus.focus();
    };
  }, [mobileOpen]);

  useEffect(() => {
    if (!proModalOpen) return;
    const modal = proModalRef.current;
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusable = () => Array.from(modal?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ) ?? []);
    window.requestAnimationFrame(() => focusable()[0]?.focus());
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeProModal();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = previousBodyOverflow;
    };
  }, [closeProModal, proModalOpen]);

  // 패널 본문 렌더링
  const panel = (
    <div className="panel-inner">
      <GridSpotlight />
      <div className={aiPaused ? 'panel-status is-paused' : 'panel-status'} role="status">
        <span>생성 설정</span>
        <span>{aiPaused ? '다른 작업 처리 중' : '준비 완료'}</span>
      </div>
      <Section title="생성 방식">
        <div className="model-options" role="radiogroup" aria-label="생성 모델">
          {profiles.map((item) => {
            const advanced = item.id === 'base-dev';
            const locked = advanced && !account?.canUseAdvanced;
            return (
              <button
                key={item.id}
                type="button"
                role={locked ? undefined : 'radio'}
                aria-checked={locked ? undefined : params.profile === item.id}
                aria-haspopup={locked ? 'dialog' : undefined}
                aria-label={locked ? 'ADVANCED · 프로 이용 안내 열기' : undefined}
                aria-controls={locked ? 'pro-model-lock-dialog' : undefined}
                onClick={(event) => {
                  if (locked) {
                    lockedTriggerRef.current = event.currentTarget;
                    setProModalOpen(true);
                    return;
                  }
                  onChange({ ...params, profile: item.id, steps: item.defaultSteps });
                }}
                className={`model-option ${params.profile === item.id ? 'active' : ''} ${locked ? 'locked' : ''}`}
              >
                <span className="model-option-copy">
                  <strong>{item.id === 'turbo' ? 'FAST' : 'ADVANCED'}</strong>
                  <small>{item.id === 'turbo' ? '100 크레딧' : '150 크레딧부터'}</small>
                </span>
                <span className={`model-access ${advanced ? 'pro' : ''} ${locked ? 'locked' : ''}`}>
                  {locked && (
                    <svg aria-hidden="true" width="10" height="10" viewBox="0 0 16 16" fill="none">
                      <rect x="3" y="7" width="10" height="7" rx="1" stroke="currentColor" strokeWidth="1.5" />
                      <path d="M5 7V5a3 3 0 0 1 6 0v2" stroke="currentColor" strokeWidth="1.5" />
                    </svg>
                  )}
                  {advanced ? 'PRO' : 'FREE'}
                </span>
              </button>
            );
          })}
        </div>
      </Section>

      <Divider />
      {/* ─── 비율 ─── */}
      <Section title="화면 비율">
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
      <Section title="해상도">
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
        <StepsControl profile={profile} value={params.steps} onChange={(steps) => onChange({ ...params, steps })} />
        <p className="hint">
          {profile?.fixedSteps ? `빠른 생성은 ${profile.defaultSteps}회로 고정돼요.` : '기본 28회 · 초과 시 1회당 10 크레딧'}
        </p>
      </Section>

      {/* ─── Seed ─── */}
      <Section title="Seed">
        <div className="seed-row">
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder="비워두면 자동 선택"
            aria-label="그림 고정 번호"
            value={params.seed}
            onChange={(e) => {
              // 숫자만 허용
              const v = e.target.value.replace(/[^0-9]/g, '');
              onChange({ ...params, seed: v });
            }}
            className="input-glass"
            style={{ flex: 1, minWidth: 0, fontSize: 'calc(var(--panel-unit, 1rem) * .85)', padding: 'calc(var(--panel-unit, 1rem) * .5) calc(var(--panel-unit, 1rem) * .7)' }}
          />
          <button
            onClick={() => onChange({ ...params, seed: String(Math.floor(Math.random() * 1_000_000_000)) })}
            className="dice-btn"
            title="번호 무작위 선택"
            aria-label="번호 무작위 선택"
          >
            <svg className="seed-dice-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
              <path d="m12 2.8 9 4.5v9.4l-9 4.5-9-4.5V7.3Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              <path d="m3.5 7.6 8.5 4.2 8.5-4.2M12 11.8v8.8" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
              <g fill="currentColor"><ellipse cx="12" cy="7.2" rx="1.1" ry=".65" /><ellipse cx="7.1" cy="11.7" rx=".7" ry=".95" /><ellipse cx="8.7" cy="16.1" rx=".7" ry=".95" /><ellipse cx="16.9" cy="11.7" rx=".7" ry=".95" /><ellipse cx="15.4" cy="16.3" rx=".7" ry=".95" /></g>
            </svg>
          </button>
        </div>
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
      <aside id="generation-mobile-settings" ref={mobilePanelRef} className={`panel-mobile ${mobileOpen ? 'open' : ''}`}
        inert={!mobileOpen} aria-hidden={!mobileOpen} role="dialog" aria-modal={mobileOpen || undefined}
        aria-label="생성 설정">
        <div className="mobile-header">
          <span className="mobile-title">설정</span>
          <button onClick={onMobileClose} className="close-btn" aria-label="닫기">
            <span className={`button-morph-bars${mobileOpen ? ' is-open' : ''}`} aria-hidden="true"><i /><i /><i /></span>
          </button>
        </div>
        {panel}
      </aside>

      {portalReady && proModalOpen && createPortal(
        <div className="pro-lock-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeProModal();
        }}>
          <div
            ref={proModalRef}
            id="pro-model-lock-dialog"
            className="pro-lock-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pro-lock-title"
            aria-describedby="pro-lock-description"
          >
            <div className="pro-lock-signal" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 16 16" fill="none">
                <rect x="3" y="7" width="10" height="7" rx="1" stroke="currentColor" strokeWidth="1.5" />
                <path d="M5 7V5a3 3 0 0 1 6 0v2" stroke="currentColor" strokeWidth="1.5" />
              </svg>
              <span>프로 멤버십 전용</span>
            </div>
            <h2 id="pro-lock-title">ADVANCED</h2>
            <p id="pro-lock-description">프로 멤버십 이용 기간에만 선택할 수 있습니다.</p>
            <button type="button" className="pro-lock-confirm" onClick={closeProModal}>확인</button>
          </div>
        </div>,
        document.body,
      )}

      <style jsx>{`
        /* ────────────────────────────────
           패널 본문 (데탑/모바일 공통)
           ──────────────────────────────── */
        :global(.panel-inner) {
          position: relative;
          isolation: isolate;
          padding: calc(var(--panel-unit, 1rem) * 1.75) calc(var(--panel-unit, 1rem) * 1.5);
          box-sizing: border-box;
          width: 100%;
        }

        :global(.panel-status) {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 0.75rem;
          margin: calc(var(--panel-unit, 1rem) * -.25) 0 calc(var(--panel-unit, 1rem) * 1.4);
          padding-bottom: calc(var(--panel-unit, 1rem) * .8);
          border-bottom: 1px solid rgba(var(--accent-highlight-rgb), 0.52);
          color: var(--accent-highlight-glow);
          font-family: var(--font-body);
          font-size: calc(var(--panel-unit, 1rem) * .62);
          letter-spacing: 0.11em;
        }

        :global(.panel-status span:last-child)::before {
          content: '';
          display: inline-block;
          width: 5px;
          height: 5px;
          margin-right: 0.4rem;
          background: var(--accent-highlight);
          box-shadow: 0 0 9px var(--accent-highlight);
        }
        :global(.panel-status.is-paused) {
          color: #e6c477;
          border-bottom-color: rgba(230, 196, 119, 0.45);
        }
        :global(.panel-status.is-paused span:last-child)::before {
          background: #e6c477;
          box-shadow: none;
        }

        /* ────────────────────────────────
           데스크탑 — 좌측 고정 사이드바
           ──────────────────────────────── */
        .panel-desktop {
          --panel-unit: clamp(1rem, calc(.5vw + 9.17px), 1.4rem);
          display: none;
          position: sticky;
          top: 88px;
          align-self: start;
          width: 100%;
          height: calc(var(--layout-viewport-height, 100dvh) - 88px - max(16px, env(safe-area-inset-bottom)));
          min-width: 0;
          box-sizing: border-box;
          border-radius: 16px;
          border: 1px solid rgba(131, 96, 220, 0.42);
          background:
            linear-gradient(rgba(var(--accent-highlight-rgb), 0.045) 1px, transparent 1px),
            linear-gradient(90deg, rgba(var(--accent-highlight-rgb), 0.045) 1px, transparent 1px),
            linear-gradient(145deg, rgba(22, 16, 45, 0.94), rgba(8, 7, 20, 0.9));
          background-size: 26px 26px, 26px 26px, auto;
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          border-right: 1px solid var(--border-subtle);
          overflow-y: auto;
          overscroll-behavior-y: contain;
          z-index: 5;
          box-shadow:
            0 0 24px rgba(143, 76, 255, 0.2),
            inset 0 1px rgba(var(--accent-highlight-rgb), 0.18);
        }

        @media (min-width: 1100px) {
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
          overscroll-behavior-y: contain;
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

        @media (min-width: 1100px) {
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
          background: var(--button-gradient);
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
          background: var(--button-gradient);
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
          font-size: calc(var(--panel-unit, 1rem) * .72);
          letter-spacing: 0.05em;
          color: var(--text-secondary);
          text-transform: uppercase;
          margin-bottom: calc(var(--panel-unit, 1rem) * .6);
          display: block;
          padding-left: 0.1rem;
        }

        :global(.grid-3) {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: calc(var(--panel-unit, 1rem) * .4);
        }

        :global(.option-btn) {
          padding: calc(var(--panel-unit, 1rem) * .5) 0;
          border-radius: 8px;
          border: 1px solid var(--border-subtle);
          background: rgba(10, 8, 20, 0.4);
          color: var(--text-secondary);
          font-family: var(--font-body);
          font-size: calc(var(--panel-unit, 1rem) * .8);
          cursor: pointer;
          transition: all 0.15s;
        }

        :global(.option-btn:hover) {
          border-color: var(--button-periwinkle);
        }

        :global(.option-btn:disabled) {
          cursor: not-allowed;
          opacity: 0.38;
        }

        :global(.option-btn.active) {
          background: var(--button-gradient);
          border-color: var(--button-periwinkle);
          color: var(--button-gradient-foreground);
          text-shadow: 0 1px 2px rgba(13,13,52,.65);
          font-weight: 700;
          box-shadow: 0 0 12px rgba(139, 92, 246, 0.25);
        }

        :global(.hint) {
          margin-top: calc(var(--panel-unit, 1rem) * .5);
          font-size: calc(var(--panel-unit, 1rem) * .7);
          color: var(--text-muted);
        }

        :global(.divider) {
          height: 1px;
          background: linear-gradient(90deg,transparent,var(--button-indigo) 20%,var(--button-periwinkle) 80%,transparent);
          margin: calc(var(--panel-unit, 1rem) * 1.25) 0;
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
          color: var(--accent-highlight-glow);
          font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
          font-size: 0.62rem;
          letter-spacing: 0.04em;
          text-align: right;
        }

        :global(.model-options) {
          display: grid;
          gap: calc(var(--panel-unit, 1rem) * .45);
        }

        :global(.model-option) {
          display: flex;
          min-height: calc(var(--panel-unit, 1rem) * 3.625);
          align-items: center;
          justify-content: space-between;
          gap: 0.7rem;
          width: 100%;
          padding: calc(var(--panel-unit, 1rem) * .65) calc(var(--panel-unit, 1rem) * .7);
          border: 1px solid var(--border-subtle);
          background: rgba(3, 7, 15, 0.72);
          color: var(--text-secondary);
          font-family: var(--font-body);
          text-align: left;
          cursor: pointer;
          border-radius: 11px;
          overflow: hidden;
          clip-path: none;
        }

        :global(.model-option.active) {
          border-color: var(--button-periwinkle);
          background: var(--button-gradient);
          box-shadow: inset 3px 0 #fff;
        }

        :global(.model-option.active .model-option-copy strong),
        :global(.model-option.active .model-option-copy small) { color: var(--button-gradient-foreground); text-shadow: 0 1px 2px rgba(13,13,52,.65); }
        :global(.model-option.active .model-access) { color: var(--button-gradient-foreground); border-color: rgba(255,255,255,.5); }

        :global(.model-option.locked) {
          border-color: rgba(222, 178, 72, 0.32);
          cursor: pointer;
        }

        :global(.model-option.locked:hover) {
          border-color: rgba(235, 194, 91, 0.68);
          background: linear-gradient(90deg, rgba(222, 178, 72, 0.07), transparent), rgba(3, 7, 15, 0.78);
        }

        :global(.model-option:focus-visible),
        .close-btn:focus-visible,
        :global(.option-btn:focus-visible),
        :global(.dice-btn:focus-visible),
        :global(.slider:focus-visible) {
          outline: 2px solid var(--button-periwinkle);
          outline-offset: 2px;
        }

        :global(.model-option-copy) {
          display: grid;
          gap: calc(var(--panel-unit, 1rem) * .18);
          min-width: 0;
        }

        :global(.model-option-copy strong) {
          color: var(--text-primary);
          font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
          font-size: calc(var(--panel-unit, 1rem) * .68);
          letter-spacing: 0.07em;
        }

        :global(.model-option-copy small) {
          color: var(--text-muted);
          font-size: calc(var(--panel-unit, 1rem) * .68);
        }

        :global(.model-access) {
          display: inline-flex;
          align-items: center;
          gap: 0.24rem;
          flex: 0 0 auto;
          padding: calc(var(--panel-unit, 1rem) * .15) calc(var(--panel-unit, 1rem) * .34);
          border: 1px solid rgba(var(--accent-highlight-rgb), 0.35);
          color: var(--accent-highlight-glow);
          font: calc(var(--panel-unit, 1rem) * .58)/1.3 var(--font-body);
          letter-spacing: 0.08em;
        }

        :global(.model-access.pro) {
          border-color: rgba(188, 156, 255, 0.4);
          color: var(--accent-violet-glow);
        }

        :global(.model-access.locked) {
          border-color: rgba(235, 194, 91, 0.58);
          color: #ebc25b;
          box-shadow: 0 0 10px rgba(222, 178, 72, 0.12);
        }

        :global(.pro-lock-backdrop) {
          position: fixed;
          inset: 0;
          z-index: 220;
          display: grid;
          place-items: center;
          padding: 1rem;
          background: rgba(1, 3, 9, 0.82);
        }

        :global(.pro-lock-dialog) {
          position: relative;
          width: min(420px, calc(100vw - 2rem));
          max-height: calc(100dvh - 2rem);
          overflow-y: auto;
          padding: 1.35rem;
          border: 1px solid rgba(235, 194, 91, 0.52);
          background:
            linear-gradient(rgba(235, 194, 91, 0.035) 1px, transparent 1px),
            linear-gradient(90deg, rgba(235, 194, 91, 0.035) 1px, transparent 1px),
            linear-gradient(145deg, rgba(19, 16, 30, 0.99), rgba(5, 8, 16, 0.99));
          background-size: 22px 22px, 22px 22px, auto;
          box-shadow: 0 24px 70px rgba(0, 0, 0, 0.58), inset 3px 0 rgba(235, 194, 91, 0.72);
          clip-path: polygon(0 12px, 12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%);
          color: var(--text-primary);
          font-family: var(--font-body);
        }

        :global(.pro-lock-signal) {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          margin-bottom: 1rem;
          color: #ebc25b;
          font: 0.62rem/1.3 ui-monospace, SFMono-Regular, Consolas, monospace;
          letter-spacing: 0.1em;
        }

        :global(.pro-lock-dialog h2) {
          margin: 0 0 0.65rem;
          color: var(--text-primary);
          font: 0.92rem/1.25 var(--font-audiowide), Audiowide, sans-serif;
          letter-spacing: 0.06em;
        }

        :global(.pro-lock-dialog p) {
          margin: 0;
          color: var(--text-secondary);
          font-size: 0.86rem;
          line-height: 1.65;
        }

        :global(.pro-lock-confirm) {
          display: block;
          width: 100%;
          margin-top: 1.2rem;
          padding: 0.65rem 0.8rem;
          border: 1px solid var(--button-border);
          background: var(--button-gradient);
          color: var(--button-foreground);
          cursor: pointer;
          font: 0.72rem/1.2 var(--font-body);
          letter-spacing: 0.05em;
        }

        :global(.pro-lock-confirm:hover) { background: var(--button-gradient); }
        :global(.pro-lock-confirm:focus-visible) {
          outline: 2px solid var(--accent-highlight-glow);
          outline-offset: 3px;
        }

        :global(.fixed-step-track) {
          position: relative;
          height: 4px;
          margin: 0.55rem 0 0.2rem;
          border-radius: 999px;
          background: linear-gradient(90deg, var(--accent-violet), var(--accent-highlight));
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
          background: var(--accent-highlight);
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
          gap: calc(var(--panel-unit, 1rem) * .4);
          align-items: stretch;
        }

        :global(.dice-btn) {
          width: calc(var(--panel-unit, 1rem) * 2.25);
          flex-shrink: 0;
          background: var(--button-gradient);
          border: 1px solid var(--button-border);
          border-radius: 8px;
          font-size: 1rem;
          cursor: pointer;
          transition: all 0.15s;
        }

        :global(.dice-btn:hover) {
          background: var(--button-gradient);
          border-color: var(--button-periwinkle);
        }
        :global(.panel-desktop .seed-dice-icon) { width:calc(var(--panel-unit) * 1.375); height:calc(var(--panel-unit) * 1.375); }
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
