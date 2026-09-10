import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import mongoose from 'mongoose';
import User from '@/models/User';
import { commitUsage, releaseSlot, tryAcquireSlot } from '@/lib/quota';

const uri = process.env.CREDITS_TEST_MONGODB_URI;
if (!uri || !uri.endsWith('/fluction_credits_test_20260908')) {
  throw new Error('CREDITS_TEST_MONGODB_URI must target the approved isolated test database');
}
const prefix = 'api-slot-test-';
before(async () => { await mongoose.connect(uri); });
after(async () => {
  await User.deleteMany({ username: { $regex: '^' + prefix } });
  await mongoose.disconnect();
});
async function createUser(suffix: string) {
  return User.create({ username: prefix + suffix, password: 'test-only', role: 'user' });
}
test('operation keyed slot claim and completion are idempotent', async () => {
  const user = await createUser('once');
  const id = String(user._id), operation = '00000000-0000-4000-8000-000000000001';
  assert.equal((await tryAcquireSlot(id, 'user', operation)).ok, true);
  assert.equal((await tryAcquireSlot(id, 'user', operation)).ok, true);
  assert.equal((await tryAcquireSlot(id, 'user', '00000000-0000-4000-8000-000000000002')).ok, false);
  await commitUsage(id, operation);
  await commitUsage(id, operation);
  const saved = await User.findById(id).lean<{ totalCount: number; activeGenerationRequestIds: string[] }>();
  assert.equal(saved?.totalCount, 1);
  assert.deepEqual(saved?.activeGenerationRequestIds, []);
});
test('active PRO policy gets two atomic slots while a third is denied', async () => {
  const user = await createUser('pro');
  const id = String(user._id);
  const operations = [
    '00000000-0000-4000-8000-000000000011',
    '00000000-0000-4000-8000-000000000012',
    '00000000-0000-4000-8000-000000000013',
  ];
  const results = await Promise.all(operations.map((operation) => tryAcquireSlot(id, 'pro', operation)));
  assert.equal(results.filter((item) => item.ok).length, 2);
  await Promise.all(operations.map((operation) => releaseSlot(id, operation)));
  const saved = await User.findById(id).lean<{ activeGenerationRequestIds: string[] }>();
  assert.deepEqual(saved?.activeGenerationRequestIds, []);
});
test('releasing one operation cannot consume another operation slot', async () => {
  const user = await createUser('release');
  const id = String(user._id), first = '00000000-0000-4000-8000-000000000021';
  const second = '00000000-0000-4000-8000-000000000022';
  assert.equal((await tryAcquireSlot(id, 'pro', first)).ok, true);
  assert.equal((await tryAcquireSlot(id, 'pro', second)).ok, true);
  await releaseSlot(id, first);
  await releaseSlot(id, first);
  const saved = await User.findById(id).lean<{ activeGenerationRequestIds: string[] }>();
  assert.deepEqual(saved?.activeGenerationRequestIds, [second]);
});

test('successful completion resets an expired daily counter exactly once', async () => {
  const user = await createUser('daily-reset');
  const id = String(user._id), operation = '00000000-0000-4000-8000-000000000031';
  await User.updateOne({ _id: id }, {
    $set: { dailyCount: 7, totalCount: 12, dailyResetAt: new Date(Date.now() - 1000) },
  });
  assert.equal((await tryAcquireSlot(id, 'user', operation)).ok, true);
  const before = Date.now();
  await commitUsage(id, operation);
  await commitUsage(id, operation);
  const saved = await User.findById(id).lean<{
    dailyCount: number; totalCount: number; dailyResetAt: Date; activeGenerationRequestIds: string[];
  }>();
  assert.equal(saved?.dailyCount, 1);
  assert.equal(saved?.totalCount, 13);
  assert.deepEqual(saved?.activeGenerationRequestIds, []);
  assert.ok(new Date(saved!.dailyResetAt).getTime() > before);
  assert.ok(new Date(saved!.dailyResetAt).getTime() <= before + 25 * 60 * 60 * 1000);
});
