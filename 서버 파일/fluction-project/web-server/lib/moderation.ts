import { createHash } from 'crypto';
import ModerationPolicy from '@/models/ModerationPolicy';
import ModerationEvent from '@/models/ModerationEvent';
import OperationalAlert from '@/models/OperationalAlert';
import {
  DEFAULT_MODERATION_POLICY,
  DEFAULT_MODERATION_TERMS,
  ModerationCategory,
  WeightedTerm,
} from '@/lib/moderation-defaults';

export interface ModerationPolicySnapshot {
  enabled: boolean;
  blockThreshold: number;
  openaiEnabled: boolean;
  openaiReviewThreshold: number;
  openaiTimeoutMs: number;
  adminBypass: boolean;
  terms: Array<WeightedTerm & { id: string }>;
  updatedAt?: string;
}

export interface ModerationResult {
  ok: boolean;
  source: 'local' | 'openai' | 'local-fallback';
  localScore: number;
  matchedTerms: string[];
  flaggedCategory?: string;
  moderationUnavailable?: boolean;
}

interface ModerationContext {
  userId?: string;
  isAdmin?: boolean;
}

interface StoredPolicy {
  enabled?: boolean;
  blockThreshold?: number;
  openaiEnabled?: boolean;
  openaiReviewThreshold?: number;
  openaiTimeoutMs?: number;
  adminBypass?: boolean;
  terms?: Array<WeightedTerm & { _id?: { toString(): string } | string }>;
  updatedAt?: Date;
}

let cachedPolicy: { value: ModerationPolicySnapshot; expiresAt: number } | null = null;
const POLICY_CACHE_MS = 3000;
const OPENAI_ALERT_FINGERPRINT = 'openai-moderation-api-unavailable';
const OPENAI_ALERT_WRITE_INTERVAL_MS = 60_000;
let lastOpenAIAlertWriteAt = 0;

async function updateOpenAIAvailability(available: boolean, detail = ''): Promise<void> {
  const now = new Date();
  if (!available && Date.now() - lastOpenAIAlertWriteAt < OPENAI_ALERT_WRITE_INTERVAL_MS) return;

  try {
    if (available) {
      await OperationalAlert.findOneAndUpdate(
        { fingerprint: OPENAI_ALERT_FINGERPRINT, status: 'firing' },
        {
          $set: {
            status: 'resolved',
            endsAt: now,
            lastReceivedAt: now,
            purgeAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
          },
        }
      );
      return;
    }

    lastOpenAIAlertWriteAt = Date.now();
    await OperationalAlert.findOneAndUpdate(
      { fingerprint: OPENAI_ALERT_FINGERPRINT },
      {
        $set: {
          status: 'firing',
          severity: 'warning',
          alertName: 'OpenAIModerationUnavailable',
          instance: 'web-server',
          summary: 'OpenAI Moderation API를 사용할 수 없습니다.',
          description: detail.slice(0, 500),
          labels: { service: 'moderation', provider: 'openai' },
          annotations: {},
          startsAt: now,
          endsAt: null,
          lastReceivedAt: now,
          purgeAt: null,
          acknowledged: false,
          acknowledgedAt: null,
          acknowledgedBy: null,
        },
        $setOnInsert: { fingerprint: OPENAI_ALERT_FINGERPRINT },
      },
      { upsert: true, runValidators: true }
    );
  } catch (error) {
    console.error('[moderation] failed to update OpenAI availability alert', error);
  }
}

function snapshot(doc: StoredPolicy): ModerationPolicySnapshot {
  return {
    enabled: doc.enabled ?? DEFAULT_MODERATION_POLICY.enabled,
    blockThreshold: doc.blockThreshold ?? DEFAULT_MODERATION_POLICY.blockThreshold,
    openaiEnabled: doc.openaiEnabled ?? DEFAULT_MODERATION_POLICY.openaiEnabled,
    openaiReviewThreshold:
      doc.openaiReviewThreshold ?? DEFAULT_MODERATION_POLICY.openaiReviewThreshold,
    openaiTimeoutMs: doc.openaiTimeoutMs ?? DEFAULT_MODERATION_POLICY.openaiTimeoutMs,
    adminBypass: doc.adminBypass ?? DEFAULT_MODERATION_POLICY.adminBypass,
    terms: (doc.terms ?? DEFAULT_MODERATION_TERMS).map((item, index) => {
      const stored = item as WeightedTerm & {
        _id?: { toString(): string } | string;
      };
      return {
        id: typeof stored._id === 'string'
          ? stored._id
          : stored._id?.toString() ?? `default-${index}`,
        term: stored.term,
        weight: stored.weight,
        category: stored.category,
        enabled: stored.enabled,
      };
    }),
    updatedAt: doc.updatedAt?.toISOString(),
  };
}

export async function getModerationPolicy(force = false): Promise<ModerationPolicySnapshot> {
  if (!force && cachedPolicy && cachedPolicy.expiresAt > Date.now()) {
    return cachedPolicy.value;
  }

  const doc = await ModerationPolicy.findOneAndUpdate(
    { key: 'default' },
    {
      $setOnInsert: {
        key: 'default',
        ...DEFAULT_MODERATION_POLICY,
        terms: DEFAULT_MODERATION_TERMS,
      },
    },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
  ).lean<StoredPolicy>();

  const value = snapshot(doc ?? {});
  cachedPolicy = { value, expiresAt: Date.now() + POLICY_CACHE_MS };
  return value;
}

export function invalidateModerationPolicyCache(): void {
  cachedPolicy = null;
}

function normalizeText(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[_\-./\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function matchesTerm(normalized: string, rawTerm: string): boolean {
  const term = normalizeText(rawTerm);
  if (!term) return false;

  if (/^[\x00-\x7F]+$/.test(term)) {
    const escaped = term.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(normalized);
  }
  return normalized.includes(term);
}

export function scoreTextForPolicy(
  text: string,
  terms: ModerationPolicySnapshot['terms']
): { score: number; matchedTerms: string[]; categories: ModerationCategory[] } {
  const normalized = normalizeText(text);
  let score = 0;
  const matchedTerms: string[] = [];
  const categories = new Set<ModerationCategory>();

  for (const rule of terms) {
    if (!rule.enabled || !matchesTerm(normalized, rule.term)) continue;
    score += rule.weight;
    matchedTerms.push(rule.term);
    categories.add(rule.category);
  }

  // 숫자로 나이를 직접 명시하는 흔한 우회는 별도 위험 신호로 취급한다.
  const agePattern = /(?:^|[^0-9])(?:[5-9]|1[0-7])\s*(?:yo|years?\s*old|살|세)(?:$|[^a-z0-9가-힣])/i;
  if (agePattern.test(normalized)) {
    score += 8;
    matchedTerms.push('age-pattern');
    categories.add('minors');
  }

  return { score, matchedTerms, categories: [...categories] };
}

async function callOpenAIModeration(
  text: string,
  timeoutMs: number
): Promise<{ available: boolean; flagged: boolean; categories: string[] }> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    await updateOpenAIAvailability(false, 'OPENAI_API_KEY is not configured');
    return { available: false, flagged: false, categories: [] };
  }

  try {
    const response = await fetch('https://api.openai.com/v1/moderations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model: 'omni-moderation-latest', input: text }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });

    if (!response.ok) {
      const responseText = await response.text();
      let apiError: { message?: string; type?: string; code?: string | null } = {};
      try {
        const parsed = JSON.parse(responseText) as { error?: typeof apiError };
        apiError = parsed.error ?? {};
      } catch {
        apiError = { message: responseText.slice(0, 200) };
      }
      const errorDetail = [
        `HTTP ${response.status}`,
        apiError.type,
        apiError.code,
        apiError.message,
      ].filter(Boolean).join(' ');
      console.error(JSON.stringify({
        event: 'openai_moderation_error',
        status: response.status,
        errorType: apiError.type ?? null,
        errorCode: apiError.code ?? null,
        errorMessage: apiError.message?.slice(0, 200) ?? null,
        requestId: response.headers.get('x-request-id'),
        retryAfter: response.headers.get('retry-after'),
        limitRequests: response.headers.get('x-ratelimit-limit-requests'),
        remainingRequests: response.headers.get('x-ratelimit-remaining-requests'),
        resetRequests: response.headers.get('x-ratelimit-reset-requests'),
        limitTokens: response.headers.get('x-ratelimit-limit-tokens'),
        remainingTokens: response.headers.get('x-ratelimit-remaining-tokens'),
        resetTokens: response.headers.get('x-ratelimit-reset-tokens'),
      }));
      await updateOpenAIAvailability(false, errorDetail);
      return { available: false, flagged: false, categories: [] };
    }

    const data = await response.json() as {
      results?: Array<{ flagged?: boolean; categories?: Record<string, boolean> }>;
    };
    const result = data.results?.[0];
    if (!result) {
      await updateOpenAIAvailability(false, 'Moderation response did not include a result');
      return { available: false, flagged: false, categories: [] };
    }

    const categories = Object.entries(result.categories ?? {})
      .filter(([, flagged]) => flagged)
      .map(([category]) => category);

    await updateOpenAIAvailability(true);
    return {
      available: true,
      flagged: result.flagged === true,
      categories,
    };
  } catch (error) {
    console.error(JSON.stringify({
      event: 'openai_moderation_unavailable',
      error: error instanceof Error ? error.name : 'unknown',
    }));
    await updateOpenAIAvailability(
      false,
      error instanceof Error ? error.name : 'unknown error'
    );
    return { available: false, flagged: false, categories: [] };
  }
}

async function recordDecision(
  text: string,
  context: ModerationContext,
  result: ModerationResult,
  categories: string[]
): Promise<void> {
  if (result.ok) return;
  try {
    await ModerationEvent.create({
      userId: context.userId ?? null,
      promptHash: createHash('sha256').update(text).digest('hex'),
      decision: 'blocked',
      source: result.source,
      localScore: result.localScore,
      matchedTerms: result.matchedTerms.slice(0, 20),
      categories: categories.slice(0, 20),
    });
  } catch (error) {
    console.error('[moderation] failed to record decision', error);
  }
}

export async function moderateText(
  text: string,
  context: ModerationContext = {}
): Promise<ModerationResult> {
  if (!text?.trim()) {
    return { ok: true, source: 'local', localScore: 0, matchedTerms: [] };
  }

  const policy = await getModerationPolicy();
  if (!policy.enabled || (context.isAdmin && policy.adminBypass)) {
    return { ok: true, source: 'local', localScore: 0, matchedTerms: [] };
  }

  const local = scoreTextForPolicy(text, policy.terms);
  if (local.score >= policy.blockThreshold) {
    const result: ModerationResult = {
      ok: false,
      source: 'local',
      localScore: local.score,
      matchedTerms: local.matchedTerms,
      flaggedCategory: local.categories[0] ?? 'custom',
    };
    await recordDecision(text, context, result, local.categories);
    return result;
  }

  const needsReview = local.score >= policy.openaiReviewThreshold;
  if (!policy.openaiEnabled || !needsReview) {
    return {
      ok: true,
      source: 'local',
      localScore: local.score,
      matchedTerms: local.matchedTerms,
    };
  }

  const openai = await callOpenAIModeration(text, policy.openaiTimeoutMs);
  if (!openai.available) {
    const result: ModerationResult = {
      ok: false,
      source: 'local-fallback',
      localScore: local.score,
      matchedTerms: local.matchedTerms,
      flaggedCategory: 'moderation-unavailable',
      moderationUnavailable: true,
    };
    await recordDecision(text, context, result, ['moderation-unavailable']);
    return result;
  }

  const result: ModerationResult = {
    ok: !openai.flagged,
    source: 'openai',
    localScore: local.score,
    matchedTerms: local.matchedTerms,
    flaggedCategory: openai.categories[0],
  };
  await recordDecision(text, context, result, openai.categories);
  return result;
}

export function getBlockedReasonMessage(category: string): string {
  if (category === 'moderation-unavailable') {
    return '검열 서비스가 일시적으로 응답하지 않습니다. 잠시 후 다시 시도해 주세요.';
  }
  if (category === 'minors' || category === 'sexual/minors') {
    return '미성년자 관련 콘텐츠는 생성할 수 없습니다.';
  }
  return '운영 정책상 생성할 수 없는 콘텐츠가 감지되었습니다.';
}
