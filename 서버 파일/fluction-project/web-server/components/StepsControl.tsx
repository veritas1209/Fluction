'use client';

import type { PublicGenerationProfile } from '@/lib/generation-profile';
import type { CSSProperties } from 'react';

interface Props {
  profile: PublicGenerationProfile | null;
  value: number;
  onChange: (value: number) => void;
}

export default function StepsControl({ profile, value, onChange }: Props) {
  const fixed = profile?.fixedSteps === true;
  const disabled = !profile;
  const minimum = profile?.minSteps ?? value;
  const maximum = profile?.maxSteps ?? value;
  const progress = maximum > minimum ? Math.min(1, Math.max(0, (value - minimum) / (maximum - minimum))) : 1;
  return (
    <div className="flc-steps" data-mode={fixed ? 'fixed' : 'adjustable'} data-disabled={disabled}>
      <div className="flc-step-value">{profile ? value : '—'}<span>회</span></div>
      <div className="flc-gradient-control" role={fixed ? 'img' : undefined}
        aria-label={fixed ? `FAST ${profile.defaultSteps}스텝 고정` : undefined}
        style={{ '--flc-step-progress': progress } as CSSProperties}>
        <div className="flc-gradient-track" aria-hidden="true" />
        {!disabled && <div className="flc-gradient-fill" aria-hidden="true" />}
        {!fixed && (
          <input
            type="range" className="flc-step-input" aria-label="다듬기 횟수"
            aria-valuetext={`${value}회`}
            min={minimum} max={maximum}
            step={1} value={value} disabled={!profile}
            onChange={(event) => onChange(Number(event.target.value))}
          />
        )}
      </div>
      <style jsx>{`
        .flc-steps { --flc-track-height:calc(var(--panel-unit,1rem) * 1.5); --flc-control-height:calc(var(--panel-unit,1rem) * 2.75); --flc-track-top:calc(var(--panel-unit,1rem) * .625); --flc-thumb-size:calc(var(--panel-unit,1rem) * 1.75); --flc-gutter:calc(var(--panel-unit,1rem) * .125); --flc-fill-start:calc(var(--panel-unit,1rem) * 2); width:100%; }
        .flc-step-value { color:var(--accent-violet-glow); font:400 var(--panel-unit,1rem)/1.5 var(--font-audiowide),Audiowide,sans-serif; }
        .flc-step-value>span { margin-left:2px; }
        .flc-gradient-control { position:relative; width:100%; height:var(--flc-control-height); margin-top:calc(var(--panel-unit,1rem) * .1875); }
        .flc-gradient-track { position:absolute; left:0; right:0; top:var(--flc-track-top); height:var(--flc-track-height); border-radius:999px; background:#494953; pointer-events:none; }
        .flc-gradient-fill { position:absolute; left:0; top:var(--flc-track-top); width:calc(var(--flc-fill-start) + (100% - var(--flc-fill-start)) * var(--flc-step-progress)); height:var(--flc-track-height); overflow:hidden; border-radius:999px; background:var(--button-gradient); pointer-events:none; }
        .flc-gradient-fill::before { content:''; position:absolute; inset:0; opacity:.65; background-image:radial-gradient(circle at 11px 7px,rgba(255,255,255,.8) 0 .65px,transparent 1.3px),radial-gradient(circle at 28px 17px,rgba(236,222,255,.8) 0 .9px,transparent 1.7px),radial-gradient(circle at 43px 11px,rgba(255,255,255,.5) 0 .6px,transparent 1.2px); background-size:53px 23px,71px 29px,89px 31px; animation:flc-step-stars 9s ease-in-out infinite; }
        .flc-gradient-fill::after { content:''; position:absolute; inset:0 auto 0 0; width:32%; background:linear-gradient(110deg,transparent 0%,rgba(255,255,255,.06) 25%,rgba(255,255,255,.32) 50%,rgba(255,255,255,.06) 75%,transparent 100%); transform:translateX(-120%); animation:flc-step-shine 5s ease-in-out infinite; }
        .flc-steps[data-disabled='true'] .flc-step-value { color:var(--text-muted,#9b9baa); }
        .flc-step-input { position:relative; z-index:1; display:block; width:calc(100% - var(--flc-gutter) * 2); height:var(--flc-control-height); margin:0 var(--flc-gutter); padding:0; border:0; background:transparent; -webkit-appearance:none; appearance:none; cursor:grab; touch-action:pan-y; }
        .flc-step-input:active { cursor:grabbing; }
        .flc-step-input::-webkit-slider-runnable-track { height:var(--flc-track-height); border:0; background:transparent; }
        .flc-step-input::-moz-range-track { height:var(--flc-track-height); border:0; background:transparent; }
        .flc-step-input::-moz-range-progress { background:transparent; }
        .flc-step-input::-webkit-slider-thumb { -webkit-appearance:none; box-sizing:border-box; width:var(--flc-thumb-size); height:var(--flc-thumb-size); margin-top:calc(var(--flc-gutter) * -1); border:1px solid rgba(255,255,255,.85); border-radius:50%; background:#fff; box-shadow:0 1px 4px rgba(20,10,40,.22); }
        .flc-step-input::-moz-range-thumb { box-sizing:border-box; width:var(--flc-thumb-size); height:var(--flc-thumb-size); border:1px solid rgba(255,255,255,.85); border-radius:50%; background:#fff; box-shadow:0 1px 4px rgba(20,10,40,.22); }
        .flc-step-input:focus { outline:none; }
        .flc-step-input:focus-visible { outline:2px solid #fff; outline-offset:3px; border-radius:999px; }
        .flc-step-input:disabled { cursor:default; }
        @keyframes flc-step-stars { 0%,100% { background-position:0 0,0 0,0 0; } 33% { background-position:4px -2px,-3px 2px,2px 1px; } 66% { background-position:1px 2px,2px -1px,-2px -2px; } }
        @keyframes flc-step-shine { 0% { transform:translateX(-120%); } 75%,100% { transform:translateX(420%); } }
        @media(prefers-reduced-motion:reduce) { .flc-gradient-fill::before { animation:none; } .flc-gradient-fill::after { animation:none; opacity:0; } }
        @media(forced-colors:active) { .flc-step-input { appearance:auto; -webkit-appearance:auto; } .flc-gradient-track { background:Canvas; border:1px solid CanvasText; } .flc-gradient-fill { display:none; } }
      `}</style>
    </div>
  );
}
