import mongoose, { Schema } from 'mongoose';

const ImageLocationSchema = new Schema({
  node: { type: String, required: true, maxlength: 64 },
  filename: { type: String, required: true, maxlength: 255 },
  subfolder: { type: String, default: '', maxlength: 255 },
  type: { type: String, default: 'output', maxlength: 32 },
}, { _id: false, strict: true });

const GenerationRequestSchema = new Schema({
  operationId: { type: String, required: true, unique: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  requestHash: { type: String, required: true, maxlength: 64 },
  promptHash: { type: String, required: true, maxlength: 64 },
  prompt: { type: String, default: null, validate: { validator: (value: string | null) => value === null || Array.from(value).length <= 2000, message: 'prompt exceeds 2000 Unicode code points' } },
  profile: { type: String, required: true, enum: ['turbo', 'base-dev'] },
  engine: { type: String, enum: ['flux2', 'flux3'], default: 'flux2' },
  steps: { type: Number, required: true, min: 8, max: 40 },
  ratio: { type: String, required: true, enum: ['1:1', '16:9', '9:16', '4:3', '3:4'] },
  quality: { type: String, required: true, enum: ['low', 'medium', 'high'] },
  requestedSeed: { type: Number, required: true },
  resolvedSeed: { type: Number, required: true },
  hasReferenceImage: { type: Boolean, required: true },
  retentionDays: { type: Number, enum: [7, 30], default: 7 },
  referenceHash: { type: String, default: null, maxlength: 64 },
  state: {
    type: String,
    required: true,
    enum: ['prepared', 'reserved', 'dispatching', 'submitting', 'accepted', 'verifying', 'closing', 'delivered', 'failed', 'released', 'refunded'],
    default: 'prepared',
    index: true,
  },
  jobId: { type: String, default: null },
  dispatchFenceVersion: { type: Number, default: 0, min: 0, max: 1 },
  images: { type: [ImageLocationSchema], default: [] },
  deliveryVerifiedAt: { type: Date, default: null },
  usageFinalizedAt: { type: Date, default: null, index: true },
  recoveryCheckedAt: { type: Date, default: null, index: true },
  failureCode: { type: String, default: null, maxlength: 80 },
  createdAt: { type: Date, default: Date.now, index: true },
  updatedAt: { type: Date, default: Date.now },
}, { strict: true });

GenerationRequestSchema.index({ userId: 1, state: 1, createdAt: 1 });
GenerationRequestSchema.index({ jobId: 1 }, { unique: true, partialFilterExpression: { jobId: { $type: 'string' } } });

export default mongoose.models.GenerationRequest
  || mongoose.model('GenerationRequest', GenerationRequestSchema);
