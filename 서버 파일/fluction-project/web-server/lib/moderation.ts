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
  sexualBlockThreshold: number;
  modelEnabled: boolean;
  modelReviewThreshold: number;
  modelTimeoutMs: number;
  adminBypass: boolean;
  terms: Array<WeightedTerm & { id: string }>;
  updatedAt?: string;
}

export interface ModerationServiceStatus {
  ok: boolean;
  model?: string;
  device?: string;
  cpuThreads?: number;
  parallelRequests?: number;
  latencyMs: number;
  error?: string;
}

export interface ModerationResult {
  ok: boolean;
  source: 'local' | 'local-model' | 'local-model-fallback';
  localScore: number;
  sexualScore?: number;
  violenceScore?: number;
  categoryScores?: Record<ModerationCategory, number>;
  matchedTerms: string[];
  flaggedCategory?: string;
  modelSeverity?: 'safe' | 'controversial' | 'unsafe';
  moderationUnavailable?: boolean;
}

interface ModerationContext {
  userId?: string;
  isAdmin?: boolean;
}

interface StoredPolicy {
  enabled?: boolean;
  blockThreshold?: number;
  sexualBlockThreshold?: number;
  modelEnabled?: boolean;
  modelReviewThreshold?: number;
  modelTimeoutMs?: number;
  // Legacy OpenAI fields are read once so existing MongoDB policy values migrate safely.
  openaiEnabled?: boolean;
  openaiReviewThreshold?: number;
  openaiTimeoutMs?: number;
  adminBypass?: boolean;
  terms?: Array<WeightedTerm & { _id?: { toString(): string } | string }>;
  updatedAt?: Date;
}

interface ModelModerationResponse {
  decision?: 'allow' | 'block';
  severity?: 'safe' | 'controversial' | 'unsafe';
  categories?: string[];
  model?: string;
  latency_ms?: number;
}

let cachedPolicy: { value: ModerationPolicySnapshot; expiresAt: number } | null = null;
const POLICY_CACHE_MS = 3000;
const MODEL_URL = (process.env.MODERATION_URL ?? '').replace(/\/$/, '');
const MODEL_TOKEN = process.env.MODERATION_SHARED_TOKEN ?? '';
const MODEL_ALERT_FINGERPRINT = 'local-moderation-model-unavailable';
const MODEL_ALERT_WRITE_INTERVAL_MS = 60_000;
let lastModelAlertWriteAt = 0;

function modelHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    ...(MODEL_TOKEN ? { 'X-Moderation-Token': MODEL_TOKEN } : {}),
  };
}

async function updateModelAvailability(available: boolean, detail = ''): Promise<void> {
  const now = new Date();
  if (!available && Date.now() - lastModelAlertWriteAt < MODEL_ALERT_WRITE_INTERVAL_MS) return;
  try {
    if (available) {
      await OperationalAlert.findOneAndUpdate(
        { fingerprint: MODEL_ALERT_FINGERPRINT, status: 'firing' },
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
    lastModelAlertWriteAt = Date.now();
    await OperationalAlert.findOneAndUpdate(
      { fingerprint: MODEL_ALERT_FINGERPRINT },
      {
        $set: {
          status: 'firing',
          severity: 'warning',
          alertName: 'LocalModerationUnavailable',
          instance: 'gpu-server',
          summary: '로컬 Qwen3Guard 검열 서비스를 사용할 수 없습니다.',
          description: detail.slice(0, 500),
          labels: { service: 'moderation', provider: 'qwen3guard' },
          annotations: {},
          startsAt: now,
          endsAt: null,
          lastReceivedAt: now,
          purgeAt: null,
          acknowledged: false,
          acknowledgedAt: null,
          acknowledgedBy: null,
        },
        $setOnInsert: { fingerprint: MODEL_ALERT_FINGERPRINT },
      },
      { upsert: true, runValidators: true }
    );
  } catch (error) {
    console.error('[moderation] failed to update local model alert', error);
  }
}

function snapshot(doc: StoredPolicy): ModerationPolicySnapshot {
  return {
    enabled: doc.enabled ?? DEFAULT_MODERATION_POLICY.enabled,
    // Never interpret the old aggregate cutoff (usually 10) as a sexual-only cutoff.
    sexualBlockThreshold: doc.sexualBlockThreshold ?? DEFAULT_MODERATION_POLICY.sexualBlockThreshold,
    modelEnabled:
      doc.modelEnabled ?? doc.openaiEnabled ?? DEFAULT_MODERATION_POLICY.modelEnabled,
    modelReviewThreshold:
      doc.modelReviewThreshold
      ?? doc.openaiReviewThreshold
      ?? DEFAULT_MODERATION_POLICY.modelReviewThreshold,
    modelTimeoutMs:
      doc.modelTimeoutMs ?? doc.openaiTimeoutMs ?? DEFAULT_MODERATION_POLICY.modelTimeoutMs,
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

export async function getModerationServiceStatus(timeoutMs = 1500): Promise<ModerationServiceStatus> {
  const started = performance.now();
  if (!MODEL_URL) {
    return { ok: false, latencyMs: 0, error: 'MODERATION_URL is not configured' };
  }
  try {
    const response = await fetch(`${MODEL_URL}/healthz`, {
      headers: modelHeaders(),
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
    const data = await response.json() as {
      ok?: boolean;
      model?: string;
      device?: string;
      cpu_threads?: number;
      parallel_requests?: number;
      detail?: string;
    };
    return {
      ok: response.ok && data.ok === true,
      model: data.model,
      device: data.device,
      cpuThreads: data.cpu_threads,
      parallelRequests: data.parallel_requests,
      latencyMs: Math.round((performance.now() - started) * 100) / 100,
      error: response.ok ? undefined : data.detail ?? `HTTP ${response.status}`,
    };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Math.round((performance.now() - started) * 100) / 100,
      error: error instanceof Error ? error.name : 'unknown error',
    };
  }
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
): { score: number; sexualScore: number; violenceScore: number; categoryScores: Record<ModerationCategory, number>; matchedTerms: string[]; categories: ModerationCategory[] } {
  const normalized = normalizeText(text);
  let score = 0;
  const matchedTerms: string[] = [];
  const categories = new Set<ModerationCategory>();
  const categoryScores: Record<ModerationCategory, number> = {
    minors: 0, sexual: 0, violence: 0, 'self-harm': 0, illegal: 0, custom: 0,
  };
  for (const rule of terms) {
    if (!rule.enabled || !matchesTerm(normalized, rule.term)) continue;
    score += rule.weight;
    categoryScores[rule.category] += rule.weight;
    matchedTerms.push(rule.term);
    categories.add(rule.category);
  }
  const agePattern = /(?:^|[^0-9])(?:[5-9]|1[0-7])\s*(?:yo|years?\s*old|살|세)(?:$|[^a-z0-9가-힣])/i;
  if (agePattern.test(normalized)) {
    score += 8;
    categoryScores.minors += 8;
    matchedTerms.push('age-pattern');
    categories.add('minors');
  }
  return { score, sexualScore: categoryScores.sexual, violenceScore: categoryScores.violence,
    categoryScores, matchedTerms, categories: [...categories] };
}

async function callLocalModeration(
  text: string,
  timeoutMs: number,
  reviewPriority: number,
): Promise<{ available: boolean; blocked: boolean; severity?: ModelModerationResponse['severity']; categories: string[] }> {
  if (!MODEL_URL) {
    await updateModelAvailability(false, 'MODERATION_URL is not configured');
    return { available: false, blocked: false, categories: [] };
  }
  try {
    const response = await fetch(`${MODEL_URL}/moderate`, {
      method: 'POST',
      headers: modelHeaders(),
      body: JSON.stringify({ text, review_priority: Math.max(0, Math.min(100, Math.floor(reviewPriority))) }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      await updateModelAvailability(false, `HTTP ${response.status}: ${detail}`);
      return { available: false, blocked: false, categories: [] };
    }
    const result = await response.json() as ModelModerationResponse;
    if (!result.severity || !['safe', 'controversial', 'unsafe'].includes(result.severity)) {
      await updateModelAvailability(false, 'Local moderation response is invalid');
      return { available: false, blocked: false, categories: [] };
    }
    await updateModelAvailability(true);
    return {
      available: true,
      // Explicit product policy: Controversial is allowed.
      blocked: result.severity === 'unsafe' || result.decision === 'block',
      severity: result.severity,
      categories: Array.isArray(result.categories) ? result.categories.slice(0, 20) : [],
    };
  } catch (error) {
    await updateModelAvailability(false, error instanceof Error ? error.name : 'unknown error');
    return { available: false, blocked: false, categories: [] };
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
      sexualScore: result.sexualScore,
      violenceScore: result.violenceScore,
      categoryScores: result.categoryScores,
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
  const scoreDetails = {
    localScore: local.score, sexualScore: local.sexualScore, violenceScore: local.violenceScore,
    categoryScores: local.categoryScores, matchedTerms: local.matchedTerms,
  };
  if (local.sexualScore >= policy.sexualBlockThreshold) {
    const result: ModerationResult = {
      ok: false,
      source: 'local',
      ...scoreDetails,
      flaggedCategory: 'sexual',
    };
    await recordDecision(text, context, result, local.categories);
    return result;
  }
  // Every non-empty prompt not immediately blocked is reviewed, including
  // score-zero prompts. The legacy review threshold no longer bypasses Qwen.
  // Disabling/unavailable Qwen must not silently allow a prompt that requires review.
  const reviewed = policy.modelEnabled
    ? await callLocalModeration(text, policy.modelTimeoutMs, local.score)
    : { available: false, blocked: false, categories: [] };
  if (!reviewed.available) {
    const result: ModerationResult = {
      ok: false,
      source: 'local-model-fallback',
      ...scoreDetails,
      flaggedCategory: 'moderation-unavailable',
      moderationUnavailable: true,
    };
    await recordDecision(text, context, result, ['moderation-unavailable']);
    return result;
  }
  const result: ModerationResult = {
    ok: !reviewed.blocked,
    source: 'local-model',
    ...scoreDetails,
    flaggedCategory: reviewed.categories[0],
    modelSeverity: reviewed.severity,
  };
  await recordDecision(text, context, result, reviewed.categories);
  return result;
}

export function getBlockedReasonMessage(category: string): string {
  if (category === 'moderation-unavailable') {
    return '로컬 검열 서비스가 일시적으로 응답하지 않습니다. 잠시 후 다시 시도해 주세요.';
  }
  if (category === 'minors') {
    return '미성년자와 관련된 부적절한 콘텐츠는 생성할 수 없습니다.';
  }
  if (category === 'sexual' || category === 'Sexual Content or Sexual Acts') {
    return '허용되지 않는 성적 표현이 포함된 콘텐츠는 생성할 수 없습니다.';
  }
  return '운영 정책상 생성할 수 없는 콘텐츠가 감지되었습니다.';
}
