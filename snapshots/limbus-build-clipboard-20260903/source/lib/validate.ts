import validator from 'validator';

const ALLOWED_EMAIL_DOMAINS = [
  'gmail.com',
  'naver.com',
  'daum.net', 'hanmail.net',
  'nate.com',
  'kakao.com',
  'outlook.com', 'hotmail.com', 'live.com',
  'icloud.com', 'me.com', 'mac.com',
  'yahoo.com',
  'proton.me', 'protonmail.com',
  'office.uc.ac.kr',
];

// XSS 패턴
const XSS_PATTERN = /<[^>]*>|javascript:|on\w+\s*=|data:|vbscript:/gi;

// NoSQL Injection 패턴
const NOSQL_PATTERN = /[\$\{\}]/g;

// CRLF Injection 패턴
const CRLF_PATTERN = /[\r\n]/g;

function sanitizeString(input: string): string {
  return input
    .replace(XSS_PATTERN, '')
    .replace(NOSQL_PATTERN, '')
    .replace(CRLF_PATTERN, '')
    .trim();
}

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export function validateUsername(username: string): ValidationResult {
  if (!username) return { valid: false, error: '아이디를 입력해주세요' };
  
  const sanitized = sanitizeString(username);
  if (sanitized !== username) return { valid: false, error: '아이디에 허용되지 않는 문자가 포함되어 있습니다' };
  if (username.length < 4) return { valid: false, error: '아이디는 4자 이상이어야 합니다' };
  if (username.length > 20) return { valid: false, error: '아이디는 20자 이하이어야 합니다' };
  if (!validator.isAlphanumeric(username, 'en-US')) return { valid: false, error: '아이디는 영문자와 숫자만 사용 가능합니다' };

  return { valid: true };
}

export function validatePassword(password: string): ValidationResult {
  if (!password) return { valid: false, error: '비밀번호를 입력해주세요' };
  if (password.length < 8) return { valid: false, error: '비밀번호는 8자 이상이어야 합니다' };
  if (password.length > 100) return { valid: false, error: '비밀번호가 너무 깁니다' };
  if (!/[A-Z]/.test(password)) return { valid: false, error: '비밀번호에 대문자가 포함되어야 합니다' };
  if (!/[a-z]/.test(password)) return { valid: false, error: '비밀번호에 소문자가 포함되어야 합니다' };
  if (!/[0-9]/.test(password)) return { valid: false, error: '비밀번호에 숫자가 포함되어야 합니다' };
  if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)) return { valid: false, error: '비밀번호에 특수문자가 포함되어야 합니다' };

  const sanitized = sanitizeString(password);
  if (CRLF_PATTERN.test(password)) return { valid: false, error: '비밀번호에 허용되지 않는 문자가 포함되어 있습니다' };

  return { valid: true };
}

export function validateName(name: string): ValidationResult {
  if (!name) return { valid: false, error: '이름을 입력해주세요' };

  const sanitized = sanitizeString(name);
  if (sanitized !== name) return { valid: false, error: '이름에 허용되지 않는 문자가 포함되어 있습니다' };
  if (name.length < 2) return { valid: false, error: '이름은 2자 이상이어야 합니다' };
  if (name.length > 20) return { valid: false, error: '이름은 20자 이하이어야 합니다' };
  if (!/^[가-힣a-zA-Z\s]+$/.test(name)) return { valid: false, error: '이름은 한글, 영문자만 사용 가능합니다' };

  return { valid: true };
}

export function validateStudentId(studentId: string): ValidationResult {
  if (!studentId) return { valid: false, error: '학번을 입력해주세요' };

  const sanitized = sanitizeString(studentId);
  if (sanitized !== studentId) return { valid: false, error: '학번에 허용되지 않는 문자가 포함되어 있습니다' };
  if (!validator.isNumeric(studentId)) return { valid: false, error: '학번은 숫자만 입력 가능합니다' };
  if (studentId.length < 7 || studentId.length > 10) return { valid: false, error: '올바른 학번을 입력해주세요' };

  return { valid: true };
}

export function validateEmail(email: string): ValidationResult {
  if (!email) return { valid: false, error: '이메일을 입력해주세요' };

  const sanitized = sanitizeString(email);
  if (sanitized !== email) return { valid: false, error: '이메일에 허용되지 않는 문자가 포함되어 있습니다' };
  if (!validator.isEmail(email)) return { valid: false, error: '올바른 이메일 형식이 아닙니다' };
  if (email.length > 100) return { valid: false, error: '이메일이 너무 깁니다' };

  const domain = email.split('@')[1].toLowerCase();
  if (!ALLOWED_EMAIL_DOMAINS.includes(domain)) {
    return { valid: false, error: '허용되지 않는 이메일 도메인입니다' };
  }

  return { valid: true };
}
