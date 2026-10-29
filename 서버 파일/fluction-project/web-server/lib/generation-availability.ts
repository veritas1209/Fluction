/** Public copy describes resource allocation, not a specific private workload. */
export const GPU_PAUSED_MESSAGE = '현재 GPU 서버가 다른 작업에 할당되어 이미지 생성을 잠시 이용할 수 없습니다. 다른 작업이 끝나면 다시 이용해 주세요.';

export function pausedGenerationResponse(noSubmission = false) {
  return {
    code: 'AI_PAUSED', error: GPU_PAUSED_MESSAGE, ai_paused: true,
    ...(noSubmission ? { noSubmission: true, terminal: true } : {}),
  };
}
