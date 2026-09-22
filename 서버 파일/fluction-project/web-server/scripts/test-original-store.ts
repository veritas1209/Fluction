import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkOriginalCapacity, storeOriginals, readOriginal, cleanupOriginals, deleteOriginal,
  OriginalCapacityError, retentionExpiry, readBoundedImage } from '../lib/original-store';

test('original storage: bounded atomic publication, idempotency, expiry and reserve protection', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'fluction-original-test-'));
  const old = { ...process.env };
  process.env.ORIGINAL_STORAGE_DIR = temp;
  process.env.ORIGINAL_STORAGE_RESERVE_BYTES = '1';
  process.env.ORIGINAL_STORAGE_MAX_BYTES = String(64 * 1024 * 1024);
  const job = 'a'.repeat(32), other = 'b'.repeat(32), bytes = Buffer.from('test-fixture-original');
  try {
    await checkOriginalCapacity();
    const expires = retentionExpiry(7);
    const results = await Promise.all(Array.from({ length: 8 }, () => storeOriginals(job, [bytes], expires)));
    assert(results.every(date => date.getTime() === expires.getTime()));
    assert.deepEqual(await readOriginal(job, 0), bytes);
    const replay = await storeOriginals(job, [bytes], retentionExpiry(30));
    assert.equal(replay.getTime(), expires.getTime());
    await assert.rejects(storeOriginals(job, [Buffer.from('different')], expires), /conflict/);
    await assert.rejects(readOriginal('../outside', 0), /storage key/);
    await assert.rejects(readOriginal(job, -1), /index/);
    process.env.ORIGINAL_STORAGE_MAX_BYTES = String(bytes.length);
    await assert.rejects(storeOriginals(other, [bytes], expires), OriginalCapacityError);
    assert.equal(await readOriginal(other, 0), null);
    process.env.ORIGINAL_STORAGE_MAX_BYTES = String(64 * 1024 * 1024);
    process.env.ORIGINAL_STORAGE_RESERVE_BYTES = String(Number.MAX_SAFE_INTEGER);
    await assert.rejects(checkOriginalCapacity(), OriginalCapacityError);
    process.env.ORIGINAL_STORAGE_RESERVE_BYTES = '1';
    await storeOriginals(other, [bytes], new Date(Date.now() - 1));
    assert.equal(await readOriginal(other, 0), null);
    assert.equal(await cleanupOriginals(), 1);
    await deleteOriginal(job);
    assert.deepEqual(await readdir(temp), []);
    assert.equal(retentionExpiry(30, 0).getTime(), 30 * 86400_000);
    assert.equal(retentionExpiry(999, 0).getTime(), 7 * 86400_000);
    assert.deepEqual(await readBoundedImage(new Response(bytes)), bytes);
    await assert.rejects(readBoundedImage(new Response(bytes, { headers: { 'content-length': '999999999' } })), OriginalCapacityError);
  } finally {
    for (const key of ['ORIGINAL_STORAGE_DIR','ORIGINAL_STORAGE_MAX_BYTES','ORIGINAL_STORAGE_RESERVE_BYTES']) {
      if (old[key] === undefined) delete process.env[key]; else process.env[key] = old[key];
    }
    await rm(temp, { recursive: true });
  }
});
