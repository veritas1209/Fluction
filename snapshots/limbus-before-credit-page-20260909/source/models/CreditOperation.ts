import mongoose, { Schema } from 'mongoose';

const AllocationSchema = new Schema({
  ordinary: { type: Number, required: true, default: 0, min: 0 },
  pro: { type: Number, required: true, default: 0, min: 0 },
  compensation: { type: Number, required: true, default: 0, min: 0 },
}, { _id: false });

const CreditOperationSchema = new Schema({
  operationId: { type: String, required: true, unique: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  kind: {
    type: String,
    enum: ['generation', 'accrual', 'membership', 'revoke'],
    required: true,
    index: true,
  },
  state: {
    type: String,
    enum: ['prepared', 'reserved', 'committed', 'reversing', 'released', 'refunded', 'applied'],
    required: true,
    index: true,
  },
  requestHash: { type: String, required: true },
  effectiveAt: { type: Date, required: true },
  reversalEffectiveAt: { type: Date, default: null },
  quote: { type: Schema.Types.Mixed, default: null },
  amount: { type: Number, required: true, default: 0, min: 0 },
  grantBreakdown: { type: Schema.Types.Mixed, default: null },
  allocation: { type: AllocationSchema, default: () => ({}) },
  adminExempt: { type: Boolean, required: true, default: false },
  jobId: { type: String, default: null },
  originalOrdinaryExpiresAt: { type: Date, default: null },
  mutationPhase: {
    type: String,
    enum: ['accrual', 'reserve', 'reverse', 'membership', 'revoke'],
    default: null,
  },
  expectedWalletVersion: { type: Number, default: null },
  appliedWalletVersion: { type: Number, default: null },
  reserveWalletVersion: { type: Number, default: null },
  reverseWalletVersion: { type: Number, default: null },
  walletBefore: { type: Schema.Types.Mixed, default: null },
  walletAfter: { type: Schema.Types.Mixed, default: null },
  reserveWalletBefore: { type: Schema.Types.Mixed, default: null },
  reserveWalletAfter: { type: Schema.Types.Mixed, default: null },
  reverseWalletBefore: { type: Schema.Types.Mixed, default: null },
  reverseWalletAfter: { type: Schema.Types.Mixed, default: null },
  reversalTarget: { type: String, enum: ['released', 'refunded'], default: null },
  membershipAction: { type: String, enum: ['activate', 'renew', 'rejoin'], default: null },
  membershipPredecessorOperationId: { type: String, default: null, maxlength: 160 },
  reason: { type: String, default: null, maxlength: 500 },
}, {
  timestamps: true,
  strict: true,
});

CreditOperationSchema.index({ userId: 1, createdAt: -1 });
CreditOperationSchema.index({ userId: 1, state: 1, updatedAt: 1 });
CreditOperationSchema.index(
  { jobId: 1 },
  { unique: true, partialFilterExpression: { jobId: { $type: 'string' } } }
);

export default mongoose.models.CreditOperation
  || mongoose.model('CreditOperation', CreditOperationSchema);
