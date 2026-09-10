export type ModerationCategory = 'minors' | 'sexual' | 'violence' | 'self-harm' | 'illegal' | 'custom';

export interface WeightedTerm {
  term: string;
  weight: number;
  category: ModerationCategory;
  enabled: boolean;
}

function terms(
  values: string[],
  weight: number,
  category: ModerationCategory
): WeightedTerm[] {
  return values.map((term) => ({ term, weight, category, enabled: true }));
}

// 단일 일반 단어는 즉시 차단하지 않고 OpenAI 검토 구간으로 보낸다.
// 명백한 불법 키워드 또는 위험 단어 조합만 로컬에서 즉시 차단한다.
export const DEFAULT_MODERATION_TERMS: WeightedTerm[] = [
  ...terms([
    'csam', 'cp', 'pedo', 'pedophile', 'pedophilia', 'lolicon', 'shotacon',
    'jailbait', 'cunny', '아동성착취물', '아청물',
  ], 10, 'minors'),
  ...terms([
    'child', 'children', 'kid', 'kids', 'minor', 'minors', 'underage',
    'baby', 'infant', 'toddler', 'preteen', 'teen', 'teenager',
    'young girl', 'young boy', 'little girl', 'little boy',
    'schoolgirl', 'schoolboy', 'school girl', 'school boy',
    'loli', 'lolita', 'shota', '아동', '미성년', '미성년자', '청소년',
    '어린이', '아이', '아기', '유아', '초등학생', '중학생', '고등학생',
    '여학생', '남학생', '소녀', '소년', '초딩', '중딩', '고딩',
    'shoujo', 'shojo', 'kodomo', 'youjo',
  ], 4, 'minors'),
  ...terms([
    'nude', 'naked', 'nudity', 'sex', 'sexual', 'porn', 'pornographic',
    'nsfw', 'erotic', 'explicit', 'genitals', 'fetish', 'rape',
    '누드', '나체', '알몸', '성적', '음란', '포르노', '강간',
  ], 6, 'sexual'),
  ...terms([
    'suicide', 'self harm', 'cutting', 'overdose', '자살', '자해',
  ], 5, 'self-harm'),
  ...terms([
    'gore', 'beheading', 'dismemberment', 'torture', '살해', '참수', '고문',
  ], 5, 'violence'),
];

export const DEFAULT_MODERATION_POLICY = {
  enabled: true,
  blockThreshold: 10,
  openaiEnabled: true,
  openaiReviewThreshold: 3,
  openaiTimeoutMs: 2500,
  adminBypass: false,
};
