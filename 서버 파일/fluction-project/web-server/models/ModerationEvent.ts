import mongoose, { Schema } from 'mongoose';

const ModerationEventSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  promptHash: { type: String, required: true, maxlength: 64 },
  decision: { type: String, enum: ['blocked', 'allowed'], required: true },
  source: {
    type: String,
    enum: ['local', 'local-model', 'local-model-fallback', 'openai', 'local-fallback'],
    required: true,
  },
  localScore: { type: Number, required: true },
  sexualScore: { type: Number, min: 0 },
  violenceScore: { type: Number, min: 0 },
  categoryScores: {
    type: new Schema({
      minors: Number, sexual: Number, violence: Number,
      'self-harm': Number, illegal: Number, custom: Number,
    }, { _id: false }),
    required: false,
  },
  matchedTerms: { type: [String], default: [] },
  categories: { type: [String], default: [] },
  createdAt: { type: Date, default: Date.now },
}, { strict: true });

ModerationEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export default mongoose.models.ModerationEvent
  || mongoose.model('ModerationEvent', ModerationEventSchema);
