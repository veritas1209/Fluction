import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  GENERATION_PROFILES,
  generationProfileMismatch,
  normalizeStepsForProfile,
  parseOptionalInteger,
  toPublicGenerationProfile,
} from '../lib/generation-profile';
import {
  GenerationProfileAccessError,
  getActiveGenerationProfile,
  getAvailableGenerationProfiles,
  resolveGenerationProfile,
} from '../lib/generation-profile-server';
import {
  buildFlux2ImageEditWorkflow,
  buildFlux2Workflow,
} from '../lib/workflow';

type WorkflowNode = {
  class_type: string;
  inputs: Record<string, unknown>;
};

type Workflow = Record<string, WorkflowNode>;

function node(workflow: Workflow, id: string): WorkflowNode {
  assert.ok(workflow[id], `missing workflow node ${id}`);
  return workflow[id];
}

test('server profile catalog is filtered by current membership', () => {
  assert.deepEqual(
    getAvailableGenerationProfiles({ role: 'user', proActive: false }).map((item) => item.id),
    ['turbo']
  );
  assert.deepEqual(
    getAvailableGenerationProfiles({ role: 'user', proActive: true }).map((item) => item.id),
    ['turbo', 'base-dev']
  );
  assert.deepEqual(
    getAvailableGenerationProfiles({ role: 'admin', proActive: false }).map((item) => item.id),
    ['turbo', 'base-dev']
  );
});

test('server rejects stale or unauthorized profile selections', () => {
  assert.throws(
    () => resolveGenerationProfile('base-dev', 28, { role: 'user', proActive: false }),
    (error: unknown) => error instanceof GenerationProfileAccessError
      && error.code === 'GENERATION_PROFILE_FORBIDDEN'
  );
  assert.throws(
    () => resolveGenerationProfile('turbo', 28, { role: 'user', proActive: false }),
    (error: unknown) => error instanceof GenerationProfileAccessError
      && error.code === 'GENERATION_PROFILE_MISMATCH'
  );
  assert.equal(
    resolveGenerationProfile('base-dev', undefined, { role: 'user', proActive: true }).steps,
    28
  );
});

test('public profile metadata omits model implementation details', () => {
  const profile = toPublicGenerationProfile(GENERATION_PROFILES.turbo);
  assert.deepEqual(Object.keys(profile).sort(), [
    'defaultSteps', 'engine', 'fixedSteps', 'id', 'label', 'maxSteps', 'minSteps',
  ]);
  assert.equal(profile.defaultSteps, 8);
  assert.equal(profile.fixedSteps, true);
});

test('Turbo text workflow follows fal Comfy graph with existing base precision', () => {
  const workflow = buildFlux2Workflow({
    prompt: '우주를 걷는 우주비행사',
    width: 1280,
    height: 720,
    steps: 8,
    seed: 42,
    profile: 'turbo',
  }) as Workflow;

  assert.deepEqual(node(workflow, '1').inputs, {
    unet_name: 'flux2_dev_fp8mixed.safetensors',
    weight_dtype: 'default',
  });
  assert.equal(node(workflow, '2').inputs.clip_name, 'mistral_3_small_flux2_bf16.safetensors');
  assert.deepEqual(node(workflow, '14').inputs, {
    model: ['1', 0],
    lora_name: 'Flux_2-Turbo-LoRA_comfyui.safetensors',
    strength_model: 1,
  });
  assert.deepEqual(node(workflow, '10').inputs.model, ['14', 0]);
  assert.equal(node(workflow, '5').inputs.guidance, 4);
  assert.deepEqual(node(workflow, '7').inputs, { steps: 8, width: 1280, height: 720 });
  assert.equal(node(workflow, '8').inputs.sampler_name, 'euler');
  assert.deepEqual(node(workflow, '11').inputs.sigmas, ['7', 0]);
  assert.equal(
    Object.values(workflow).some((item) => ['ManualSigmas', 'BasicScheduler', 'ModelSamplingFlux'].includes(item.class_type)),
    false
  );
});

test('Turbo image edit preserves the native reference conditioning path', () => {
  const workflow = buildFlux2ImageEditWorkflow({
    prompt: '배경을 밤하늘로 바꿔줘',
    referenceImage: '__FLUCTION_ASSET_0__',
    width: 1024,
    height: 1024,
    steps: 8,
    seed: 7,
    profile: 'turbo',
  }) as Workflow;

  assert.equal(node(workflow, '4').inputs.image, '__FLUCTION_ASSET_0__');
  assert.deepEqual(node(workflow, '5').inputs.image, ['4', 0]);
  assert.equal(node(workflow, '5').inputs.megapixels, 1);
  assert.equal(node(workflow, '5').inputs.resolution_steps, 1);
  assert.deepEqual(node(workflow, '6').inputs.pixels, ['5', 0]);
  assert.deepEqual(node(workflow, '9').inputs.latent, ['6', 0]);
  assert.deepEqual(node(workflow, '9').inputs.conditioning, ['8', 0]);
  assert.deepEqual(node(workflow, '18').inputs.model, ['1', 0]);
  assert.deepEqual(node(workflow, '14').inputs.model, ['18', 0]);
  assert.deepEqual(node(workflow, '15').inputs.sigmas, ['11', 0]);
  assert.equal(node(workflow, '11').inputs.steps, 8);
});

test('base-dev rollback restores the existing graph and adjustable 28-step default', () => {
  const workflow = buildFlux2Workflow({
    prompt: 'rollback',
    seed: 1,
    profile: 'base-dev',
  }) as Workflow;

  assert.equal(workflow['14'], undefined);
  assert.deepEqual(node(workflow, '10').inputs.model, ['1', 0]);
  assert.equal(node(workflow, '7').inputs.steps, 28);
  assert.equal(node(workflow, '5').inputs.guidance, 4);
  assert.doesNotThrow(() => buildFlux2Workflow({ prompt: 'base', steps: 10, profile: 'base-dev' }));
  assert.doesNotThrow(() => buildFlux2Workflow({ prompt: 'base', steps: 40, profile: 'base-dev' }));

  const editWorkflow = buildFlux2ImageEditWorkflow({
    prompt: 'base edit',
    referenceImage: '__FLUCTION_ASSET_0__',
    seed: 2,
    profile: 'base-dev',
  }) as Workflow;
  assert.equal(editWorkflow['18'], undefined);
  assert.deepEqual(node(editWorkflow, '14').inputs.model, ['1', 0]);
  assert.equal(node(editWorkflow, '11').inputs.steps, 28);
  assert.deepEqual(node(editWorkflow, '9').inputs.latent, ['6', 0]);
});

test('profiles reject incompatible steps instead of silently changing them', () => {
  assert.throws(
    () => buildFlux2Workflow({ prompt: 'bad turbo', steps: 28, profile: 'turbo' }),
    /incompatible/
  );
  assert.throws(
    () => buildFlux2Workflow({ prompt: 'bad base', steps: 8, profile: 'base-dev' }),
    /incompatible/
  );
  assert.equal(generationProfileMismatch(GENERATION_PROFILES.turbo, 'base-dev', 8), true);
  assert.equal(generationProfileMismatch(GENERATION_PROFILES.turbo, 'turbo', 28), true);
  assert.equal(generationProfileMismatch(GENERATION_PROFILES.turbo, 'turbo', 8), false);
  assert.equal(normalizeStepsForProfile(GENERATION_PROFILES.turbo, 28), 8);
  assert.equal(normalizeStepsForProfile(GENERATION_PROFILES['base-dev'], 32), 32);
  assert.equal(Number.isNaN(parseOptionalInteger('abc', 8)), true);
  assert.equal(Number.isNaN(parseOptionalInteger('8.5', 8)), true);
  assert.equal(Number.isNaN(parseOptionalInteger(8.5, 8)), true);
  assert.equal(parseOptionalInteger(undefined, 8), 8);
});

test('generate route checks server entitlement and moderation before credit reservation', () => {
  const route = readFileSync(new URL('../app/api/generate/route.ts', import.meta.url), 'utf8');
  const entitlement = route.indexOf('resolveGenerationProfile(');
  const moderation = route.indexOf('moderateText(input.prompt');
  const reservation = route.indexOf('reserveGenerationCredits(');
  assert.notEqual(entitlement, -1);
  assert.notEqual(moderation, -1);
  assert.notEqual(reservation, -1);
  assert.ok(entitlement < moderation, 'server entitlement must precede moderation');
  assert.ok(moderation < reservation, 'moderation must precede credit reservation');
});

test('server profile resolver defaults to Turbo and makes base rollback explicit', () => {
  const previous = process.env.FLUX2_PROFILE;
  try {
    delete process.env.FLUX2_PROFILE;
    assert.equal(getActiveGenerationProfile().id, 'turbo');
    process.env.FLUX2_PROFILE = 'base-dev';
    assert.equal(getActiveGenerationProfile().id, 'base-dev');
    process.env.FLUX2_PROFILE = 'unexpected-private-value';
    assert.throws(() => getActiveGenerationProfile(), /^Error: Unsupported FLUX2_PROFILE value$/);
  } finally {
    if (previous === undefined) delete process.env.FLUX2_PROFILE;
    else process.env.FLUX2_PROFILE = previous;
  }
});

test('generate route fences LB submission and keeps retries bound to the original intent', () => {
  const route = readFileSync(new URL('../app/api/generate/route.ts', import.meta.url), 'utf8');
  const submitFence = route.indexOf("{ $set: { state: 'submitting', updatedAt: new Date() } }");
  const lbPost = route.indexOf("fetch(LB_URL + '/jobs',");
  assert.notEqual(submitFence, -1);
  assert.notEqual(lbPost, -1);
  assert.ok(submitFence < lbPost, 'durable submitting fence must precede the LB POST');
  assert.match(route, /requestedProfile !== existing\.profile \|\| requestedSteps !== existing\.steps/);
  assert.match(route, /if \(job\.state === 'done'\) return job\.result \|\| \{\}/);
  assert.match(route, /currentReservation\?\.state === 'reserved' && !currentReservation\.jobId/);
  assert.match(route, /await releaseCreditReservation\(input\.requestId\)/);
});
