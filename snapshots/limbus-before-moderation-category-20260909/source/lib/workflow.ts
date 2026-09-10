// ComfyUI FLUX.2 워크플로우 빌더

import {
  DEFAULT_GENERATION_PROFILE_ID,
  GenerationProfileId,
  getGenerationProfile,
  isStepCompatible,
} from '@/lib/generation-profile';

export interface BuildWorkflowOptions {
  prompt: string;
  width?: number;
  height?: number;
  steps?: number;
  seed?: number | null;   // null이면 랜덤
  profile?: GenerationProfileId;
}

export interface BuildImageEditWorkflowOptions extends BuildWorkflowOptions {
  referenceImage: string;
}

// ─── 비율/품질 프리셋 정의 ───
export type Ratio = '1:1' | '16:9' | '9:16' | '4:3' | '3:4';
export type Quality = 'low' | 'medium' | 'high';

interface Dimension {
  width: number;
  height: number;
}

// 비율별 × 품질별 권장 해상도
export const RESOLUTION_PRESETS: Record<Ratio, Record<Quality, Dimension>> = {
  '1:1':  { low: { width: 768,  height: 768  }, medium: { width: 1024, height: 1024 }, high: { width: 1280, height: 1280 } },
  '16:9': { low: { width: 1024, height: 576  }, medium: { width: 1280, height: 720  }, high: { width: 1536, height: 864  } },
  '9:16': { low: { width: 576,  height: 1024 }, medium: { width: 720,  height: 1280 }, high: { width: 864,  height: 1536 } },
  '4:3':  { low: { width: 1024, height: 768  }, medium: { width: 1152, height: 864  }, high: { width: 1408, height: 1056 } },
  '3:4':  { low: { width: 768,  height: 1024 }, medium: { width: 864,  height: 1152 }, high: { width: 1056, height: 1408 } },
};

// 기본값: 16:9 Medium
export const DEFAULT_RATIO: Ratio = '16:9';
export const DEFAULT_QUALITY: Quality = 'medium';
// 클라이언트의 초기 렌더용 값이다. 실제 런타임 값은 /api/generate/config에서 받는다.
const DEFAULT_PROFILE = getGenerationProfile(DEFAULT_GENERATION_PROFILE_ID);
export const DEFAULT_STEPS = DEFAULT_PROFILE.defaultSteps;
export const STEPS_MIN = DEFAULT_PROFILE.minSteps;
export const STEPS_MAX = DEFAULT_PROFILE.maxSteps;

// 비율 → CSS aspect-ratio 문자열
export function ratioToCss(ratio: Ratio): string {
  return ratio.replace(':', ' / ');
}

export function getDimension(ratio: Ratio, quality: Quality): Dimension {
  return RESOLUTION_PRESETS[ratio][quality];
}

export function generateSeed(): number {
  return Math.floor(Math.random() * 1_000_000_000);
}

export function buildFlux2Workflow(opts: BuildWorkflowOptions) {
  const {
    prompt,
    width = 1280,
    height = 720,
    seed,
    profile: profileId = DEFAULT_GENERATION_PROFILE_ID,
  } = opts;
  const profile = getGenerationProfile(profileId);
  const steps = opts.steps ?? profile.defaultSteps;
  if (!isStepCompatible(profile, steps)) {
    throw new Error(`Steps ${steps} are incompatible with generation profile ${profile.id}`);
  }

  // seed가 null/undefined면 랜덤
  const finalSeed = (seed === null || seed === undefined)
    ? generateSeed()
    : seed;

  return {
    "1": {
      "class_type": "UNETLoader",
      // fp8mixed 파일 내부의 혼합정밀도 구성을 보존한다. 강제 FP8 재캐스팅 금지.
      "inputs": { "unet_name": "flux2_dev_fp8mixed.safetensors", "weight_dtype": "default" }
    },
    "2": {
      "class_type": "CLIPLoader",
      "inputs": { "clip_name": "mistral_3_small_flux2_bf16.safetensors", "type": "flux2", "device": "default" }
    },
    "3": {
      "class_type": "VAELoader",
      "inputs": { "vae_name": "flux2-vae.safetensors" }
    },
    "4": {
      "class_type": "CLIPTextEncode",
      "inputs": { "clip": ["2", 0], "text": prompt }
    },
    "5": {
      "class_type": "FluxGuidance",
      "inputs": { "conditioning": ["4", 0], "guidance": profile.guidance }
    },
    "6": {
      "class_type": "EmptyFlux2LatentImage",
      "inputs": { "width": width, "height": height, "batch_size": 1 }
    },
    "7": {
      "class_type": "Flux2Scheduler",
      "inputs": { "steps": steps, "width": width, "height": height }
    },
    "8": {
      "class_type": "KSamplerSelect",
      "inputs": { "sampler_name": "euler" }
    },
    "9": {
      "class_type": "RandomNoise",
      "inputs": { "noise_seed": finalSeed }
    },
    "10": {
      "class_type": "BasicGuider",
      "inputs": { "model": [profile.lora ? "14" : "1", 0], "conditioning": ["5", 0] }
    },
    "11": {
      "class_type": "SamplerCustomAdvanced",
      "inputs": {
        "noise": ["9", 0], "guider": ["10", 0], "sampler": ["8", 0],
        "sigmas": ["7", 0], "latent_image": ["6", 0]
      }
    },
    "12": {
      "class_type": "VAEDecode",
      "inputs": { "samples": ["11", 0], "vae": ["3", 0] }
    },
    "13": {
      "class_type": "SaveImage",
      "inputs": { "filename_prefix": `flux2_${Date.now()}`, "images": ["12", 0] }
    },
    ...(profile.lora ? {
      "14": {
        "class_type": "LoraLoaderModelOnly",
        "inputs": {
          "model": ["1", 0],
          "lora_name": profile.lora.filename,
          "strength_model": profile.lora.strength,
        }
      }
    } : {})
  };
}

/**
 * FLUX.2 네이티브 단일 참조 이미지 편집 워크플로우.
 * 입력 이미지는 초기 latent가 아니라 ReferenceLatent conditioning으로 사용한다.
 */
export function buildFlux2ImageEditWorkflow(opts: BuildImageEditWorkflowOptions) {
  const {
    prompt,
    referenceImage,
    width = 1024,
    height = 1024,
    seed,
    profile: profileId = DEFAULT_GENERATION_PROFILE_ID,
  } = opts;
  const profile = getGenerationProfile(profileId);
  const steps = opts.steps ?? profile.defaultSteps;
  if (!isStepCompatible(profile, steps)) {
    throw new Error(`Steps ${steps} are incompatible with generation profile ${profile.id}`);
  }
  const finalSeed = (seed === null || seed === undefined)
    ? generateSeed()
    : seed;

  return {
    "1": {
      "class_type": "UNETLoader",
      "inputs": { "unet_name": "flux2_dev_fp8mixed.safetensors", "weight_dtype": "default" }
    },
    "2": {
      "class_type": "CLIPLoader",
      "inputs": { "clip_name": "mistral_3_small_flux2_bf16.safetensors", "type": "flux2", "device": "default" }
    },
    "3": {
      "class_type": "VAELoader",
      "inputs": { "vae_name": "flux2-vae.safetensors" }
    },
    "4": {
      "class_type": "LoadImage",
      "inputs": { "image": referenceImage }
    },
    "5": {
      "class_type": "ImageScaleToTotalPixels",
      "inputs": {
        "image": ["4", 0],
        "upscale_method": "area",
        "megapixels": 1.0,
        "resolution_steps": 1
      }
    },
    "6": {
      "class_type": "VAEEncode",
      "inputs": { "pixels": ["5", 0], "vae": ["3", 0] }
    },
    "7": {
      "class_type": "CLIPTextEncode",
      "inputs": { "clip": ["2", 0], "text": prompt }
    },
    "8": {
      "class_type": "FluxGuidance",
      "inputs": { "conditioning": ["7", 0], "guidance": profile.guidance }
    },
    "9": {
      "class_type": "ReferenceLatent",
      "inputs": { "conditioning": ["8", 0], "latent": ["6", 0] }
    },
    "10": {
      "class_type": "EmptyFlux2LatentImage",
      "inputs": { "width": width, "height": height, "batch_size": 1 }
    },
    "11": {
      "class_type": "Flux2Scheduler",
      "inputs": { "steps": steps, "width": width, "height": height }
    },
    "12": {
      "class_type": "KSamplerSelect",
      "inputs": { "sampler_name": "euler" }
    },
    "13": {
      "class_type": "RandomNoise",
      "inputs": { "noise_seed": finalSeed }
    },
    "14": {
      "class_type": "BasicGuider",
      "inputs": { "model": [profile.lora ? "18" : "1", 0], "conditioning": ["9", 0] }
    },
    "15": {
      "class_type": "SamplerCustomAdvanced",
      "inputs": {
        "noise": ["13", 0], "guider": ["14", 0], "sampler": ["12", 0],
        "sigmas": ["11", 0], "latent_image": ["10", 0]
      }
    },
    "16": {
      "class_type": "VAEDecode",
      "inputs": { "samples": ["15", 0], "vae": ["3", 0] }
    },
    "17": {
      "class_type": "SaveImage",
      "inputs": { "filename_prefix": "flux2_edit_" + Date.now(), "images": ["16", 0] }
    },
    ...(profile.lora ? {
      "18": {
        "class_type": "LoraLoaderModelOnly",
        "inputs": {
          "model": ["1", 0],
          "lora_name": profile.lora.filename,
          "strength_model": profile.lora.strength,
        }
      }
    } : {})
  };
}
