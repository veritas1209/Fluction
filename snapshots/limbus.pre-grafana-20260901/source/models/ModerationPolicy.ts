import mongoose, { Schema } from 'mongoose';
import {
  DEFAULT_MODERATION_POLICY,
  DEFAULT_MODERATION_TERMS,
} from '@/lib/moderation-defaults';

const WeightedTermSchema = new Schema({
  term: { type: String, required: true, trim: true, maxlength: 80 },
  weight: { type: Number, required: true, min: 1, max: 100 },
  category: {
    type: String,
    enum: ['minors', 'sexual', 'violence', 'self-harm', 'illegal', 'custom'],
    default: 'custom',
  },
  enabled: { type: Boolean, default: true },
}, { _id: true });

const ModerationPolicySchema = new Schema({
  key: { type: String, unique: true, default: 'default', index: true },
  enabled: { type: Boolean, default: DEFAULT_MODERATION_POLICY.enabled },
  blockThreshold: { type: Number, min: 1, max: 1000, default: DEFAULT_MODERATION_POLICY.blockThreshold },
  openaiEnabled: { type: Boolean, default: DEFAULT_MODERATION_POLICY.openaiEnabled },
  openaiReviewThreshold: {
    type: Number,
    min: 0,
    max: 1000,
    default: DEFAULT_MODERATION_POLICY.openaiReviewThreshold,
  },
  openaiTimeoutMs: {
    type: Number,
    min: 500,
    max: 5000,
    default: DEFAULT_MODERATION_POLICY.openaiTimeoutMs,
  },
  adminBypass: { type: Boolean, default: DEFAULT_MODERATION_POLICY.adminBypass },
  terms: { type: [WeightedTermSchema], default: () => DEFAULT_MODERATION_TERMS },
  updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
}, {
  timestamps: true,
  strict: true,
});

export default mongoose.models.ModerationPolicy
  || mongoose.model('ModerationPolicy', ModerationPolicySchema);
