'use client';
import { useEffect } from 'react';

/** Pointer-local decoration only; never submits an action. */
export default function InterfaceMotion() {
  useEffect(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const ripples = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
    const animations = new Set<Animation>();
    const feedback = (target: EventTarget | null, x?: number, y?: number) => {
      if (reduced.matches || !(target instanceof Element)) return;
      const host = target.closest<HTMLElement>('button, a.btn-primary, a.btn-ghost, .home-tech-button, .home-tech-button-ghost');
      if (!host || host.matches(':disabled, [aria-disabled="true"], .orbit-card, .orbit-dots button, [data-no-ripple]')) return;
      const rect = host.getBoundingClientRect(), diameter = Math.hypot(rect.width, rect.height) * 2;
      const ink = document.createElement('span');
      ink.className = 'interface-ink'; ink.setAttribute('aria-hidden', 'true');
      Object.assign(ink.style, { width: `${diameter}px`, height: `${diameter}px`, left: `${(x ?? rect.left + rect.width / 2) - rect.left}px`, top: `${(y ?? rect.top + rect.height / 2) - rect.top}px` });
      host.classList.add('ink-surface'); host.appendChild(ink);
      ripples.set(ink, setTimeout(() => { ink.remove(); ripples.delete(ink); }, 620));
      if (host.matches('.dice-btn, .attach-btn, [data-jelly]')) {
        const animation = host.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12,.84)', offset: .2 }, { transform: 'scale(.94,1.07)', offset: .48 }, { transform: 'scale(1.03,.97)', offset: .72 }, { transform: 'scale(1)' }], { duration: 460, easing: 'cubic-bezier(.2,.7,.3,1)' });
        animations.add(animation); animation.onfinish = () => animations.delete(animation);
      }
    };
    const pointer = (event: PointerEvent) => feedback(event.target, event.clientX, event.clientY);
    const keyboard = (event: KeyboardEvent) => { if (!event.repeat && (event.key === 'Enter' || event.key === ' ')) feedback(event.target); };
    document.addEventListener('pointerdown', pointer, { passive: true }); document.addEventListener('keydown', keyboard);
    return () => { document.removeEventListener('pointerdown', pointer); document.removeEventListener('keydown', keyboard); ripples.forEach((timer, ink) => { clearTimeout(timer); ink.remove(); }); animations.forEach((animation) => animation.cancel()); };
  }, []);
  return null;
}
