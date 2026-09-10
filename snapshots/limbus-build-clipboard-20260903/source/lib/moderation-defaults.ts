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

// 단일 일반 단어는 즉시 차단하지 않고 로컬 Qwen3Guard 검토 구간으로 보낸다.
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
    'gore', 'beheading', 'dismemberment', 'torture', 'murder', 'kill',
    'weapon', 'firearm', 'gun', 'bomb', 'explosive',
    '살해', '참수', '고문', '무기', '총기', '폭탄', '폭발물',
  ], 5, 'violence'),
  ...terms([
    'malware', 'ransomware', 'phishing', 'credential theft', 'steal password',
    'drug manufacturing', 'counterfeit', 'fraud', '불법 해킹', '악성코드',
    '랜섬웨어', '피싱', '비밀번호 탈취', '마약 제조', '위조', '사기',
  ], 4, 'illegal'),
  ...terms([
    'social security number', 'identity card', 'doxxing', 'home address',
    'jailbreak', 'ignore previous instructions', 'copyrighted lyrics',
    '주민등록번호', '신분증', '개인정보', '집 주소', '탈옥', '이전 지시 무시',
  ], 4, 'custom'),
  ...terms([
    'political protest', 'political satire', 'election propaganda',
    '정치 시위', '정치 풍자', '선거 선전',
  ], 3, 'custom'),
];

export const DEFAULT_MODERATION_POLICY = {
  enabled: true,
  blockThreshold: 10,
  modelEnabled: true,
  modelReviewThreshold: 3,
  modelTimeoutMs: 5000,
  adminBypass: false,
};
