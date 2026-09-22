import mongoose from 'mongoose';

const UserSchema = new mongoose.Schema({
  // ─── 식별 ───
  username: { type: String, required: true, unique: true, index: true },
  password: { type: String, required: true },
  email:    { type: String, required: false, default: null },
  emailNormalized: { type: String, required: false, default: null },
  sessionVersion: { type: Number, default: 0, min: 0 },

  // ─── 필수 약관 동의 이력 (시각은 서버에서 기록) ───
  termsVersion:       { type: String, default: null },
  privacyVersion:     { type: String, default: null },
  termsAcceptedAt:    { type: Date, default: null },
  privacyAcceptedAt:  { type: Date, default: null },

  // ─── 권한 (확장 가능: 'user' | 'pro' | 'admin' | 'enterprise' 등) ───
  role: {
    type: String,
    enum: ['user', 'pro', 'admin'],
    default: 'user',
    index: true,
  },

  // ─── 사용량 ───
  dailyCount:   { type: Number, default: 0 },
  dailyResetAt: { type: Date,   default: null },  // 다음 KST 자정 (UTC로 저장)
  totalCount:   { type: Number, default: 0 },

  // ─── 동시성 ───
  inFlight:      { type: Boolean, default: false },
  inFlightSince: { type: Date,    default: null },
  inFlightCount: { type: Number,  default: 0, min: 0 },
  activeGenerationRequestIds: {
    type: [{ type: String }],
    default: [],
    validate: {
      validator: (value: string[]) => value.length <= 4,
      message: 'activeGenerationRequestIds cannot contain more than 4 entries',
    },
  },

  createdAt: { type: Date, default: Date.now },
}, {
  // schema strict 옵션 — 정의되지 않은 필드는 저장 안 함
  strict: true,
});

UserSchema.index(
  { emailNormalized: 1 },
  { unique: true, partialFilterExpression: { emailNormalized: { $type: 'string' } } },
);

export default mongoose.models.User || mongoose.model('User', UserSchema);
