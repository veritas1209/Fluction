// models/Generation.ts
//
// 사용자별 이미지 생성 기록
// - 원본 이미지는 저장 안 함 (썸네일만)
// - TTL 인덱스로 7일 후 자동 삭제
// - 사용자당 30개 한도 (API에서 enforce)

import mongoose, { Schema } from 'mongoose';

const GenerationSchema = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },

  // 프롬프트 및 설정
  prompt:  { type: String, required: true, validate: { validator: (value: string) => Array.from(value).length <= 2000, message: 'prompt exceeds 2000 Unicode code points' } },
  ratio:   { type: String, required: true, enum: ['1:1', '16:9', '9:16', '4:3', '3:4'] },
  quality: { type: String, required: true, enum: ['low', 'medium', 'high'] },
  steps:   { type: Number, required: true, min: 1, max: 100 },
  seed:    { type: Number, required: true },
  requestId: { type: String, maxlength: 160 },
  profile: { type: String, enum: ['turbo', 'base-dev'] },

  // 썸네일 (base64 PNG, 200×200 정도)
  thumbnail: { type: String, required: true },

  // 생성 시각
  createdAt: { type: Date, default: Date.now },
});

// TTL 인덱스 — 7일 (604800초) 지난 문서 자동 삭제
// MongoDB가 백그라운드로 1분 단위로 만료된 문서 제거
GenerationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 604800 });

// 사용자별 조회를 위한 복합 인덱스 (최신순)
GenerationSchema.index({ userId: 1, createdAt: -1 });

// User 탈퇴 시 hook으로 일괄 삭제하려면 별도 처리 필요
// (models/User.ts의 pre-remove에 추가)

const Generation = mongoose.models.Generation
  || mongoose.model('Generation', GenerationSchema);

export default Generation;
