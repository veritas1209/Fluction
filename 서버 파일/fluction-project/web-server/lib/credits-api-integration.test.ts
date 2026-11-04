import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import mongoose from 'mongoose';
import User from '@/models/User';
import { commitUsage, refundUsage, releaseSlot, tryAcquireSlot } from '@/lib/quota';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NextRequest } from 'next/server';
import { signToken } from '@/lib/crypto/jwt';
import { GET as accountGET } from '@/app/api/auth/me/route';
import { GET as adminUsersGET } from '@/app/api/admin/users/route';
import { GET as adminStatsGET } from '@/app/api/admin/stats/route';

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
  const saved = await User.findById(id).lean<{ dailyCount: number; activeGenerationRequestIds: string[] }>();
  assert.equal(saved?.dailyCount, 1);
  assert.equal(Object.hasOwn(saved!, 'totalCount'), false);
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
    $set: { dailyCount: 7, dailyResetAt: new Date(Date.now() - 1000) },
  });
  assert.equal((await tryAcquireSlot(id, 'user', operation)).ok, true);
  const before = Date.now();
  await commitUsage(id, operation);
  await commitUsage(id, operation);
  const saved = await User.findById(id).lean<{
    dailyCount: number; dailyResetAt: Date; activeGenerationRequestIds: string[];
  }>();
  assert.equal(saved?.dailyCount, 1);
  assert.equal(Object.hasOwn(saved!, 'totalCount'), false);
  assert.deepEqual(saved?.activeGenerationRequestIds, []);
  assert.ok(new Date(saved!.dailyResetAt).getTime() > before);
  assert.ok(new Date(saved!.dailyResetAt).getTime() <= before + 25 * 60 * 60 * 1000);
});

test('account counter retirement removes legacy values, never recreates them and omits them from APIs', async () => {
  const user = await createUser('retired-counter');
  const id = String(user._id);
  assert.equal(Object.hasOwn((await User.collection.findOne({ _id: user._id }))!, 'totalCount'), false);
  await User.collection.updateOne({ _id: user._id }, { $set: { totalCount: 410 } });
  const script = fileURLToPath(new URL('../scripts/remove-lifetime-count.ts', import.meta.url));
  const loader = new URL('../node_modules/tsx/dist/loader.mjs', import.meta.url).href;
  for (let i = 0; i < 2; i++) {
    const migration = spawnSync(process.execPath, ['--import', loader, script, '--apply'], { env: process.env, encoding: 'utf8' });
    assert.equal(migration.status, 0, migration.stderr);
  }
  assert.equal(await User.collection.countDocuments({ totalCount: { $exists: true } }), 0);
  const operation = '00000000-0000-4000-8000-000000000041';
  assert.equal((await tryAcquireSlot(id, 'user', operation)).ok, true);
  await commitUsage(id, operation); await commitUsage(id, operation); await refundUsage(id);
  const saved = await User.collection.findOne({ _id: user._id });
  assert.equal(Object.hasOwn(saved!, 'totalCount'), false);
  assert.equal(saved?.dailyCount, 0);
  const token = await signToken({ userId: id, username: user.username, sessionVersion: 0 });
  const request = (url: string) => new NextRequest(url, { headers: { Cookie: 'session=' + token } });
  const response = await accountGET(request('http://localhost/api/auth/me'));
  assert.equal(response.status, 200); assert.equal(Object.hasOwn(await response.json(), 'totalCount'), false);
  await User.updateOne({ _id: id }, { $set: { role: 'admin' } });
  const list = await adminUsersGET(request('http://localhost/api/admin/users'));
  assert.equal(list.status, 200);
  const users = (await list.json()).users as Record<string, unknown>[];
  assert.ok(users.length > 0); assert.ok(users.every(item => !Object.hasOwn(item, 'totalCount')));
  const stats = await adminStatsGET(request('http://localhost/api/admin/stats'));
  assert.equal(stats.status, 200); assert.equal(Object.hasOwn(await stats.json(), 'totalCount'), false);
});
