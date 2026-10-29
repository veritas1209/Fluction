import { readFileSync } from 'node:fs';
import type { GenerationEngine } from '@/lib/generation-profile';

// Operator-owned local switch; never accepts a client-provided file or engine.
export function getActiveGenerationEngine(): GenerationEngine {
  let value = process.env.FLUCTION_GENERATION_ENGINE?.trim();
  if (!value) {
    try {
      value = readFileSync('/etc/fluction/generation-engine', 'utf8').trim();
    } catch (error) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error;
      value = 'flux2';
    }
  }
  if (value !== 'flux2' && value !== 'flux3') throw new Error('Unsupported generation engine');
  return value;
}
