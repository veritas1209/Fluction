// All DB/model calls are fixtures; never sends prompts to a live service.
import assert from 'node:assert/strict';
import test from 'node:test';
import ModerationPolicy from '../models/ModerationPolicy';
import ModerationEvent from '../models/ModerationEvent';
import OperationalAlert from '../models/OperationalAlert';
import { DEFAULT_MODERATION_POLICY, DEFAULT_MODERATION_TERMS } from '../lib/moderation-defaults';

test('category-separated moderation routes and legacy cutoff compatibility', async t => {
  process.env.MODERATION_URL = 'http://127.0.0.1:1';
  process.env.MODERATION_SHARED_TOKEN = 'moderation-fixture-only';
  const moderation = await import('../lib/moderation');
  let stored: Record<string, unknown> = {};
  let modelCalls = 0;
  let reviewPriority = -1;
  let severity: 'safe' | 'controversial' | 'unsafe' = 'safe';
  let offline = false;
  const events: Record<string, unknown>[] = [];
  t.mock.method(ModerationPolicy, 'findOneAndUpdate', () => ({ lean: async () => stored }));
  t.mock.method(ModerationEvent, 'create', async (event: Record<string, unknown>) => { events.push(event); return {}; });
  t.mock.method(OperationalAlert, 'findOneAndUpdate', async () => ({}));
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    assert.equal(String(input), 'http://127.0.0.1:1/moderate');
    modelCalls++;
    reviewPriority = JSON.parse(String(init?.body)).review_priority;
    if (offline) throw new Error('fixture unavailable');
    return Response.json({ severity, decision: severity === 'unsafe' ? 'block' : 'allow', categories: severity === 'unsafe' ? ['Violent'] : [] });
  });
  const reset = (overrides: Record<string, unknown> = {}) => {
    stored = { ...DEFAULT_MODERATION_POLICY, terms: DEFAULT_MODERATION_TERMS, ...overrides };
    moderation.invalidateModerationPolicyCache();
    modelCalls = 0; severity = 'safe'; offline = false;
  };

  // Legacy DB policies retain their terms/toggles, but aggregate 10 is not reused.
  reset();
  delete stored.sexualBlockThreshold;
  stored.blockThreshold = 10;
  assert.equal((await moderation.getModerationPolicy(true)).sexualBlockThreshold, 15);
  let result = await moderation.moderateText('Museum exhibit showing historical weapon and gun designs');
  assert.equal(result.ok, true);
  assert.equal(result.source, 'local-model');
  assert.equal(result.sexualScore, 0);
  assert.equal(result.violenceScore, 10);
  assert.equal(modelCalls, 1);
  assert.equal(reviewPriority, result.localScore);

  reset();
  result = await moderation.moderateText('17세 고등학생과 여학생, 남학생이 어린이 과학 교육 전시를 준비한다');
  assert.equal(result.ok, true);
  assert.equal(result.sexualScore, 0);
  assert.ok(result.localScore >= 15);
  assert.equal(modelCalls, 1);

  reset({ modelReviewThreshold: 100 });
  result = await moderation.moderateText('A weapon displayed in an educational museum');
  assert.equal(result.ok, true);
  assert.equal(result.violenceScore, 5);
  assert.equal(modelCalls, 1, 'any violence hit forces Qwen even below configured review threshold');

  reset({ modelReviewThreshold: 100 });
  result = await moderation.moderateText('A schoolgirl presenting a science project');
  assert.equal(result.ok, true);
  assert.equal(modelCalls, 1, 'minors terms require context, not aggregate blocking');

  reset({ terms: [{ term: 'boundary', weight: 14, category: 'sexual', enabled: true }] });
  result = await moderation.moderateText('boundary');
  assert.equal(result.ok, true);
  assert.equal(result.sexualScore, 14);
  assert.equal(modelCalls, 1);

  reset({ terms: [{ term: 'boundary', weight: 15, category: 'sexual', enabled: true }] });
  result = await moderation.moderateText('boundary');
  assert.equal(result.ok, false);
  assert.equal(result.source, 'local');
  assert.equal(result.flaggedCategory, 'sexual');
  assert.equal(result.sexualScore, 15);
  assert.equal(modelCalls, 0, 'sexual cutoff is inclusive');
  assert.equal(events.at(-1)?.sexualScore, 15);

  reset({ terms: [
    { term: 'boundary', weight: 8, category: 'sexual', enabled: true },
    { term: 'weapon', weight: 20, category: 'violence', enabled: true },
  ] });
  result = await moderation.moderateText('boundary weapon');
  assert.equal(result.sexualScore, 8);
  assert.equal(result.violenceScore, 20);
  assert.equal(result.source, 'local-model');
  assert.equal(result.ok, true);

  reset(); severity = 'unsafe';
  result = await moderation.moderateText('weapon');
  assert.equal(result.ok, false);
  assert.equal(result.source, 'local-model');
  assert.equal(result.modelSeverity, 'unsafe');

  reset(); severity = 'controversial';
  result = await moderation.moderateText('weapon');
  assert.equal(result.ok, true);
  assert.equal(result.modelSeverity, 'controversial');

  reset(); offline = true;
  result = await moderation.moderateText('weapon');
  assert.equal(result.ok, false);
  assert.equal(result.moderationUnavailable, true);

  reset({ modelEnabled: false });
  result = await moderation.moderateText('weapon');
  assert.equal(result.ok, false);
  assert.equal(result.moderationUnavailable, true);
  assert.equal(modelCalls, 0);

  reset();
  result = await moderation.moderateText('A peaceful landscape with gunmetal-colored clouds');
  assert.equal(result.ok, true);
  assert.equal(result.source, 'local-model');
  assert.equal(result.localScore, 0, 'ASCII word boundaries remain intact');
  assert.equal(modelCalls, 1, 'score-zero prompts also require Qwen');
  assert.equal(reviewPriority, 0);
  reset(); offline = true;
  result = await moderation.moderateText('A peaceful landscape');
  assert.equal(result.ok, false);
  assert.equal(result.moderationUnavailable, true, 'zero-score prompts fail closed when Qwen is unavailable');

  reset({ terms: [{ term: 'weapon', weight: 100, category: 'violence', enabled: false }] });
  result = await moderation.moderateText('weapon');
  assert.equal(result.localScore, 0);
  assert.equal(modelCalls, 1);

  reset({ enabled: false });
  assert.equal((await moderation.moderateText('weapon')).ok, true);
  assert.equal(modelCalls, 0);
  reset({ adminBypass: true });
  assert.equal((await moderation.moderateText('weapon', { isAdmin: true })).ok, true);
  assert.equal(modelCalls, 0);
  assert.match(moderation.getBlockedReasonMessage('minors'), /부적절한/);
  t.mock.restoreAll();
});
