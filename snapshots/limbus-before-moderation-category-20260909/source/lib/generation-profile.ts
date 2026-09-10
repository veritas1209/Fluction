export type GenerationProfileId = 'turbo' | 'base-dev';

export interface PublicGenerationProfile {
  id: GenerationProfileId;
  label: string;
  defaultSteps: number;
  minSteps: number;
  maxSteps: number;
  fixedSteps: boolean;
}

export interface GenerationProfile extends PublicGenerationProfile {
  guidance: number;
  lora: {
    filename: string;
    strength: number;
  } | null;
}

export const DEFAULT_GENERATION_PROFILE_ID: GenerationProfileId = 'turbo';

export const GENERATION_PROFILES: Record<GenerationProfileId, GenerationProfile> = {
  turbo: {
    id: 'turbo',
    label: 'FLUX.2-dev Turbo',
    defaultSteps: 8,
    minSteps: 8,
    maxSteps: 8,
    fixedSteps: true,
    guidance: 4.0,
    lora: {
      filename: 'Flux_2-Turbo-LoRA_comfyui.safetensors',
      strength: 1.0,
    },
  },
  'base-dev': {
    id: 'base-dev',
    label: 'FLUX.2-dev',
    defaultSteps: 28,
    minSteps: 10,
    maxSteps: 40,
    fixedSteps: false,
    guidance: 4.0,
    lora: null,
  },
};

export function isGenerationProfileId(value: unknown): value is GenerationProfileId {
  return value === 'turbo' || value === 'base-dev';
}

export function isPublicGenerationProfile(value: unknown): value is PublicGenerationProfile {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<PublicGenerationProfile>;
  return (
    isGenerationProfileId(candidate.id)
    && typeof candidate.label === 'string'
    && Number.isInteger(candidate.defaultSteps)
    && Number.isInteger(candidate.minSteps)
    && Number.isInteger(candidate.maxSteps)
    && typeof candidate.fixedSteps === 'boolean'
  );
}

export function getGenerationProfile(id: GenerationProfileId): GenerationProfile {
  return GENERATION_PROFILES[id];
}

export function toPublicGenerationProfile(profile: GenerationProfile): PublicGenerationProfile {
  const { id, label, defaultSteps, minSteps, maxSteps, fixedSteps } = profile;
  return { id, label, defaultSteps, minSteps, maxSteps, fixedSteps };
}

export function isStepCompatible(profile: PublicGenerationProfile, steps: number): boolean {
  return Number.isInteger(steps) && steps >= profile.minSteps && steps <= profile.maxSteps;
}

export function normalizeStepsForProfile(
  profile: PublicGenerationProfile,
  requestedSteps: number
): number {
  return isStepCompatible(profile, requestedSteps) ? requestedSteps : profile.defaultSteps;
}

export function parseOptionalInteger(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value);
  return value === undefined || value === null ? fallback : Number.NaN;
}

export function generationProfileMismatch(
  activeProfile: PublicGenerationProfile,
  submittedProfile: unknown,
  steps: number
): boolean {
  return (
    (typeof submittedProfile === 'string' && submittedProfile !== activeProfile.id)
    || !isStepCompatible(activeProfile, steps)
  );
}
