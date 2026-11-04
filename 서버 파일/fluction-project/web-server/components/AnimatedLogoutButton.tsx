'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { LogoutDoor, LogoutDoorway, LogoutFigure } from './AnimatedLogoutArtwork';
import styles from './AnimatedLogoutButton.module.css';

type Pose = CSSProperties & Record<`--${string}`, string | number>;
const rest: Pose = {
  '--figure-duration': '100', '--transform-figure': 'none', '--walking-duration': '100',
  '--transform-arm1': 'none', '--transform-wrist1': 'none',
  '--transform-arm2': 'none', '--transform-wrist2': 'none',
  '--transform-leg1': 'none', '--transform-calf1': 'none',
  '--transform-leg2': 'none', '--transform-calf2': 'none',
};
const poses: Record<string, Pose> = {
  hover: {
    '--transform-figure': 'translateX(1.5px)',
    '--transform-arm1': 'rotate(-5deg)', '--transform-wrist1': 'rotate(-15deg)',
    '--transform-arm2': 'rotate(5deg)', '--transform-wrist2': 'rotate(6deg)',
    '--transform-leg1': 'rotate(-10deg)', '--transform-calf1': 'rotate(5deg)',
    '--transform-leg2': 'rotate(20deg)', '--transform-calf2': 'rotate(-20deg)',
  },
  walking1: {
    '--figure-duration': '300', '--transform-figure': 'translateX(11px)', '--walking-duration': '300',
    '--transform-arm1': 'translateX(-4px) translateY(-2px) rotate(120deg)', '--transform-wrist1': 'rotate(-5deg)',
    '--transform-arm2': 'translateX(4px) rotate(-110deg)', '--transform-wrist2': 'rotate(-5deg)',
    '--transform-leg1': 'translateX(-3px) rotate(80deg)', '--transform-calf1': 'rotate(-30deg)',
    '--transform-leg2': 'translateX(4px) rotate(-60deg)', '--transform-calf2': 'rotate(20deg)',
  },
  walking2: {
    '--figure-duration': '400', '--transform-figure': 'translateX(17px)', '--walking-duration': '300',
    '--transform-arm1': 'rotate(60deg)', '--transform-wrist1': 'rotate(-15deg)',
    '--transform-arm2': 'rotate(-45deg)', '--transform-wrist2': 'rotate(6deg)',
    '--transform-leg1': 'rotate(-5deg)', '--transform-calf1': 'rotate(10deg)',
    '--transform-leg2': 'rotate(10deg)', '--transform-calf2': 'rotate(-20deg)',
  },
  falling1: {
    '--walking-duration': '400', '--transform-arm1': 'rotate(-60deg)', '--transform-wrist1': 'none',
    '--transform-arm2': 'rotate(30deg)', '--transform-wrist2': 'rotate(120deg)',
    '--transform-leg1': 'rotate(-30deg)', '--transform-calf1': 'rotate(-20deg)', '--transform-leg2': 'rotate(20deg)',
  },
  falling2: {
    '--walking-duration': '300', '--transform-arm1': 'rotate(-100deg)', '--transform-arm2': 'rotate(-60deg)',
    '--transform-wrist2': 'rotate(60deg)', '--transform-leg1': 'rotate(80deg)',
    '--transform-calf1': 'rotate(20deg)', '--transform-leg2': 'rotate(-60deg)',
  },
  falling3: {
    '--walking-duration': '500', '--transform-arm1': 'rotate(-30deg)', '--transform-wrist1': 'rotate(40deg)',
    '--transform-arm2': 'rotate(50deg)', '--transform-wrist2': 'none',
    '--transform-leg1': 'rotate(-30deg)', '--transform-leg2': 'rotate(20deg)', '--transform-calf2': 'none',
  },
};

// Aborting also resolves the wait, so an unmounted menu cannot hold up logout.
function wait(duration: number, signal: AbortSignal) {
  return new Promise<boolean>(resolve => {
    if (signal.aborted) { resolve(false); return; }
    const finish = () => {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve(!signal.aborted);
    };
    const timer = window.setTimeout(finish, duration);
    signal.addEventListener('abort', finish, { once: true });
  });
}

interface Props {
  onLogout: (animation: Promise<void>) => Promise<boolean>;
  onBusyChange: (busy: boolean) => void;
}

export default function AnimatedLogoutButton({ onLogout, onBusyChange }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const busyRef = useRef(false);
  const mounted = useRef(false);
  const sequence = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState('idle');
  const [pose, setPose] = useState<Pose>(rest);
  const [fall, setFall] = useState<{ x: number; y: number; width: number; edge: number; distance: number } | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; sequence.current?.abort(); };
  }, []);

  const animate = async (signal: AbortSignal) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const apply = (name: string) => {
      setPhase(name);
      setPose(previous => ({ ...previous, ...poses[name] }));
    };
    apply('walking1');
    if (!await wait(300, signal)) return;
    apply('walking2');
    if (!await wait(400, signal)) return;
    const figure = button.current?.querySelector('[data-logout-figure]')?.getBoundingClientRect();
    const frame = button.current?.getBoundingClientRect();
    if (figure && frame) {
      setFall({ x: figure.left, y: figure.top, width: figure.width, edge: frame.bottom,
        distance: Math.max(120, window.innerHeight - figure.top + 80) });
    }
    apply('falling1');
    if (!await wait(400, signal)) return;
    apply('falling2');
    if (!await wait(300, signal)) return;
    apply('falling3');
    if (!await wait(1000, signal)) return;
    setFall(null);
    setPhase('waiting');
  };

  const activate = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    onBusyChange(true);
    const controller = new AbortController();
    sequence.current = controller;
    let success = false;
    try { success = await onLogout(animate(controller.signal)); }
    finally {
      controller.abort();
      if (mounted.current && !success) {
        busyRef.current = false;
        setBusy(false); setPhase('idle'); setPose(rest); setFall(null);
        onBusyChange(false);
        button.current?.focus();
      }
    }
  };

  const hover = (active: boolean) => {
    if (!busyRef.current) setPose(active ? { ...rest, ...poses.hover } : rest);
  };

  return (
    <>
      <button
        ref={button} type="button" className={styles.button} style={pose}
        data-animated-logout data-no-ripple data-phase={phase}
        aria-label="로그아웃" aria-busy={busy} disabled={busy}
        onClick={activate}
        onPointerEnter={event => { if (event.pointerType === 'mouse') hover(true); }}
        onPointerLeave={() => hover(false)} onFocus={() => hover(true)} onBlur={() => hover(false)}
      >
        <span className={styles.label}>{busy ? '로그아웃 중…' : '로그아웃'}</span>
        <LogoutDoorway />
        <LogoutFigure />
        <LogoutDoor />
      </button>
      {busy && <span className={styles.srOnly} role="status">로그아웃 중입니다.</span>}
      {fall && createPortal(
        <div className={styles.fallViewport} aria-hidden="true" data-logout-fall
          style={{ ...pose, clipPath: `inset(${Math.max(0, fall.edge)}px 0 0 0)` }}>
          <div className={styles.fallTravel} style={{ left: fall.x, top: fall.y, width: fall.width,
            '--fall-distance': `${fall.distance}px` } as CSSProperties}>
            <LogoutFigure className={styles.floatingFigure} />
          </div>
        </div>, document.body,
      )}
    </>
  );
}
