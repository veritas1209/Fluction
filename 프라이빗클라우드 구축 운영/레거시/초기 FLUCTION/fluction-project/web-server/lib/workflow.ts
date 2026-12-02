// ComfyUI FLUX.2 워크플로우 빌더

export interface BuildWorkflowOptions {
  prompt: string;
  width?: number;
  height?: number;
  steps?: number;
  seed?: number | null;   // null이면 랜덤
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
export const DEFAULT_STEPS = 20;
export const STEPS_MIN = 10;
export const STEPS_MAX = 40;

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
    steps = DEFAULT_STEPS,
    seed,
  } = opts;

  // seed가 null/undefined면 랜덤
  const finalSeed = (seed === null || seed === undefined)
    ? generateSeed()
    : seed;

  return {
    "1": {
      "class_type": "UNETLoader",
      "inputs": { "unet_name": "flux2_dev_fp8mixed.safetensors", "weight_dtype": "fp8_e4m3fn" }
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
      "class_type": "EmptyLatentImage",
      "inputs": { "width": width, "height": height, "batch_size": 1 }
    },
    "6": {
      "class_type": "ModelSamplingFlux",
      "inputs": { "model": ["1", 0], "max_shift": 1.15, "base_shift": 0.5, "width": width, "height": height }
    },
    "7": {
      "class_type": "BasicScheduler",
      "inputs": { "model": ["6", 0], "scheduler": "simple", "steps": steps, "denoise": 1.0 }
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
      "inputs": { "model": ["6", 0], "conditioning": ["4", 0] }
    },
    "11": {
      "class_type": "SamplerCustomAdvanced",
      "inputs": {
        "noise": ["9", 0], "guider": ["10", 0], "sampler": ["8", 0],
        "sigmas": ["7", 0], "latent_image": ["5", 0]
      }
    },
    "12": {
      "class_type": "VAEDecode",
      "inputs": { "samples": ["11", 0], "vae": ["3", 0] }
    },
    "13": {
      "class_type": "SaveImage",
      "inputs": { "filename_prefix": `flux2_${Date.now()}`, "images": ["12", 0] }
    }
  };
}
