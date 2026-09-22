import mongoose, { Schema } from 'mongoose';

const schema = new Schema({
  key: { type: String, required: true, unique: true },
  count: { type: Number, required: true, min: 1 },
  expiresAt: { type: Date, required: true },
}, { strict: true });

schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.AuthRecoveryThrottle
  || mongoose.model('AuthRecoveryThrottle', schema);
