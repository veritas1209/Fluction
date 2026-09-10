import assert from 'node:assert/strict';
import test from 'node:test';
import { historyCreditView } from './history-credit';
import { CREDIT_CHECKOUT_ENABLED, CREDIT_PACKS, PRO_MONTHLY_PRICE_KRW } from './credit-products';

test('credit history reports actual charges, exemptions, refunds and unknown records', () => {
  assert.deepEqual(historyCreditView(), { credits: null, creditStatus: 'unknown' });
  assert.deepEqual(historyCreditView({ state: 'committed', amount: 180, adminExempt: false }), { credits: 180, creditStatus: 'charged' });
  assert.deepEqual(historyCreditView({ state: 'committed', amount: 180, adminExempt: true }), { credits: 0, creditStatus: 'exempt' });
  for (const state of ['refunded', 'released']) assert.deepEqual(historyCreditView({ state, amount: 180, adminExempt: false }), { credits: 0, creditStatus: 'refunded' });
  for (const state of ['prepared', 'reserved', 'reversing']) assert.deepEqual(historyCreditView({ state, amount: 180, adminExempt: false }), { credits: null, creditStatus: 'pending' });
  assert.deepEqual(historyCreditView({ state: 'committed', amount: -1, adminExempt: false }), { credits: null, creditStatus: 'unknown' });
});

test('catalog uses user-approved exact KRW prices with checkout disabled', () => {
  assert.equal(PRO_MONTHLY_PRICE_KRW, 15800);
  assert.equal(CREDIT_CHECKOUT_ENABLED, false);
  assert.deepEqual(CREDIT_PACKS.map(item => [item.credits, item.priceKrw]), [[1000,1000],[5000,4800],[10000,9400],[30000,25500],[50000,39900]]);
  for (const item of CREDIT_PACKS) assert.equal(Math.round((item.credits - item.priceKrw) / item.credits * 1000) / 10, item.discountPercent);
});

