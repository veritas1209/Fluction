import assert from 'node:assert/strict';
import test from 'node:test';
import { generationFailureResponse, moderationCategory, moderationFailure, parseModerationFailure, storedGenerationFailure } from './generation-failure';

test('moderation notices distinguish stage, term checks, AI decisions and unavailable services', () => {
  for (const source of ['local', 'local-model']) {
    const failure = moderationFailure({ source, flaggedCategory: 'Sexual Content or Sexual Acts' }, 'expanded');
    const stored = storedGenerationFailure(failure);
    assert.ok(stored.length <= 80);
    assert.deepEqual(parseModerationFailure(stored), failure);
    const result = generationFailureResponse(stored);
    assert.equal(result.code, 'MODERATION_BLOCKED');
    assert.match(result.error, /AI가 생성용으로 구체화한 설명/);
    assert.match(result.error, /선정적인 내용/);
    assert.match(result.error, source === 'local' ? /차단 단어 기준/ : /AI 안전성 검사/);
    assert.match(result.error, /최종 차감된 크레딧은 없습니다/);
  }
  const unavailable = generationFailureResponse(moderationFailure({ moderationUnavailable: true }, 'input'), false);
  assert.equal(unavailable.code, 'MODERATION_UNAVAILABLE');
  assert.match(unavailable.error, /콘텐츠 차단 판정은 아닙니다/);
  assert.doesNotMatch(unavailable.error, /크레딧/);
});

test('old failures are recognized without guessing categories or leaking internal errors', () => {
  const legacy = generationFailureResponse('ValueError: Expanded prompt was rejected by moderation');
  assert.equal(legacy.code, 'MODERATION_BLOCKED');
  assert.match(legacy.error, /구체화한 설명/);
  assert.doesNotMatch(legacy.error, /선정적인/);
  assert.equal(generationFailureResponse('RuntimeError: Expanded-prompt moderation is unavailable').code, 'MODERATION_UNAVAILABLE');
  const result = generationFailureResponse('CUDA error at /private/key token=secret');
  assert.equal(result.code, 'GENERATION_TECHNICAL_FAILURE');
  assert.doesNotMatch(result.error, /CUDA|private|secret/);
});

test('malformed reason metadata is rejected and extra fields are never returned', () => {
  assert.equal(parseModerationFailure({ code: 'MODERATION_BLOCKED', stage: 'expanded', source: 'ai', category: ['sexual'] }), null);
  assert.equal(moderationCategory('__proto__'), 'policy');
  const reason = { code: 'MODERATION_BLOCKED', stage: 'expanded', source: 'ai', category: 'sexual' };
  assert.deepEqual(parseModerationFailure({ ...reason, prompt: 'private original prompt' }), reason);
});
