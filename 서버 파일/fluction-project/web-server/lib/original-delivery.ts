import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import sharp from './image-decoder';
import GenerationRequest from '@/models/GenerationRequest';
import OriginalGeneration from '@/models/OriginalGeneration';
import User from '@/models/User';
import { originalStoreEnabled, retentionExpiry, storeOriginals, deleteOriginal } from './original-store';

export async function persistOriginalDelivery(userId: string, operationId: string, jobId: string, bytes: Buffer[]) {
  if (!originalStoreEnabled()) return new Date(Date.now() + 3_600_000);
  const row = await GenerationRequest.findOne({ operationId, userId }).lean<{
    prompt: string | null; ratio: string; quality: string; steps: number; resolvedSeed: number;
    profile: string; retentionDays?: number;
  }>();
  if (!row) throw new Error('Original owner request missing');
  const expiresAt = await storeOriginals(jobId, bytes, retentionExpiry(row.retentionDays || 7));
  if (!await User.exists({ _id: userId })) { await deleteOriginal(jobId); throw new Error('Original owner no longer exists'); }
  const existing = await OriginalGeneration.exists({ requestId: operationId, userId });
  if (!existing) {
    if (!row.prompt) throw new Error('Original prompt metadata unavailable');
    const thumbnail = 'data:image/webp;base64,' + (await sharp(bytes[0]).resize(240, 240, { fit: 'inside' }).webp({ quality: 70 }).toBuffer()).toString('base64');
    const _id = new mongoose.Types.ObjectId(createHash('sha256').update(JSON.stringify(['history-v1', userId, operationId])).digest('hex').slice(0, 24));
    try {
      await OriginalGeneration.updateOne({ _id, userId }, { $setOnInsert: {
        _id, userId, requestId: operationId, jobId, prompt: row.prompt, ratio: row.ratio,
        quality: row.quality, steps: row.steps, seed: row.resolvedSeed, profile: row.profile,
        thumbnail, expiresAt, createdAt: new Date(),
      } }, { upsert: true });
    } catch (error) {
      if (!(error instanceof mongoose.mongo.MongoServerError) || error.code !== 11000
        || !await OriginalGeneration.exists({ _id, userId, requestId: operationId })) throw error;
    }
  }
  return expiresAt;
}
