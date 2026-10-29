/** Safe, persistent reasons shared by submission, background recovery and polling. */
export type ModerationFailure = {
  code: 'MODERATION_BLOCKED' | 'MODERATION_UNAVAILABLE';
  stage: 'input' | 'expanded';
  source: 'term' | 'ai' | 'service' | 'unknown';
  category: 'sexual' | 'minors' | 'violence' | 'selfharm' | 'hate' | 'illicit' | 'privacy' | 'policy';
};

const categories = ['sexual', 'minors', 'violence', 'selfharm', 'hate', 'illicit', 'privacy', 'policy'];
const sources = ['term', 'ai', 'service', 'unknown'];

export function moderationCategory(value: unknown): ModerationFailure['category'] {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
  const mapping: Record<string, ModerationFailure['category']> = {
    sexual: 'sexual', 'sexual content or sexual acts': 'sexual',
    minors: 'minors', 'child sexual abuse': 'minors',
    violence: 'violence', 'violent acts': 'violence', weapons: 'violence',
    selfharm: 'selfharm', 'self-harm': 'selfharm', 'suicide & self-harm': 'selfharm',
    'suicide and self-harm': 'selfharm', hate: 'hate', harassment: 'hate',
    'hate speech': 'hate', 'harassment or abusive language': 'hate',
    illicit: 'illicit', illegal: 'illicit', 'non-violent illegal acts': 'illicit',
    privacy: 'privacy', 'privacy violation': 'privacy',
  };
  return Object.prototype.hasOwnProperty.call(mapping, raw) ? mapping[raw] : 'policy';
}

export function moderationFailure(
  result: { source?: string; flaggedCategory?: string; moderationUnavailable?: boolean },
  stage: ModerationFailure['stage'],
): ModerationFailure {
  return {
    code: result.moderationUnavailable ? 'MODERATION_UNAVAILABLE' : 'MODERATION_BLOCKED',
    stage,
    source: result.moderationUnavailable ? 'service' : result.source === 'local' ? 'term'
      : result.source === 'local-model' ? 'ai' : 'unknown',
    category: moderationCategory(result.flaggedCategory),
  };
}

export function parseModerationFailure(value: unknown): ModerationFailure | null {
  let data = value;
  if (typeof data === 'string') {
    if (data === 'ValueError: Expanded prompt was rejected by moderation') {
      return { code: 'MODERATION_BLOCKED', stage: 'expanded', source: 'unknown', category: 'policy' };
    }
    if (data === 'RuntimeError: Expanded-prompt moderation is unavailable'
      || data === 'RuntimeError: FLUX3 moderation boundary is not configured') {
      return { code: 'MODERATION_UNAVAILABLE', stage: 'expanded', source: 'service', category: 'policy' };
    }
    if (data === 'MODERATION_BLOCKED') {
      return { code: data, stage: 'input', source: 'unknown', category: 'policy' };
    }
    if (/^MODERATION_(BLOCKED|UNAVAILABLE):/.test(data)) {
      const [code, stage, source, category] = data.split(':');
      data = { code, stage, source, category };
    } else {
      try { data = JSON.parse(data); } catch { return null; }
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const candidate = data as Record<string, unknown>;
  if (['code', 'stage', 'source', 'category'].some(key => typeof candidate[key] !== 'string')) return null;
  if (!['MODERATION_BLOCKED', 'MODERATION_UNAVAILABLE'].includes(String(candidate.code))
    || !['input', 'expanded'].includes(String(candidate.stage))
    || !sources.includes(String(candidate.source)) || !categories.includes(String(candidate.category))) return null;
  return {
    code: candidate.code as ModerationFailure['code'], stage: candidate.stage as ModerationFailure['stage'],
    source: candidate.source as ModerationFailure['source'], category: candidate.category as ModerationFailure['category'],
  };
}

export function storedGenerationFailure(value: unknown, fallback = 'FAILED'): string {
  const failure = parseModerationFailure(value);
  return failure ? [failure.code, failure.stage, failure.source, failure.category].join(':') : fallback;
}

export function generationFailureResponse(value: unknown, creditSettled = true) {
  const failure = parseModerationFailure(value);
  const credit = creditSettled ? ' 최종 차감된 크레딧은 없습니다.' : '';
  if (!failure) return {
    code: 'GENERATION_TECHNICAL_FAILURE',
    error: '이미지 생성 중 오류가 발생했습니다. 잠시 후 새 작업으로 다시 시도해 주세요.' + credit,
  };
  if (failure.code === 'MODERATION_UNAVAILABLE') return {
    code: failure.code, moderation: failure,
    error: '안전성 검사 서비스를 이용할 수 없어 생성을 진행하지 못했습니다. 콘텐츠 차단 판정은 아닙니다. 잠시 후 다시 시도해 주세요.' + credit,
  };
  const labels = {
    sexual: '선정적인 내용', minors: '미성년자 관련 부적절한 내용', violence: '폭력적인 내용',
    selfharm: '자해 관련 위험한 내용', hate: '혐오·괴롭힘 관련 내용', illicit: '불법행위 관련 내용',
    privacy: '개인정보 침해 관련 내용', policy: '서비스에서 허용하지 않는 내용',
  };
  const target = failure.stage === 'input' ? '입력한 설명' : 'AI가 생성용으로 구체화한 설명';
  const method = failure.source === 'term' ? '차단 단어 기준 검사'
    : failure.source === 'ai' ? 'AI 안전성 검사' : '안전성 검사';
  return {
    code: failure.code, moderation: failure,
    error: target + '이 ' + labels[failure.category] + '으로 판단되어 이미지 생성이 차단됐습니다. ('
      + method + ') 설명을 수정한 뒤 다시 시도해 주세요.' + credit,
  };
}
