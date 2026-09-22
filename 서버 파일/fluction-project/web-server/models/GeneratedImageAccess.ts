import mongoose, { Schema } from 'mongoose';

const ImageLocationSchema = new Schema({
  node: { type: String, required: true, maxlength: 64 },
  filename: { type: String, required: true, maxlength: 255 },
  subfolder: { type: String, default: '', maxlength: 255 },
  type: { type: String, default: 'output', maxlength: 32 },
}, { _id: false, strict: true });

const GeneratedImageAccessSchema = new Schema({
  jobId: { type: String, required: true, unique: true, index: true, match: /^[a-f0-9]{32}$/ },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  promptHash: { type: String, required: true, maxlength: 64 },
  images: {
    type: [ImageLocationSchema], required: true,
    validate: { validator: (items: unknown[]) => items.length > 0 && items.length <= 16,
      message: 'images must contain between 1 and 16 entries' },
  },
  deliveryVerifiedAt: { type: Date, default: null },
  originalStored: { type: Boolean, default: false },
  refundCheckedAt: { type: Date, default: null },
  refundedAt: { type: Date, default: null },
  expiresAt: { type: Date, required: true },
  createdAt: { type: Date, default: Date.now },
}, { strict: true });
GeneratedImageAccessSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
GeneratedImageAccessSchema.index({ userId: 1, createdAt: -1 });
export default mongoose.models.GeneratedImageAccess
  || mongoose.model('GeneratedImageAccess', GeneratedImageAccessSchema);
