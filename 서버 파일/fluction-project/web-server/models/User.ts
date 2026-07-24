import mongoose from 'mongoose';

const UserSchema = new mongoose.Schema({
  // ─── 식별 ───
  username: { type: String, required: true, unique: true, index: true },
  password: { type: String, required: true },
  email:    { type: String, required: false, default: null },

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

  createdAt: { type: Date, default: Date.now },
}, {
  // schema strict 옵션 — 정의되지 않은 필드는 저장 안 함
  strict: true,
});

export default mongoose.models.User || mongoose.model('User', UserSchema);
