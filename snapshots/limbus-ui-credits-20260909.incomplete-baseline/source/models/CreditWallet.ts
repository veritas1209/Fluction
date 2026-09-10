import mongoose, { Schema } from 'mongoose';

const LastMutationSchema = new Schema({
  operationId: { type: String, required: true },
  phase: {
    type: String,
    enum: ['accrual', 'reserve', 'reverse', 'membership', 'revoke'],
    required: true,
  },
  walletVersion: { type: Number, required: true, min: 1 },
}, { _id: false });

const CreditWalletSchema = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true,
    index: true,
  },
  schemaVersion: { type: Number, required: true, default: 1 },
  ordinaryBalance: { type: Number, required: true, default: 0, min: 0 },
  ordinaryExpiresAt: { type: Date, default: null },
  proBalance: { type: Number, required: true, default: 0, min: 0 },
  compensationBalance: { type: Number, required: true, default: 0, min: 0 },
  walletVersion: { type: Number, required: true, default: 0, min: 0 },
  lastOrdinaryGrantKstDay: { type: String, default: null },
  lastProGrantKstDay: { type: String, default: null },
  membershipPeriodId: { type: String, default: null },
  membershipStartedAt: { type: Date, default: null },
  membershipExpiresAt: { type: Date, default: null },
  membershipUpdatedAt: { type: Date, default: null },
  membershipLastOperationId: { type: String, default: null, maxlength: 160 },
  lastMutation: { type: LastMutationSchema, default: null },
}, {
  timestamps: true,
  strict: true,
});

export default mongoose.models.CreditWallet
  || mongoose.model('CreditWallet', CreditWalletSchema);
