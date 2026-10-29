const LB_URL = process.env.LB_URL || 'http://127.0.0.1:8000';
const LB_TOKEN = process.env.LB_SHARED_TOKEN || '';

export async function isGenerationPaused(): Promise<boolean | null> {
  try {
    const response = await fetch(LB_URL + '/status', {
      headers: LB_TOKEN ? { 'X-LB-Token': LB_TOKEN } : {},
      cache: 'no-store', signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    return typeof data.ai_paused === 'boolean' ? data.ai_paused : null;
  } catch { return null; } // Unreachable is not proof of either pause or availability.
}
