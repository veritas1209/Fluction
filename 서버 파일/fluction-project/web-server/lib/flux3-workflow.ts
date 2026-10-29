import { getGenerationProfile, isStepCompatible } from '@/lib/generation-profile';
import { BuildWorkflowOptions, generateSeed } from '@/lib/workflow';

export function buildFlux3Job(options: BuildWorkflowOptions & {
  referenceImage?: string; operationId: string; userId: string;
}) {
  const profile = getGenerationProfile(options.profile || 'turbo', 'flux3');
  const steps = options.steps ?? profile.defaultSteps;
  if (!isStepCompatible(profile, steps)) throw new Error('Incompatible FLUX3 steps');
  return {
    __fluction_flux3__: {
      version: 1,
      prompt: options.prompt,
      width: options.width ?? 1280,
      height: options.height ?? 720,
      seed: options.seed == null ? generateSeed() : options.seed,
      profile: profile.id,
      steps,
      reference: options.referenceImage || null,
      operation_id: options.operationId,
      user_id: options.userId,
    },
  };
}
