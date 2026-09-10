import {
  DEFAULT_GENERATION_PROFILE_ID,
  GenerationProfile,
  getGenerationProfile,
  isGenerationProfileId,
} from '@/lib/generation-profile';

export function getActiveGenerationProfile(): GenerationProfile {
  const configured = (process.env.FLUX2_PROFILE || DEFAULT_GENERATION_PROFILE_ID).trim();
  if (!isGenerationProfileId(configured)) {
    throw new Error('Unsupported FLUX2_PROFILE value');
  }
  return getGenerationProfile(configured);
}
