// No production DB, signing keys, model service, or prompts are used.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import ModerationPolicy from '../models/ModerationPolicy';
import User from '../models/User';
import WebSession from '../models/WebSession';

test('admin moderation API preserves terms and rejects stale aggregate policies', async t => {
  const cwd = process.cwd();
  process.chdir(mkdtempSync(join(tmpdir(), 'fluction-moderation-contract-')));
  try {
    process.env.MODERATION_URL = 'http://127.0.0.1:1';
    process.env.MODERATION_SHARED_TOKEN = 'fixture-only';
    Object.assign(process.env,{NODE_ENV:'test',FLUCTION_EPHEMERAL_TEST_KEYS:'1'});
    (globalThis as unknown as { mongoose: unknown }).mongoose = { conn: mongoose, promise: null };
    t.mock.method(WebSession, 'create', async () => ({}));
    t.mock.method(WebSession, 'exists', async () => ({ _id: 'fixture-session' }));
    // Import after changing cwd so key paths point only to disposable fixtures.
    const { signToken } = await import('../lib/crypto/jwt');
    const token = await signToken({ userId: 'aaaaaaaaaaaaaaaaaaaaaaaa', username: 'fixture', sessionVersion: 0 });
    const route = await import('../app/api/admin/moderation/route');
    let role = 'admin';
    let writes = 0;
    let stored: Record<string, unknown> = { blockThreshold: 10, modelReviewThreshold: 3 };
    t.mock.method(User, 'findById', () => ({ select: () => ({ lean: async () => ({ role }) }) }));
    t.mock.method(ModerationPolicy, 'findOneAndUpdate', (_query: unknown, update: { $set?: Record<string, unknown> }) => {
      if (update.$set) { writes++; stored = { ...stored, ...update.$set }; }
      return { lean: async () => stored };
    });
    t.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
      assert.equal(String(input), 'http://127.0.0.1:1/healthz');
      return Response.json({ ok: true, model: 'fixture' });
    });
    const req = (method: string, body?: unknown, session = token) => new NextRequest('http://localhost/api/admin/moderation', {
      method, headers: { 'Content-Type': 'application/json', cookie: session ? 'session=' + session : '' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const initial = await route.GET(req('GET'));
    assert.equal(initial.status, 200);
    assert.equal((await initial.json()).sexualBlockThreshold, 15);
    const body = { enabled: true, modelEnabled: true, sexualBlockThreshold: 15, modelReviewThreshold: 3,
      modelTimeoutMs: 5000, terms: [{ term: 'weapon', weight: 5, category: 'violence', enabled: false }] };
    const stale = { ...body, blockThreshold: 10, sexualBlockThreshold: undefined };
    assert.equal((await route.PUT(req('PUT', stale))).status, 409);
    for (const cutoff of [0, 15.5, 1001]) {
      assert.equal((await route.PUT(req('PUT', { ...body, sexualBlockThreshold: cutoff }))).status, 400);
    }
    assert.equal((await route.PUT(req('PUT', { ...body, modelReviewThreshold: 15 }))).status, 400);
    assert.equal(writes, 0);
    const saved = await route.PUT(req('PUT', body));
    assert.equal(saved.status, 200);
    assert.equal(writes, 1);
    assert.equal(stored.sexualBlockThreshold, 15);
    assert.deepEqual(stored.terms, body.terms);
    assert.equal((await saved.json()).sexualBlockThreshold, 15);
    assert.equal((await route.GET(req('GET', undefined, ''))).status, 404);
    role = 'user';
    assert.equal((await route.GET(req('GET'))).status, 404);
    assert.equal((await route.PUT(req('PUT', body))).status, 404);
    assert.equal((await route.POST(req('POST', {}))).status, 404);
    assert.equal(writes, 1);
  } finally { process.chdir(cwd); t.mock.restoreAll(); }
});
