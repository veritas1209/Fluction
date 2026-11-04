'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import AmbientPage from '@/components/AmbientPage';
import { ORDINARY_DAILY_CREDITS, PRO_DAILY_CREDITS, PRO_PERIOD_CREDITS, type CreditAccountView } from '@/lib/credits';
import { CREDIT_PACKS, PRO_MONTHLY_PRICE_KRW } from '@/lib/credit-products';
import styles from './credit.module.css';

const number = (value: number) => value.toLocaleString('ko-KR');
const date = (value: string | null) => value ? new Date(value).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' }) : '—';

export default function CreditPage() {
  const [account, setAccount] = useState<CreditAccountView | null>(null);
  const [status, setStatus] = useState<'loading' | 'guest' | 'ready' | 'error'>('loading');
  const [section, setSection] = useState<'pro' | 'credits'>('pro');
  const [selected, setSelected] = useState(10_000);
  const pack = CREDIT_PACKS.find(item => item.credits === selected)!;
  const loadAccount = useCallback(async () => {
    setStatus('loading');
    try {
      const response = await fetch('/api/auth/me', { cache: 'no-store' });
      if (response.status === 401) { setAccount(null); setStatus('guest'); return; }
      if (!response.ok) throw new Error('account unavailable');
      const data = await response.json();
      if (!data.account?.balances || !data.account?.membership) throw new Error('invalid account');
      setAccount(data.account);
      setStatus('ready');
    } catch { setStatus('error'); }
  }, []);
  useEffect(() => { void loadAccount(); }, [loadAccount]);

  return (
    <AmbientPage>
      <Navbar />
      <main className={styles.page}>
        <div className={styles.content}>
          <header className={styles.heading}>
            <div>
              <p className={styles.eyebrow}>FLUCTION / CREDIT</p>
              <h1>상상을 멈추지 않도록.</h1>
              <p className={styles.subtitle}>매일의 창작에는 PRO, 필요할 때는 크레딧 충전.</p>
            </div>
            <Link className={styles.historyLink} href="/history">내 기록 <span aria-hidden="true">↗</span></Link>
          </header>

          <section className={styles.wallet} aria-label="내 크레딧" aria-live="polite">
            <div className={styles.balance}>
              <span>사용 가능한 크레딧</span>
              <strong>{status === 'ready' ? account?.isAdmin ? '차감 면제' : number(account!.balances.available) : '—'} <small>{status === 'ready' && !account?.isAdmin ? 'C' : ''}</small></strong>
            </div>
            {status === 'ready' && account ? (
              <div className={styles.walletDetails}>
                <span className={styles.member}>{account.isAdmin ? 'ADMIN' : account.membership.active ? 'PRO' : 'FREE'}</span>
                <p>{account.isAdmin ? '관리자 계정은 생성 크레딧이 차감되지 않아요.' : account.membership.active ? `PRO 이용 기간 · ${date(account.membership.expiresAt)}까지` : account.membership.state === 'expired-pro' ? 'PRO 이용 기간이 끝나도 적립한 크레딧은 유지돼요.' : `매일 ${number(ORDINARY_DAILY_CREDITS)} C로 시작하세요.`}</p>
                {!account.isAdmin && <p className={styles.buckets}>일일 {number(account.balances.ordinary)} C · PRO 적립 {number(account.balances.pro)} C · 반환 적립 {number(account.balances.compensation)} C{account.balances.reserved > 0 ? ` · 생성 중 ${number(account.balances.reserved)} C` : ''}</p>}
              </div>
            ) : <div className={styles.walletDetails}>
              {status === 'loading' && <p>잔액을 확인하고 있어요.</p>}
              {status === 'guest' && <Link href="/login">로그인하고 내 크레딧 확인하기 →</Link>}
              {status === 'error' && <><p>잔액을 불러오지 못했어요.</p><button onClick={() => void loadAccount()} className={styles.retry}>다시 확인</button></>}
            </div>}
          </section>

          <div className={styles.switcher} aria-label="상품 종류">
            <button type="button" aria-pressed={section === 'pro'} onClick={() => setSection('pro')}>PRO 멤버십</button>
            <button type="button" aria-pressed={section === 'credits'} onClick={() => setSection('credits')}>크레딧 충전</button>
          </div>

          <div className={styles.shop}>
            <section className={styles.products} aria-label={section === 'pro' ? 'PRO 멤버십 상품' : '크레딧 충전 상품'}>
              {section === 'pro' ? (
                <article className={styles.proCard}>
                  <div className={styles.cardTop}><span className={styles.proLabel}>PRO</span><span className={styles.period}>월간 멤버십</span></div>
                  <h2>더 자주, 더 세밀하게.</h2>
                  <p className={styles.productCopy}>ADVANCED와 넉넉한 크레딧으로 창작의 범위를 넓혀보세요.</p>
                  <div className={styles.grant}><strong>{number(PRO_PERIOD_CREDITS)}</strong><span>C <small>매월 갱신 시 지급</small></span></div>
                  <div className={styles.benefits}>
                    <div><span aria-hidden="true">＋</span><p><strong>매일 {number(PRO_DAILY_CREDITS)} C</strong><small>시작하는 날부터 추가 지급</small></p></div>
                    <div><span aria-hidden="true">↗</span><p><strong>ADVANCED 이용</strong><small>Steps를 조절하는 정밀 생성</small></p></div>
                    <div><span aria-hidden="true">∞</span><p><strong>남은 PRO 크레딧 이월</strong><small>이용 기간이 끝나도 적립분 보존</small></p></div>
                  </div>
                  <div className={styles.proPrice}><span>월 이용 금액</span><p><strong>{number(PRO_MONTHLY_PRICE_KRW)}원</strong> / 월</p></div>
                </article>
              ) : (
                <div className={styles.packCard}>
                  <div className={styles.packHeading}><h2>필요한 만큼 충전하세요.</h2><p>기본 1 C = 1원 · 많이 충전할수록 더 큰 할인</p></div>
                  <fieldset className={styles.packList}>
                    <legend className={styles.srOnly}>충전할 크레딧 선택</legend>
                    {CREDIT_PACKS.map(item => (
                      <label key={item.credits} className={styles.pack} data-selected={selected === item.credits}>
                        <input type="radio" name="credit-pack" value={item.credits} checked={selected === item.credits} onChange={() => setSelected(item.credits)} />
                        <span className={styles.packAmount}><strong>{number(item.credits)}</strong> C</span>
                        <span className={styles.discount}>{item.discountPercent > 0 ? `${item.discountPercent}% 할인` : '기본'}</span>
                        <span className={styles.packPrice}>{item.discountPercent > 0 && <del>{number(item.credits)}원</del>}<strong>{number(item.priceKrw)}원</strong></span>
                      </label>
                    ))}
                  </fieldset>
                  <p className={styles.packNote}>크레딧 충전은 PRO 멤버십과 별개예요. ADVANCED는 PRO 이용 기간에만 사용할 수 있어요.</p>
                </div>
              )}
            </section>

            <aside className={styles.summary} aria-label="선택한 상품">
              <p className={styles.eyebrow}>선택한 상품</p>
              <h2>{section === 'pro' ? 'PRO 멤버십' : `${number(pack.credits)} C 충전`}</h2>
              <p className={styles.summaryDescription}>{section === 'pro' ? '월간 크레딧 + 일일 크레딧 + ADVANCED' : '멤버십 변경 없이 크레딧만 충전'}</p>
              <dl className={styles.receipt}>
                <div><dt>상품 금액</dt><dd>{number(section === 'pro' ? PRO_MONTHLY_PRICE_KRW : pack.credits)}원</dd></div>
                {section === 'credits' && pack.discountPercent > 0 && <div className={styles.saving}><dt>충전 할인 · {pack.discountPercent}%</dt><dd>−{number(pack.credits - pack.priceKrw)}원</dd></div>}
                <div className={styles.total}><dt>결제 예정 금액</dt><dd aria-live="polite">{number(section === 'pro' ? PRO_MONTHLY_PRICE_KRW : pack.priceKrw)}<small>원{section === 'pro' ? ' / 월' : ''}</small></dd></div>
              </dl>
              <button type="button" className={`btn-primary ${styles.checkout}`} disabled aria-describedby="checkout-status">결제 준비 중</button>
              <p id="checkout-status" className={styles.checkoutNotice}>아직 결제할 수 없어요.<br />지금은 금액 청구나 크레딧 지급이 발생하지 않습니다.</p>
              {account?.membership.active && section === 'pro' && <p className={styles.activeNote}>현재 PRO를 이용 중이에요.</p>}
              <Link className={styles.backToCreate} href="/generate">이미지 만들러 가기 <span aria-hidden="true">→</span></Link>
            </aside>
          </div>

          <section className={styles.notes} aria-label="이용 안내">
            <h2>알아두세요</h2>
            <details><summary>이미지 한 장에 얼마나 사용하나요?</summary><p>FAST는 100 C, ADVANCED는 기본 150 C예요. ADVANCED 28 Steps 초과 시 1회당 10 C, 높은 해상도는 30 C, 이미지 첨부는 30 C, 1,000자 이상 프롬프트는 20 C가 추가돼요. 생성 전 입력창에서 최종 비용을 확인할 수 있어요.</p></details>
            <details><summary>매일 받는 크레딧은 어떻게 되나요?</summary><p>FREE 일일 {number(ORDINARY_DAILY_CREDITS)} C는 매일 초기화되고 이월되지 않아요. PRO는 월간 갱신·재가입 시 {number(PRO_PERIOD_CREDITS)} C와 이용 기간 중 매일 {number(PRO_DAILY_CREDITS)} C가 지급되며 남은 PRO 크레딧은 이월돼요. PRO 전환 당일에도 일일 {number(PRO_DAILY_CREDITS)} C를 추가로 받아요.</p></details>
            <details><summary>생성에 실패하거나 PRO가 만료되면요?</summary><p>기술적인 오류로 생성에 실패하면 사용한 크레딧은 전액 반환돼요. PRO 이용 기간이 끝나면 ADVANCED와 PRO 일일 지급은 종료되지만 적립한 PRO 크레딧은 유지돼요.</p></details>
            <p className={styles.launchNote}>결제 기능은 준비 중입니다. 충전 크레딧의 이용 기간과 결제·취소 안내는 결제 오픈 전에 안내할 예정이에요.</p>
          </section>
        </div>
      </main>
    </AmbientPage>
  );
}
