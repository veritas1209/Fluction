import mongoose, { Schema } from 'mongoose';

const schema = new Schema({
  purpose: { type: String, enum: ['find-id', 'reset-password'], required: true },
  userId: { type: Schema.Types.ObjectId, default: null, index: true },
  emailHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  ipHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  codeHash: { type: String, default: null, match: /^[a-f0-9]{64}$/ },
  attempts: { type: Number, default: 0, min: 0, max: 5 },
  deliveredAt: { type: Date, default: null },
  usedAt: { type: Date, default: null },
  expiresAt: { type: Date, required: true },
  createdAt: { type: Date, default: Date.now },
}, { strict: true });

schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ emailHash: 1, purpose: 1, createdAt: -1 });

export default mongoose.models.AuthRecoveryRequest
  || mongoose.model('AuthRecoveryRequest', schema);
