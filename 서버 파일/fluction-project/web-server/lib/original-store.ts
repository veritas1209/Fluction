import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { FREE_ORIGINAL_RETENTION_DAYS, PRO_ORIGINAL_RETENTION_DAYS } from './retention-policy';

const JOB = /^[a-f0-9]{32}$/;
const DAY = 86_400_000;
export const MAX_ORIGINAL_BYTES = 32 * 1024 * 1024;
export class OriginalCapacityError extends Error {}
type Manifest = { expiresAt: number; sizes: number[]; hashes: string[] };
export const originalStoreEnabled = () => !!process.env.ORIGINAL_STORAGE_DIR;
const root = () => {
  const value = process.env.ORIGINAL_STORAGE_DIR;
  if (!value || !path.isAbsolute(value) || path.parse(value).root === path.resolve(value)) throw new Error('Invalid original storage directory');
  return path.resolve(value);
};
const bound = (name: string, fallback: number) => {
  const value = Number(process.env[name] || fallback);
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error('Invalid storage limit');
  return value;
};
function jobPath(job: string) { if (!JOB.test(job)) throw new Error('Invalid storage key'); return path.join(root(), job); }
async function manifest(job: string): Promise<Manifest | null> {
  try {
    const value = JSON.parse(await fs.readFile(path.join(jobPath(job), 'manifest.json'), 'utf8')) as Manifest;
    if (!Number.isFinite(value.expiresAt) || !Array.isArray(value.sizes) || !Array.isArray(value.hashes)
      || !value.sizes.length || value.sizes.length > 16 || value.sizes.length !== value.hashes.length
      || value.sizes.some(size => !Number.isSafeInteger(size) || size <= 0 || size > MAX_ORIGINAL_BYTES)
      || value.hashes.some(hash => typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))) throw new Error('Invalid original manifest');
    return value;
  }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
}

// One short cross-process critical section: capacity check + atomic directory publication.
// A crashed lock fails closed until an operator removes it; no unsafe timeout lock stealing.
async function locked<T>(run: () => Promise<T>): Promise<T> {
  await fs.mkdir(root(), { recursive: true, mode: 0o700 });
  const lock = path.join(root(), '.write-lock');
  let acquired = false;
  for (let i = 0; i < 100; i++) {
    try { await fs.mkdir(lock, { mode: 0o700 }); acquired = true; break; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
  if (!acquired) throw new Error('Original storage busy; retry recovery');
  try { return await run(); } finally { await fs.rmdir(lock); }
}
async function capacity(required: number) {
  let used = 0;
  for (const entry of await fs.readdir(root(), { withFileTypes: true })) {
    if (!entry.isDirectory() || !JOB.test(entry.name)) continue;
    const m = await manifest(entry.name);
    if (!m || !Array.isArray(m.sizes)) throw new Error('Invalid original manifest');
    used += m.sizes.reduce((a, b) => a + b, 0);
  }
  const disk = await fs.statfs(root());
  if (used + required > bound('ORIGINAL_STORAGE_MAX_BYTES', 4 * 1024 ** 3)
    || disk.bavail * disk.bsize - required < bound('ORIGINAL_STORAGE_RESERVE_BYTES', 3 * 1024 ** 3)) {
    throw new OriginalCapacityError('원본 저장 공간이 부족합니다. 크레딧은 차감하지 않습니다. 잠시 후 다시 시도해주세요.');
  }
}
export async function checkOriginalCapacity() {
  if (originalStoreEnabled()) await locked(() => capacity(MAX_ORIGINAL_BYTES));
}
export async function storeOriginals(job: string, bytes: Buffer[], expiresAt: Date): Promise<Date> {
  if (!bytes.length || bytes.length > 16 || bytes.some(b => !b.length || b.length > MAX_ORIGINAL_BYTES)) throw new OriginalCapacityError('Generated original exceeds storage limits');
  const destination = jobPath(job);
  const hashes = bytes.map(b => createHash('sha256').update(b).digest('hex'));
  return locked(async () => {
    const existing = await manifest(job);
    if (existing) {
      if (JSON.stringify(existing.hashes) !== JSON.stringify(hashes)) throw new Error('Original result conflict');
      return new Date(existing.expiresAt); // retries never extend the retention window
    }
    await capacity(bytes.reduce((sum, b) => sum + b.length, 0));
    const staging = path.join(root(), '.pending-' + randomUUID());
    await fs.mkdir(staging, { mode: 0o700 });
    try {
      for (let i = 0; i < bytes.length; i++) {
        const file = await fs.open(path.join(staging, i + '.png'), 'wx', 0o600);
        try { await file.writeFile(bytes[i]); await file.sync(); } finally { await file.close(); }
      }
      const file = await fs.open(path.join(staging, 'manifest.json'), 'wx', 0o600);
      try { await file.writeFile(JSON.stringify({ expiresAt: expiresAt.getTime(), sizes: bytes.map(b => b.length), hashes })); await file.sync(); }
      finally { await file.close(); }
      if (process.platform !== 'win32') { const dir = await fs.open(staging, 'r'); try { await dir.sync(); } finally { await dir.close(); } }
      await fs.rename(staging, destination);
      // fsync the parent makes the rename durable on Linux before credit commitment.
      if (process.platform !== 'win32') { const dir = await fs.open(root(), 'r'); try { await dir.sync(); } finally { await dir.close(); } }
      return expiresAt;
    } finally { await fs.rm(staging, { recursive: true, force: true }); }
  });
}
export async function readOriginal(job: string, index: number): Promise<Buffer | null> {
  if (!originalStoreEnabled()) return null;
  if (!Number.isInteger(index) || index < 0 || index > 15) throw new Error('Invalid original index');
  const m = await manifest(job);
  if (!m || m.expiresAt <= Date.now() || !m.hashes[index]) return null;
  try {
    const data = await fs.readFile(path.join(jobPath(job), index + '.png'));
    if (data.length !== m.sizes[index] || createHash('sha256').update(data).digest('hex') !== m.hashes[index]) throw new Error('Original integrity mismatch');
    return data;
  } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
}
export async function deleteOriginal(job: string) {
  if (originalStoreEnabled()) await locked(() => fs.rm(jobPath(job), { recursive: true, force: true }));
}
export async function cleanupOriginals() {
  if (!originalStoreEnabled()) return 0;
  return locked(async () => {
    let removed = 0;
    for (const entry of await fs.readdir(root(), { withFileTypes: true })) {
      if (!entry.isDirectory() || !JOB.test(entry.name)) continue;
      const m = await manifest(entry.name);
      if (m && m.expiresAt <= Date.now()) { await fs.rm(jobPath(entry.name), { recursive: true }); removed++; }
    }
    return removed;
  });
}
export const retentionExpiry = (days: number, now = Date.now()) => new Date(now +
  (days === PRO_ORIGINAL_RETENTION_DAYS ? PRO_ORIGINAL_RETENTION_DAYS : FREE_ORIGINAL_RETENTION_DAYS) * DAY);

export async function readBoundedImage(response: Response): Promise<Buffer> {
  if (!response.body || Number(response.headers.get('content-length') || 0) > MAX_ORIGINAL_BYTES) throw new OriginalCapacityError('Image too large');
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let size = 0;
  try {
    while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length;
      if (size > MAX_ORIGINAL_BYTES) throw new OriginalCapacityError('Image too large'); chunks.push(value); }
    return Buffer.concat(chunks);
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
