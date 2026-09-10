export interface HistoryCreditOperation {
  state: string;
  amount: number;
  adminExempt: boolean;
}

// Never derive past charges from today's price table or client-supplied credits.
export function historyCreditView(operation?: HistoryCreditOperation | null) {
  if (!operation) return { credits: null, creditStatus: 'unknown' as const };
  if (operation.state === 'refunded' || operation.state === 'released') {
    return { credits: 0, creditStatus: 'refunded' as const };
  }
  if (operation.state !== 'committed') return { credits: null, creditStatus: 'pending' as const };
  if (operation.adminExempt) return { credits: 0, creditStatus: 'exempt' as const };
  if (!Number.isSafeInteger(operation.amount) || operation.amount < 0) {
    return { credits: null, creditStatus: 'unknown' as const };
  }
  return { credits: operation.amount, creditStatus: 'charged' as const };
}
