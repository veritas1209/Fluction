// Generation UI helpers: never adopt an account-wide job or display an obsolete response.
export class GenerationRequestScope {
  private revision = 0;
  private requestId: string | null = null;
  private owner: string | null = null;

  select(requestId: string, owner: string | null) {
    if (this.requestId !== requestId || this.owner !== owner) {
      this.revision += 1;
      this.requestId = requestId;
      this.owner = owner;
    }
    return { requestId, owner, revision: this.revision };
  }

  invalidate() {
    this.revision += 1;
    this.requestId = null;
    this.owner = null;
  }

  isCurrent(token: { requestId: string; owner: string | null; revision: number }) {
    return token.revision === this.revision && token.requestId === this.requestId && token.owner === this.owner;
  }
}

export function retryAfterMilliseconds(response: Response, now = Date.now()) {
  const value = response.headers.get('retry-after');
  if (value) {
    const seconds = Number(value);
    const duration = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now;
    if (Number.isFinite(duration)) return Math.max(1000, Math.min(duration, 300_000));
  }
  return response.status === 429 ? 30_000 : 5_000;
}

export async function readApiResponse(response: Response) {
  const body = await response.text();
  try {
    const data = JSON.parse(body);
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* Proxies can return HTML, empty bodies or truncated JSON. Never expose that body. */ }
  return {
    code: response.ok ? 'INVALID_RESPONSE' : 'HTTP_ERROR',
    error: response.status === 429
      ? '요청이 많아 잠시 제한되었습니다. 잠시 후 다시 시도해주세요.'
      : response.status >= 500
        ? '서버에 일시적인 문제가 있습니다. 같은 작업 상태를 다시 확인해주세요.'
        : '서버 응답을 확인할 수 없습니다. 다시 시도해주세요.',
    // A gateway 429 rejects the POST before it reaches the generation service.
    noSubmission: response.status === 429,
  };
}
