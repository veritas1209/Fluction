import mongoose, { Schema } from 'mongoose';

const schema = new Schema({
  jti: { type: String, required: true, unique: true, maxlength: 64 },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  expiresAt: { type: Date, required: true },
}, { timestamps: true, strict: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export default mongoose.models.WebSession || mongoose.model('WebSession', schema);
