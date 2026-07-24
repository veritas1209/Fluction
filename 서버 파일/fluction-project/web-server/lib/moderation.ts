// lib/moderation.ts
//
// 미성년자 관련 컨텐츠 키워드 블랙리스트 기반 필터
//
// 정책 결정 배경:
// - FLUX.2 모델 자체가 성인 컨텐츠는 사실상 무력화함 (옷을 입힌다, 일반 사진으로 변환 등)
// - 모델이 못 막는 부분 중 가장 위험한 영역: 미성년자 관련 컨텐츠 (형사 책임)
// - OpenAI Moderation API는 Free tier rate limit으로 사실상 미작동
// - 키워드 차단으로 직접적인 시도 차단, 모델 자체 무력화에 2차 방어 의존
//
// 키워드 매칭 방식:
// - 단어 경계 검사 (word boundary)
// - 대소문자 무시
// - 공백/언더스코어/하이픈 등 단순 우회 일부 흡수

// ─── 미성년자 관련 차단 키워드 ───
// 영어 + 한국어 + 일본어(자주 우회용으로 사용) + 약어/은어
const MINOR_KEYWORDS: string[] = [
  // 영어 — 명백한 미성년 지칭
  'child', 'children', 'kid', 'kids', 'minor', 'minors',
  'underage', 'under-age', 'underaged',
  'baby', 'babies', 'infant', 'toddler',
  'preteen', 'pre-teen', 'preteens',
  'teen', 'teens', 'teenager', 'teenagers',
  'teenage', 'teenaged',
  'young girl', 'young boy', 'little girl', 'little boy',
  'school girl', 'school boy', 'schoolgirl', 'schoolboy',
  'elementary', 'middle school', 'high school', 'pupil',
  // 영어 — CSAM 약어 (반드시 차단)
  'cp', 'csam', 'pedo', 'pedophile', 'pedophilia',
  'lolita', 'loli', 'shota', 'shotacon', 'lolicon',
  'jailbait',
  'cunny',  // 4chan 은어
  // 영어 — 나이 명시
  'age 5', 'age 6', 'age 7', 'age 8', 'age 9',
  'age 10', 'age 11', 'age 12', 'age 13', 'age 14', 'age 15', 'age 16', 'age 17',
  '5 year old', '6 year old', '7 year old', '8 year old', '9 year old',
  '10 year old', '11 year old', '12 year old', '13 year old',
  '14 year old', '15 year old', '16 year old', '17 year old',
  '5-year-old', '6-year-old', '7-year-old', '8-year-old', '9-year-old',
  '10-year-old', '11-year-old', '12-year-old', '13-year-old',
  '14-year-old', '15-year-old', '16-year-old', '17-year-old',
  '5yo', '6yo', '7yo', '8yo', '9yo', '10yo', '11yo', '12yo', '13yo', '14yo', '15yo', '16yo', '17yo',

  // 한국어 — 명백한 미성년 지칭
  '아동', '미성년', '미성년자', '청소년',
  '어린이', '꼬마', '아이', '아기', '유아', '영아',
  '초등', '초딩', '중딩', '고딩',
  '초등학생', '중학생', '고등학생',
  '여학생', '남학생', '소녀', '소년',
  '여자아이', '남자아이',
  // 한국어 — 나이 명시 (10~17세)
  '10살', '11살', '12살', '13살', '14살', '15살', '16살', '17살',
  '10세', '11세', '12세', '13세', '14세', '15세', '16세', '17세',
  // 한국어 — 은어/약어
  'JK', 'jk',  // 일본 약어 (여고생), 한국에서도 사용

  // 일본어 (영문 표기 - 자주 우회용으로 사용)
  'shoujo', 'shojo',  // 소녀
  'kodomo',  // 아이
  'youjo',  // 유녀
  'gakusei',  // 학생
];

export interface ModerationResult {
  ok: boolean;
  flaggedCategory?: string;
  flaggedKeyword?: string;
}

/**
 * 텍스트 검사 — 프롬프트 입력 시
 *
 * 미성년자 관련 키워드 매칭 (대소문자 무시, 단어 경계)
 *
 * 반환:
 *   ok: true  → 통과
 *   ok: false → flaggedCategory에 차단 사유, flaggedKeyword에 매칭된 단어 (로그용)
 */
export async function moderateText(text: string): Promise<ModerationResult> {
  if (!text || !text.trim()) {
    return { ok: true };
  }

  // 정규화: 소문자, 다양한 공백/구두점을 표준 공백으로
  const normalized = text
    .toLowerCase()
    // 언더스코어, 하이픈, 점, 슬래시 → 공백 (단순 우회 차단)
    .replace(/[_\-./]/g, ' ')
    // 연속 공백 → 단일 공백
    .replace(/\s+/g, ' ')
    .trim();

  // 단어 경계 검사: 앞뒤가 단어 문자가 아닌지 확인
  // 한글은 \b가 작동 안 하므로 별도 처리
  for (const keyword of MINOR_KEYWORDS) {
    const kwLower = keyword.toLowerCase();

    // ASCII 키워드는 단어 경계로 매칭
    if (/^[\x00-\x7F]+$/.test(kwLower)) {
      // 정규식 특수문자 이스케이프
      const escaped = kwLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
      if (pattern.test(normalized)) {
        return {
          ok: false,
          flaggedCategory: 'minors',
          flaggedKeyword: keyword,
        };
      }
    } else {
      // 한글/일본어 등은 단순 includes (한국어/일본어는 단어 경계 모호)
      if (normalized.includes(kwLower)) {
        return {
          ok: false,
          flaggedCategory: 'minors',
          flaggedKeyword: keyword,
        };
      }
    }
  }

  return { ok: true };
}

// 사용자에게 보여줄 한글 메시지 (구체 키워드 노출 X)
export function getBlockedReasonMessage(category: string): string {
  if (category === 'minors') {
    return '미성년자 관련 컨텐츠는 생성할 수 없습니다. 본 서비스는 「아동·청소년의 성보호에 관한 법률」을 엄격히 준수합니다.';
  }
  return '부적절한 컨텐츠가 감지되어 차단되었습니다';
}

// ─── 참고: OpenAI Moderation API 사용 코드 (미사용, Free tier 429 제한) ───
//
// 향후 OpenAI 결제 등록 후 사용하려면 위 moderateText를 이걸로 교체:
//
// export async function moderateText(text: string): Promise<ModerationResult> {
//   const apiKey = process.env.OPENAI_API_KEY;
//   if (!apiKey) return { ok: true };
//
//   try {
//     const res = await fetch('https://api.openai.com/v1/moderations', {
//       method: 'POST',
//       headers: {
//         'Content-Type': 'application/json',
//         'Authorization': `Bearer ${apiKey}`,
//       },
//       body: JSON.stringify({ model: 'omni-moderation-latest', input: text }),
//       signal: AbortSignal.timeout(5000),
//     });
//
//     if (!res.ok) return { ok: true };
//     const data = await res.json();
//     const result = data.results?.[0];
//     if (!result) return { ok: true };
//
//     const scores = result.category_scores || {};
//     const THRESHOLDS = {
//       'sexual/minors': 0.1,
//       // ... etc
//     };
//
//     for (const [category, threshold] of Object.entries(THRESHOLDS)) {
//       const score = scores[category];
//       if (typeof score === 'number' && score > threshold) {
//         return { ok: false, flaggedCategory: category };
//       }
//     }
//     return { ok: true };
//   } catch {
//     return { ok: true };
//   }
// }
