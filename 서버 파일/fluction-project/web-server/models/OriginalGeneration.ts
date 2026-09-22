import mongoose, { Schema } from 'mongoose';

// Separate from legacy thumbnail-only history: no destructive index migration.
const schema = new Schema({
  userId: { type: Schema.Types.ObjectId, required: true, index: true },
  requestId: { type: String, required: true, unique: true },
  jobId: { type: String, required: true, unique: true, match: /^[a-f0-9]{32}$/ },
  prompt: { type: String, required: true },
  ratio: String, quality: String, steps: Number, seed: Number, profile: String,
  thumbnail: { type: String, required: true },
  expiresAt: { type: Date, required: true },
  createdAt: { type: Date, default: Date.now },
}, { strict: true });
schema.index({ userId: 1, createdAt: -1 });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export default mongoose.models.OriginalGeneration || mongoose.model('OriginalGeneration', schema);
