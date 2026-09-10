import mongoose, { Schema } from 'mongoose';

const OperationalAlertSchema = new Schema({
  fingerprint: { type: String, required: true, unique: true, index: true },
  status: { type: String, enum: ['firing', 'resolved'], required: true, index: true },
  severity: {
    type: String,
    enum: ['info', 'warning', 'critical'],
    default: 'warning',
    index: true,
  },
  alertName: { type: String, required: true, maxlength: 120 },
  instance: { type: String, default: '', maxlength: 255 },
  summary: { type: String, default: '', maxlength: 500 },
  description: { type: String, default: '', maxlength: 2000 },
  labels: { type: Schema.Types.Mixed, default: {} },
  annotations: { type: Schema.Types.Mixed, default: {} },
  startsAt: { type: Date, default: null },
  endsAt: { type: Date, default: null },
  lastReceivedAt: { type: Date, default: Date.now },
  purgeAt: { type: Date, default: null },
  acknowledged: { type: Boolean, default: false, index: true },
  acknowledgedAt: { type: Date, default: null },
  acknowledgedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
}, {
  timestamps: true,
  strict: true,
});

OperationalAlertSchema.index({ status: 1, severity: 1, lastReceivedAt: -1 });
OperationalAlertSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.OperationalAlert
  || mongoose.model('OperationalAlert', OperationalAlertSchema);
