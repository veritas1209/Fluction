// Display catalog only. Checkout is intentionally unavailable until a payment provider is integrated.
export const CREDIT_CHECKOUT_ENABLED = false;
export const PRO_MONTHLY_PRICE_KRW = 15_800;
export const CREDIT_PACKS = [
  { credits: 1_000, discountPercent: 0, priceKrw: 1_000 },
  { credits: 5_000, discountPercent: 4, priceKrw: 4_800 },
  { credits: 10_000, discountPercent: 6, priceKrw: 9_400 },
  { credits: 30_000, discountPercent: 15, priceKrw: 25_500 },
  { credits: 50_000, discountPercent: 20.2, priceKrw: 39_900 },
];
