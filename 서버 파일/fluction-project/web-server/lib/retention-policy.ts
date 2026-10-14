export const FREE_ORIGINAL_RETENTION_DAYS = 7;
export const PRO_ORIGINAL_RETENTION_DAYS = 30;
export const LEGACY_HISTORY_RETENTION_DAYS = 7;
export const LEGACY_HISTORY_LIMIT = 30;

// The plan at submission determines retention; expiry does not shorten existing results.
export function originalRetentionDays(activeProOrAdmin: boolean) {
  return activeProOrAdmin ? PRO_ORIGINAL_RETENTION_DAYS : FREE_ORIGINAL_RETENTION_DAYS;
}
