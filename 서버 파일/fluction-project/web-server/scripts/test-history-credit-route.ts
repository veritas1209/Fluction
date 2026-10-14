// Isolated route contract test: all model IO is mocked; keys are disposable local fixtures.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { signToken } from '../lib/crypto/jwt';
import Generation from '../models/Generation';
import GenerationRequest from '../models/GenerationRequest';
import CreditOperation from '../models/CreditOperation';
import OriginalGeneration from '../models/OriginalGeneration';
import User from '../models/User';
import WebSession from '../models/WebSession';

test('history routes use verified owner-scoped charge metadata without real database IO', async t => {
  const cwd = process.cwd();
  const scratch = mkdtempSync(join(tmpdir(), 'fluction-history-contract-'));
  process.chdir(scratch);
  try {
    Object.assign(process.env,{NODE_ENV:'test',FLUCTION_EPHEMERAL_TEST_KEYS:'1'});
    t.mock.method(mongoose, 'connect', async () => mongoose);
    (globalThis as unknown as { mongoose: unknown }).mongoose = { conn: mongoose, promise: null };
    t.mock.method(WebSession, 'create', async () => ({}));
    t.mock.method(WebSession, 'exists', async () => ({ _id: 'fixture-session' }));
    t.mock.method(User, 'findById', () => ({ select: () => ({ lean: async () => ({ sessionVersion: 0 }) }) }));
    const token = await signToken({ userId: 'aaaaaaaaaaaaaaaaaaaaaaaa', username: 'history-fixture', sessionVersion: 0 });
    const tokenB = await signToken({ userId: 'bbbbbbbbbbbbbbbbbbbbbbbb', username: 'history-fixture-b', sessionVersion: 0 });
    // connectDB is imported only after installing a safe in-memory connection cache.
    (globalThis as unknown as { mongoose: unknown }).mongoose = { conn: mongoose, promise: null };
    const route = await import('../app/api/history/route');
    const req = (body: unknown, session = token) => new NextRequest('http://localhost/api/history', {
      method: 'POST', headers: { 'Content-Type': 'application/json', cookie: 'session=' + session }, body: JSON.stringify(body),
    });
    const prompt = '🌌'.repeat(1100);
    const requestId = '10000000-0000-4000-8000-000000000001';
    const filters: Record<string, unknown>[] = [];
    const writes: { query: Record<string, unknown>; update: { $setOnInsert: Record<string, unknown> } }[] = [];
    const query = (value: unknown) => {
      const result = { select: () => result, sort: () => result, limit: () => result, lean: async () => value };
      return result;
    };
    t.mock.method(GenerationRequest, 'findOne', (filter: Record<string, unknown>) => {
      filters.push(filter);
      assert.equal(filter.state, 'delivered');
      return query(filter.userId === 'aaaaaaaaaaaaaaaaaaaaaaaa' && filter.operationId === requestId
        ? { promptHash: createHash('sha256').update(prompt).digest('hex'), ratio: '1:1', quality: 'high', steps: 30, resolvedSeed: 777, profile: 'base-dev' }
        : null);
    });
    t.mock.method(Generation, 'findOneAndUpdate', async (filter: Record<string, unknown>, update: { $setOnInsert: Record<string, unknown> }) => { writes.push({ query: filter, update }); return {}; });
    t.mock.method(Generation, 'countDocuments', async () => 1);
    const legacy: Record<string, unknown>[] = [];
    t.mock.method(Generation, 'create', async (record: Record<string, unknown>) => { legacy.push(record); return {}; });

    const thumbnail = 'data:image/png;base64,test-fixture';
    assert.equal((await route.POST(req({ requestId, prompt, thumbnail, credits: 999999, steps: 8, seed: 0, profile: 'turbo' }))).status, 200);
    assert.equal(writes[0].update.$setOnInsert.steps, 30);
    assert.equal(writes[0].update.$setOnInsert.seed, 777);
    assert.equal(writes[0].update.$setOnInsert.profile, 'base-dev');
    assert.equal('credits' in writes[0].update.$setOnInsert, false);
    assert.equal((await route.POST(req({ requestId, prompt, thumbnail }))).status, 200);
    assert.equal(String(writes[0].query._id), String(writes[1].query._id));
    assert.equal((await route.POST(req({ requestId, prompt: 'different', thumbnail }))).status, 400);
    assert.equal((await route.POST(req({ requestId, prompt, thumbnail }, tokenB))).status, 409);
    assert.equal(writes.length, 2);
    assert.equal(filters.at(-1)?.userId, 'bbbbbbbbbbbbbbbbbbbbbbbb');
    assert.equal((await route.POST(req({ prompt: 'legacy', ratio: '1:1', quality: 'medium', steps: 8, seed: 1, thumbnail, credits: 12345 }))).status, 200);
    assert.equal('credits' in legacy[0], false);
    assert.equal('requestId' in legacy[0], false);

    t.mock.method(Generation, 'find', (filter: Record<string, unknown>) => {
      assert.equal(filter.userId, 'aaaaaaaaaaaaaaaaaaaaaaaa');
      return query([{ _id: 'one', requestId, prompt: 'linked' }, { _id: 'old', prompt: 'legacy' }]);
    });
    t.mock.method(OriginalGeneration, 'find', (filter: Record<string, unknown>) => {
      assert.equal(filter.userId, 'aaaaaaaaaaaaaaaaaaaaaaaa');
      assert.ok(filter.expiresAt);
      return query([]);
    });
    t.mock.method(GenerationRequest, 'find', (filter: Record<string, unknown>) => {
      assert.equal(filter.userId, 'aaaaaaaaaaaaaaaaaaaaaaaa');
      assert.deepEqual(filter.deliveryVerifiedAt, { $ne: null });
      return query([{ operationId: requestId }]);
    });
    t.mock.method(CreditOperation, 'find', (filter: Record<string, unknown>) => {
      assert.equal(filter.userId, 'aaaaaaaaaaaaaaaaaaaaaaaa');
      assert.equal(filter.kind, 'generation');
      assert.deepEqual(filter.operationId, { $in: [requestId] });
      return query([{ operationId: requestId, state: 'committed', amount: 200, adminExempt: false }]);
    });
    const response = await route.GET(new NextRequest('http://localhost/api/history', { headers: { cookie: 'session=' + token } }));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const data = await response.json();
    assert.equal(data.items[0].credits, 200);
    assert.equal(data.items[1].credits, null);
    assert.equal(data.items[1].creditStatus, 'unknown');
    assert.equal((await route.GET(new NextRequest('http://localhost/api/history'))).status, 401);
    assert.equal((await route.POST(new NextRequest('http://localhost/api/history', { method: 'POST' }))).status, 401);
  } finally { process.chdir(cwd); t.mock.restoreAll(); }
});
