import assert from 'node:assert/strict';
import test from 'node:test';
import { quoteGenerationCredits } from './credits';
import { getGenerationProfile } from './generation-profile';
import { getActiveGenerationEngine } from './generation-engine-server';
import { resolveGenerationProfile } from './generation-profile-server';
import { buildFlux3Job } from './flux3-workflow';

test('FLUX3 profiles, pricing and FLUX2 rollback retain product semantics', () => {
  const saved = process.env.FLUCTION_GENERATION_ENGINE;
  try {
    for (const engine of ['flux2', 'flux3'] as const) {
      process.env.FLUCTION_GENERATION_ENGINE = engine;
      assert.equal(getActiveGenerationEngine(), engine);
      const steps = engine === 'flux3' ? 16 : 8;
      const fast = resolveGenerationProfile('turbo', steps, { role: 'user', proActive: false });
      assert.equal(fast.profile.engine, engine);
      assert.throws(() => resolveGenerationProfile('turbo', steps === 8 ? 16 : 8, { role: 'user', proActive: false }));
      assert.throws(() => resolveGenerationProfile('base-dev', 28, { role: 'user', proActive: false }));
      resolveGenerationProfile('base-dev', 28, { role: 'user', proActive: true });
      assert.equal(quoteGenerationCredits({ profile: 'turbo', steps, quality: 'medium',
        hasReferenceImage: false, prompt: '짧은 프롬프트' }).totalCredits, 100);
    }
    assert.equal(quoteGenerationCredits({ profile: 'base-dev', steps: 29, quality: 'high',
      hasReferenceImage: true, prompt: '가'.repeat(1000) }).totalCredits, 240);
    const graph = buildFlux3Job({ prompt: '간판', width: 1280, height: 720, seed: 7,
      profile: 'turbo', steps: 16, referenceImage: '__FLUCTION_ASSET_0__',
      operationId: '10000000-0000-4000-8000-000000000001', userId: '64b000000000000000000001' });
    assert.equal(graph.__fluction_flux3__.reference, '__FLUCTION_ASSET_0__');
    assert.equal(graph.__fluction_flux3__.prompt, '간판');
    assert.equal(getGenerationProfile('turbo').defaultSteps, 8);
  } finally {
    if (saved === undefined) delete process.env.FLUCTION_GENERATION_ENGINE;
    else process.env.FLUCTION_GENERATION_ENGINE = saved;
  }
});
