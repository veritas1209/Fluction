import OriginalGeneration from '@/models/OriginalGeneration';
import GeneratedImageAccess from '@/models/GeneratedImageAccess';
import { deleteOriginal } from './original-store';

export async function removeOriginalHistory(userId: string, ids?: string[]) {
  const filter = { userId, ...(ids ? { _id: { $in: ids } } : {}) };
  const rows = await OriginalGeneration.find(filter).select('jobId').lean<Array<{ jobId: string }>>();
  for (const row of rows) {
    await GeneratedImageAccess.deleteOne({ jobId: row.jobId, userId });
    await deleteOriginal(row.jobId);
  }
  return OriginalGeneration.deleteMany(filter);
}
