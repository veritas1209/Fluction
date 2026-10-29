import {
  DEFAULT_GENERATION_PROFILE_ID,
  GenerationProfile,
  GenerationProfileId,
  getGenerationProfile,
  isGenerationProfileId,
  isStepCompatible,
  PublicGenerationProfile,
  toPublicGenerationProfile,
} from '@/lib/generation-profile';
import { getActiveGenerationEngine } from '@/lib/generation-engine-server';

export interface GenerationEntitlement {
  role: string;
  proActive: boolean;
}

export class GenerationProfileAccessError extends Error {
  constructor(
    readonly code: 'GENERATION_PROFILE_FORBIDDEN' | 'GENERATION_PROFILE_MISMATCH',
    message: string,
    readonly availableProfiles: PublicGenerationProfile[]
  ) {
    super(message);
    this.name = 'GenerationProfileAccessError';
  }
}

export function getActiveGenerationProfile(): GenerationProfile {
  const configured = (process.env.FLUX2_PROFILE || DEFAULT_GENERATION_PROFILE_ID).trim();
  if (!isGenerationProfileId(configured)) {
    throw new Error('Unsupported FLUX2_PROFILE value');
  }
  return getGenerationProfile(configured, getActiveGenerationEngine());
}

export function canUseAdvancedGenerationProfiles(entitlement: GenerationEntitlement): boolean {
  return entitlement.role === 'admin' || entitlement.proActive;
}

export function getAvailableGenerationProfiles(
  entitlement: GenerationEntitlement
): PublicGenerationProfile[] {
  const ids: GenerationProfileId[] = canUseAdvancedGenerationProfiles(entitlement)
    ? ['turbo', 'base-dev']
    : ['turbo'];
  return ids.map((id) => toPublicGenerationProfile(getGenerationProfile(id, getActiveGenerationEngine())));
}

export function resolveGenerationProfile(
  requestedProfile: unknown,
  requestedSteps: unknown,
  entitlement: GenerationEntitlement
): { profile: GenerationProfile; steps: number } {
  const profileId = requestedProfile === undefined || requestedProfile === null || requestedProfile === ''
    ? DEFAULT_GENERATION_PROFILE_ID
    : requestedProfile;
  const availableProfiles = getAvailableGenerationProfiles(entitlement);

  if (!isGenerationProfileId(profileId)) {
    throw new GenerationProfileAccessError(
      'GENERATION_PROFILE_MISMATCH',
      'Unsupported generation profile',
      availableProfiles
    );
  }
  if (profileId === 'base-dev' && !canUseAdvancedGenerationProfiles(entitlement)) {
    throw new GenerationProfileAccessError(
      'GENERATION_PROFILE_FORBIDDEN',
      'This generation profile requires an active PRO membership',
      availableProfiles
    );
  }

  const profile = getGenerationProfile(profileId, getActiveGenerationEngine());
  const steps = requestedSteps === undefined || requestedSteps === null || requestedSteps === ''
    ? profile.defaultSteps
    : typeof requestedSteps === 'string' && /^\d+$/.test(requestedSteps)
      ? Number(requestedSteps)
      : requestedSteps;
  if (typeof steps !== 'number' || !isStepCompatible(profile, steps)) {
    throw new GenerationProfileAccessError(
      'GENERATION_PROFILE_MISMATCH',
      'Generation steps do not match the selected profile',
      availableProfiles
    );
  }
  return { profile, steps };
}
