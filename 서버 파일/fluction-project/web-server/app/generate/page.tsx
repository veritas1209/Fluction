'use client';

import { useState, useRef, useEffect, useCallback, Suspense, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import Navbar from '@/components/Navbar';
import GenerationVeilBackground from '@/components/GenerationVeilBackground';
import GridSpotlight from '@/components/GridSpotlight';
import './liquid-glass.css';
import GenerationPanel, { GenParams } from '@/components/GenerationPanel';
import ImageLightbox from '@/components/ImageLightbox';
import {
  ratioToCss,
  DEFAULT_RATIO,
  DEFAULT_QUALITY,
  DEFAULT_STEPS,
  Quality,
  Ratio,
} from '@/lib/workflow';
import {
  PublicGenerationProfile,
  isPublicGenerationProfile,
  normalizeStepsForProfile,
} from '@/lib/generation-profile';
import type { CreditAccountView, CreditQuote } from '@/lib/credits';
import { GenerationRequestScope, readApiResponse, retryAfterMilliseconds } from '@/lib/generation-client';
import { GPU_PAUSED_MESSAGE } from '@/lib/generation-availability';
import { useGenerationLayout } from '@/lib/use-generation-layout';

const VALID_RATIOS: Ratio[] = ['1:1', '16:9', '9:16', '4:3', '3:4'];
const VALID_QUALITIES: Quality[] = ['low', 'medium', 'high'];
const MAX_REFERENCE_BYTES = 15 * 1024 * 1024;
const MAX_PROMPT_CODE_POINTS = 2_000;
const PENDING_GENERATION_KEY = 'fluction:pending-generation:v1';

interface QuoteState {
  quote: CreditQuote;
  payableCredits: number;
  nominalCredits: number;
  account: CreditAccountView;
  signature: string;
}

interface GenerationIntent {
  requestId: string;
  prompt: string;
  ratio: Ratio;
  quality: Quality;
  profile: PublicGenerationProfile['id'];
  steps: number;
  seed: number;
  referenceFile: File | null;
}

interface PendingGenerationRecord {
  requestId: string;
  ownerUserId: string;
  prompt?: string;
}

export default function GeneratePage() {
  return (
    <Suspense fallback={null}>
      <GenerateInner />
    </Suspense>
  );
}

function GenerateInner() {
  const searchParams = useSearchParams();

  const [promptText, setPromptText] = useState('');
  const [generating, setGenerating] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [buttonSuccess, setButtonSuccess] = useState(false);
  useEffect(() => {
    if (!images.length) { setButtonSuccess(false); return; }
    setButtonSuccess(true);
    const timer = window.setTimeout(() => setButtonSuccess(false), 1500);
    return () => window.clearTimeout(timer);
  }, [images]);
  const [error, setError] = useState('');
  const [panelOpen, setPanelOpen] = useState(false);
  const [referenceFile, setReferenceFile] = useState<File | null>(null);
  const [referencePreview, setReferencePreview] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [generationProfiles, setGenerationProfiles] = useState<PublicGenerationProfile[]>([]);
  const [account, setAccount] = useState<CreditAccountView | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState('');
  const [quoteState, setQuoteState] = useState<QuoteState | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const [quoteRefreshNonce, setQuoteRefreshNonce] = useState(0);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [authResolved, setAuthResolved] = useState(false);
  const [retryIntent, setRetryIntent] = useState<GenerationIntent | null>(null);
  const [recoveryRequestId, setRecoveryRequestId] = useState<string | null>(null);
  const [refundNotice, setRefundNotice] = useState('');
  const [queueWait, setQueueWait] = useState<number | null>(null);
  const [aiPaused, setAiPaused] = useState(false);
  const recoveryBusy = useRef(false);
  const recoveredIds = useRef(new Set<string>());
  const requestScope = useRef(new GenerationRequestScope());
  const executionBusy = useRef(false);
  const retryNotBefore = useRef(0);
  const runtimeRef = useRef({ generating, recoveryRequestId, authUserId, aiPaused });
  runtimeRef.current = { generating, recoveryRequestId, authUserId, aiPaused };

  const [params, setParams] = useState<GenParams>({
    ratio: DEFAULT_RATIO,
    quality: DEFAULT_QUALITY,
    profile: 'turbo',
    steps: DEFAULT_STEPS,
    seed: '',
  });

  const [displayRatio, setDisplayRatio] = useState(params.ratio);
  const { workspaceRef, composerRef, announcementsRef, noticesRef } = useGenerationLayout();

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const profileRequestRef = useRef(0);
  const quoteRequestRef = useRef(0);

  const loadGenerationProfile = useCallback(async () => {
    const requestId = profileRequestRef.current + 1;
    profileRequestRef.current = requestId;
    setProfileLoading(true);
    setProfileError('');
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const [response, accountResponse] = await Promise.all([
        fetch('/api/generate/config', {
          cache: 'no-store',
          credentials: 'include',
          signal: controller.signal,
        }),
        fetch('/api/auth/me', {
          cache: 'no-store',
          credentials: 'include',
          signal: controller.signal,
        }),
      ]);
      const data = await readApiResponse(response);
      const accountData = accountResponse.ok ? await readApiResponse(accountResponse) : null;
      if (!response.ok || !isPublicGenerationProfile(data.profile)) {
        throw new Error('invalid generation profile response');
      }
      if (profileRequestRef.current !== requestId) return;
      if (typeof data.ai_paused === 'boolean') setAiPaused(data.ai_paused);
      setAuthUserId(typeof accountData?.userId === 'string' ? accountData.userId : null);
      setAuthResolved(true);
      const listed = Array.isArray(data.profiles)
        ? data.profiles.filter((item: unknown): item is PublicGenerationProfile => isPublicGenerationProfile(item))
        : Array.isArray(data.generationProfiles)
          ? data.generationProfiles.filter((item: unknown): item is PublicGenerationProfile => isPublicGenerationProfile(item))
          : Array.isArray(data.availableProfiles)
            ? data.availableProfiles.filter((item: unknown): item is PublicGenerationProfile => isPublicGenerationProfile(item))
            : [];
      const profiles: PublicGenerationProfile[] = listed.length > 0 ? listed : [data.profile];
      setGenerationProfiles(profiles);
      const nextAccount = isCreditAccountView(data.account)
        ? data.account
        : isCreditAccountView(accountData?.account)
          ? accountData.account
          : null;
      setAccount(nextAccount);
      setParams((prev) => {
        const nextProfileId = prev.profile === 'base-dev' && !nextAccount?.canUseAdvanced
          ? 'turbo'
          : profiles.some((item) => item.id === prev.profile)
            ? prev.profile
            : data.profile.id;
        const nextProfile = profiles.find((item) => item.id === nextProfileId) ?? data.profile;
        return {
          ...prev,
          profile: nextProfileId,
          steps: normalizeStepsForProfile(nextProfile, prev.steps),
        };
      });
    } catch {
      if (profileRequestRef.current !== requestId) return;
      setAuthUserId(null);
      setAuthResolved(true);
      setGenerationProfiles([]);
      setProfileError('생성 모델 설정을 불러오지 못했습니다');
    } finally {
      window.clearTimeout(timeout);
      if (profileRequestRef.current === requestId) setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGenerationProfile();
    return () => {
      profileRequestRef.current += 1;
    };
  }, [loadGenerationProfile]);

  const quoteSignature = makeQuoteSignature({
    prompt: promptText,
    quality: params.quality,
    profile: params.profile,
    steps: params.steps,
    hasReferenceImage: Boolean(referenceFile),
  });

  useEffect(() => {
    const trimmedPrompt = promptText.trim();
    const promptCodePoints = Array.from(trimmedPrompt).length;
    if (!trimmedPrompt || generationProfiles.length === 0 || promptCodePoints > MAX_PROMPT_CODE_POINTS) {
      setQuoteState(null);
      setQuoteLoading(false);
      setQuoteError(promptCodePoints > MAX_PROMPT_CODE_POINTS ? '프롬프트는 공백 제외 2,000자까지 입력할 수 있습니다' : '');
      return;
    }

    const requestId = quoteRequestRef.current + 1;
    quoteRequestRef.current = requestId;
    setQuoteState(null);
    setQuoteLoading(true);
    setQuoteError('');

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch('/api/generate/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          signal: controller.signal,
          body: JSON.stringify({
            prompt: trimmedPrompt,
            quality: params.quality,
            profile: params.profile,
            steps: params.steps,
            hasReferenceImage: Boolean(referenceFile),
          }),
        });
        const data = await readApiResponse(response);
        if (quoteRequestRef.current !== requestId) return;
        if (!response.ok || !isQuoteResponse(data)) {
          setQuoteError(data?.error || '크레딧 견적을 불러오지 못했습니다');
          return;
        }
        setQuoteState({
          quote: data.quote,
          payableCredits: data.payableCredits,
          nominalCredits: data.nominalCredits,
          account: data.account,
          signature: quoteSignature,
        });
        setAccount(data.account);
      } catch (quoteFailure) {
        if (quoteRequestRef.current !== requestId) return;
        if ((quoteFailure as Error).name !== 'AbortError') {
          setQuoteError('크레딧 견적 연결을 확인해주세요');
        }
      } finally {
        if (quoteRequestRef.current === requestId) setQuoteLoading(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [generationProfiles.length, params.profile, params.quality, params.steps, promptText, quoteRefreshNonce, quoteSignature, referenceFile]);

  useEffect(() => {
    if (!authResolved) return;
    requestScope.current.invalidate();
    setGenerating(false);
    setRecoveryRequestId(null);
    setRetryIntent(null);
    try {
      const saved = window.sessionStorage.getItem(PENDING_GENERATION_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved) as Partial<PendingGenerationRecord>;
      if (
        typeof parsed.requestId === 'string'
        && typeof parsed.ownerUserId === 'string'
        && parsed.ownerUserId === authUserId
      ) {
        requestScope.current.select(parsed.requestId, authUserId);
        setRecoveryRequestId(parsed.requestId);
        setError('페이지 새로고침 전에 진행 중이던 작업이 있습니다. 서버에서 같은 작업 상태를 복구할 수 있습니다.');
      } else {
        clearPendingGeneration();
        setRetryIntent(null);
        setRecoveryRequestId(null);
      }
    } catch {
      window.sessionStorage.removeItem(PENDING_GENERATION_KEY);
    }
  }, [authResolved, authUserId]);

  // URL 파라미터로 폼 자동 채움 (히스토리 → 재생성)
  useEffect(() => {
    const p = searchParams.get('prompt');
    const r = searchParams.get('ratio');
    const q = searchParams.get('quality');
    const gp = searchParams.get('profile');
    const st = searchParams.get('steps');
    const sd = searchParams.get('seed');

    if (p) setPromptText(p);

    setParams((prev) => ({
      ratio: VALID_RATIOS.includes(r as Ratio) ? r as Ratio : prev.ratio,
      quality: VALID_QUALITIES.includes(q as Quality) ? q as Quality : prev.quality,
      profile: gp === 'base-dev' || gp === 'turbo' ? gp : prev.profile,
      steps: st && !isNaN(parseInt(st)) ? parseInt(st) : prev.steps,
      seed: sd && !isNaN(parseInt(sd)) ? sd : prev.seed,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // blob URL cleanup
  useEffect(() => {
    return () => {
      images.forEach((url) => {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url);
      });
    };
  }, [images]);

  useEffect(() => {
    return () => {
      if (referencePreview) URL.revokeObjectURL(referencePreview);
    };
  }, [referencePreview]);

  const selectReferenceImage = (file: File | null) => {
    if (!file || generating) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('JPEG, PNG, WebP 이미지만 첨부할 수 있습니다');
      return;
    }
    if (file.size > MAX_REFERENCE_BYTES) {
      setError('첨부 이미지는 15MB 이하만 사용할 수 있습니다');
      return;
    }
    setError('');
    setReferenceFile(file);
    setReferencePreview(URL.createObjectURL(file));
  };

  const removeReferenceImage = () => {
    if (generating) return;
    setReferenceFile(null);
    setReferencePreview('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    selectReferenceImage(event.dataTransfer.files?.[0] ?? null);
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    if (generating) return;
    const imageItem = Array.from(event.clipboardData.items).find(
      (item) => item.kind === 'file' && item.type.startsWith('image/')
    );
    const imageFile = imageItem?.getAsFile() ?? null;
    if (!imageFile) return;
    event.preventDefault();
    selectReferenceImage(imageFile);
  };

  const toBlobUrls = async (urls: string[]): Promise<{ blobUrls: string[]; blobs: Blob[] }> => {
    const results = await Promise.all(
      urls.map(async (url) => {
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            const res = await fetch(url, {
              credentials: 'include',
              cache: 'no-store',
            });
            if (res.ok) {
              const blob = await res.blob();
              if (blob.size > 0) {
                return { blobUrl: URL.createObjectURL(blob), blob };
              }
            }
          } catch {
            // 짧은 네트워크 단절이나 모바일 메모리 압박은 재시도 후 처리한다.
          }
          if (attempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
          }
        }
        return null;
      })
    );
    const valid = results.filter((r): r is { blobUrl: string; blob: Blob } => r !== null);
    return {
      blobUrls: valid.map((v) => v.blobUrl),
      blobs: valid.map((v) => v.blob),
    };
  };

  // 썸네일 생성 (Canvas로 200x200 다운스케일 → base64 PNG)
  const makeThumbnail = (blob: Blob): Promise<string> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(blob);
      img.onload = () => {
        try {
          const maxSize = 200;
          let w = img.width;
          let h = img.height;
          if (w > h) {
            h = Math.round((h / w) * maxSize);
            w = maxSize;
          } else {
            w = Math.round((w / h) * maxSize);
            h = maxSize;
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            URL.revokeObjectURL(url);
            return reject('canvas context fail');
          }
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/png');
          URL.revokeObjectURL(url);
          resolve(dataUrl);
        } catch (e) {
          URL.revokeObjectURL(url);
          reject(e);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject('image load fail');
      };
      img.src = url;
    });
  };

  // 히스토리에 저장 (실패해도 사용자 흐름 방해 X)
  const saveToHistory = async (blob: Blob, intent: GenerationIntent, generation: Record<string, unknown> | undefined) => {
    try {
      const thumbnail = await makeThumbnail(blob);
      await fetch('/api/history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: intent.requestId,
          prompt: intent.prompt,
          ratio: intent.ratio,
          quality: intent.quality,
          profile: typeof generation?.profile === 'string' ? generation.profile : intent.profile,
          steps: Number.isInteger(generation?.steps) ? generation?.steps : intent.steps,
          seed: intent.seed,
          thumbnail,
        }),
      });
    } catch (e) {
      console.error('[history save]', e);
    }
  };

  const recoverGeneration = async (requestId: string, poll = false) => {
    if (recoveryBusy.current || Date.now() < retryNotBefore.current) return;
    const owner = authUserId;
    const token = requestScope.current.select(requestId, owner);
    const isCurrent = () => requestScope.current.isCurrent(token) && runtimeRef.current.authUserId === owner;
    recoveryBusy.current = true;
    if (!runtimeRef.current.aiPaused) setGenerating(true);
    setRecoveryRequestId(requestId);
    setError('');
    setRefundNotice(runtimeRef.current.aiPaused ? '' : '서버에서 생성 상태를 확인하고 있습니다. 다른 앱을 사용해도 작업은 계속됩니다.');
    const attempts = poll ? 8 : 1;
    try {
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        if (document.hidden || !isCurrent()) return;
        let response: Response;
        try {
          response = await fetch(`/api/generate?requestId=${encodeURIComponent(requestId)}`, {
            cache: 'no-store',
            credentials: 'include',
            signal: AbortSignal.timeout(20_000),
          });
        } catch {
          if (!isCurrent()) return;
          if (attempt + 1 < attempts) {
            await new Promise((resolve) => window.setTimeout(resolve, 1_500));
            continue;
          }
          setError('작업 상태 서버에 연결하지 못했습니다. 같은 작업 ID를 보존했습니다.');
          return;
        }
        const data = await readApiResponse(response);
        if (!isCurrent()) return;
        if (response.status === 429) {
          retryNotBefore.current = Date.now() + retryAfterMilliseconds(response);
          setError(data.error || '상태 조회가 잠시 제한되었습니다. 같은 작업을 잠시 후 다시 확인합니다.');
          return;
        }
        if (isCreditAccountView(data.account)) {
          setAccount(data.account);
          setQuoteRefreshNonce((value) => value + 1);
          window.dispatchEvent(new Event('user:refresh'));
        }
        if (data.code === 'AI_PAUSED') {
          setAiPaused(true);
          setError('');
          setRefundNotice('');
          if (data.terminal === true) {
            recoveredIds.current.add(requestId);
            clearPendingGeneration();
            setRetryIntent(null);
            setRecoveryRequestId(null);
          }
          return;
        }
        if (response.ok && Array.isArray(data.images) && data.images.length > 0) {
          const { blobUrls, blobs } = await toBlobUrls(data.images);
          if (!isCurrent()) {
            blobUrls.forEach(url => URL.revokeObjectURL(url));
            return;
          }
          if (blobUrls.length > 0) {
            if (blobs[0]) {
              try {
                const pending = JSON.parse(window.sessionStorage.getItem(PENDING_GENERATION_KEY) || 'null') as PendingGenerationRecord | null;
                if (pending?.requestId === requestId && pending.ownerUserId === authUserId && typeof pending.prompt === 'string') {
                  const thumbnail = await makeThumbnail(blobs[0]);
                  await fetch('/api/history', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ requestId, prompt: pending.prompt, thumbnail }),
                  });
                }
              } catch (historyError) { console.error('[history recovery save]', historyError); }
            }
            if (!isCurrent()) {
              blobUrls.forEach(url => URL.revokeObjectURL(url));
              return;
            }
            setImages(previous => { previous.forEach(url => { if (url.startsWith('blob:')) URL.revokeObjectURL(url); }); return blobUrls; });
            recoveredIds.current.add(requestId);
            setError('');
            setRefundNotice(data.expiresAt ? `생성 완료 · ${new Date(data.expiresAt).toLocaleDateString('ko-KR')}까지 원본을 보관합니다. 내 기록에서 다운로드할 수 있어요.` : '기존 작업 결과를 서버에서 복구했습니다.');
            clearPendingGeneration();
            setRetryIntent(null);
            setRecoveryRequestId(null);
            return;
          }
          if (data.terminal === true && data.resultState === 'delivered') {
            setError('완료된 이미지 파일을 불러오지 못했습니다. 같은 작업 ID를 보존했으니 다시 연결하거나 환불 상태를 확인해주세요.');
            setRefundNotice('서버에는 완료 결과가 남아 있습니다. 새 생성으로 바꾸지 말고 같은 작업에 다시 연결해주세요.');
            return;
          }
        }
        if ((response.ok || response.status === 410) && data.terminal === true) {
          recoveredIds.current.add(requestId);
          setError(response.status === 410 || data.code === 'RESULT_EXPIRED'
            ? '기존 작업 결과의 보관 기간이 끝났습니다. 크레딧 상태를 확인한 뒤 새 작업을 시작해주세요.'
            : data.error || '이미지 생성이 완료되지 않아 크레딧 차감이 취소됐습니다. 새 작업을 시작할 수 있습니다.');
          setRefundNotice('');
          clearPendingGeneration();
          setRetryIntent(null);
          setRecoveryRequestId(null);
          return;
        }
        if (response.ok && data.needsRequestReplay) {
          setError(retryIntent
            ? '서버가 같은 작업 ID의 요청 재전송을 기다리고 있습니다.'
            : '서버가 원본 요청 재전송을 기다립니다. 참조 이미지 작업은 원본 파일을 다시 첨부해야 합니다.');
          return;
        }
        if (!response.ok && response.status !== 503) {
          setError(data.error || '작업 상태를 확인할 수 없습니다. 같은 작업 ID는 보존됩니다.');
          return;
        }
        if (attempt + 1 < attempts) {
          setRefundNotice(data.jobState === 'queued' ? '순서를 기다리고 있습니다. 화면을 떠나도 작업은 유지됩니다.' : '이미지를 만들고 있습니다. 화면을 떠나도 작업은 유지됩니다.');
          await new Promise((resolve) => window.setTimeout(resolve, 1_500));
        }
      }
      setRefundNotice('작업이 계속 진행 중입니다. 자동으로 상태를 다시 확인합니다.');
    } catch {
      if (isCurrent()) setError('작업 상태를 확인하지 못했습니다. 같은 작업 ID는 보존됩니다.');
    } finally {
      recoveryBusy.current = false;
      if (isCurrent()) setGenerating(false);
    }
  };

  const executeGeneration = async (intent: GenerationIntent) => {
    if (generating || executionBusy.current || runtimeRef.current.aiPaused) return;
    executionBusy.current = true;
    const owner = authUserId;
    const token = requestScope.current.select(intent.requestId, owner);
    const isCurrent = () => requestScope.current.isCurrent(token) && runtimeRef.current.authUserId === owner;
    setError('');
    setRefundNotice('');
    setGenerating(true);

    images.forEach((url) => {
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    });
    setImages([]);
    setDisplayRatio(intent.ratio);

    persistPendingGeneration(intent, authUserId);

    let keepForRetry = false;
    try {
      const requestFields = {
        requestId: intent.requestId,
        prompt: intent.prompt,
        ratio: intent.ratio,
        quality: intent.quality,
        steps: intent.steps,
        seed: intent.seed,
        profile: intent.profile,
      };
      let body: BodyInit;
      const headers: HeadersInit = { Prefer: 'respond-async' };
      if (intent.referenceFile) {
        const form = new FormData();
        Object.entries(requestFields).forEach(([key, value]) => form.append(key, String(value)));
        form.append('referenceImage', intent.referenceFile, intent.referenceFile.name);
        body = form;
      } else {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(requestFields);
      }

      const res = await fetch('/api/generate', { method: 'POST', headers, body, credentials: 'include' });
      const data = await readApiResponse(res);
      if (!isCurrent()) return;
      if (data.code === 'INVALID_RESPONSE') {
        keepForRetry = true;
        setRecoveryRequestId(intent.requestId);
        setRetryIntent(intent);
        setError('서버 응답을 확인하지 못했습니다. 같은 작업 ID로 상태를 다시 확인합니다.');
        return;
      }
      window.dispatchEvent(new Event('user:refresh'));
      setQuoteRefreshNonce((value) => value + 1);
      if (isCreditAccountView(data.account)) setAccount(data.account);
      if (typeof data.job_id === 'string') persistPendingGeneration(intent, authUserId);
      if (data.code === 'AI_PAUSED') {
        setAiPaused(true);
        keepForRetry = data.terminal !== true && data.noSubmission !== true;
        if (keepForRetry) { setRecoveryRequestId(intent.requestId); setRetryIntent(intent); }
        setError('');
        setRefundNotice('');
        return;
      }

      if (res.status === 202 && data.pending && data.requestId === intent.requestId) {
        keepForRetry = true;
        persistPendingGeneration(intent, authUserId);
        setRecoveryRequestId(intent.requestId);
        setRetryIntent(intent);
        await recoverGeneration(intent.requestId, true);
        return;
      }

      if (data.code === 'MODERATION_BLOCKED') {
        setError(data.error || '안전성 검사에서 허용되지 않는 내용으로 판단되어 생성이 차단됐습니다. 설명을 수정해 주세요.');
        setRefundNotice('');
        setRecoveryRequestId(null);
        return;
      }
      if (data.code === 'MODERATION_UNAVAILABLE') {
        keepForRetry = data.terminal !== true && data.noSubmission !== true;
        if (keepForRetry) {
          setRecoveryRequestId(intent.requestId);
          setRetryIntent(intent);
        }
        setError(data.error || '안전성 검사 서비스를 이용할 수 없습니다. 콘텐츠 차단 판정은 아니니 잠시 후 다시 시도해 주세요.');
        setRefundNotice('');
        return;
      }
      if (res.status === 400 && data.code === 'GENERATION_PROFILE_MISMATCH') {
        void loadGenerationProfile();
        setError(data.error || '생성 모델 설정이 변경되었습니다. 설정을 갱신한 뒤 다시 시도해주세요');
        return;
      }
      if (res.status === 402 || data.code === 'INSUFFICIENT_CREDITS') {
        setError(data.error || '사용 가능한 크레딧이 부족합니다. 견적과 잔액을 확인해주세요.');
        return;
      }
      if (res.status === 403 && data.code === 'PRO_REQUIRED') {
        setError(data.error || '이 모델은 활성 PRO 멤버십이 필요합니다.');
        return;
      }
      if (res.status === 429) {
        // Application limits may refer to an already submitted intent; proxy rejection does not.
        keepForRetry = data.pending === true;
        if (keepForRetry) { setRecoveryRequestId(intent.requestId); setRetryIntent(intent); }
        retryNotBefore.current = Date.now() + retryAfterMilliseconds(res);
        setError(data.error || '요청이 많아 잠시 제한되었습니다. 잠시 후 다시 시도해주세요.');
        return;
      }
      if (res.status === 502 && data.code === 'GENERATION_TECHNICAL_FAILURE') {
        setError(data.error || '기술적 실패가 확인됐습니다. 예약 크레딧은 환불 처리되며 새 작업을 시작할 수 있습니다.');
        setRecoveryRequestId(null);
        return;
      }
      if (!res.ok) {
        keepForRetry = res.status >= 500 && data.code !== 'STORAGE_FULL' && data.noSubmission !== true;
        if (keepForRetry) {
          setRecoveryRequestId(intent.requestId);
          setRetryIntent(intent);
        }
        setError(data.detail || data.error || '이미지 생성에 실패했습니다');
        return;
      }

      if (data.images && Array.isArray(data.images)) {
        const { blobUrls, blobs } = await toBlobUrls(data.images);
        if (!isCurrent()) { blobUrls.forEach(url => URL.revokeObjectURL(url)); return; }
        if (blobUrls.length === 0) {
          if (typeof data.job_id === 'string') {
            try {
              const refundResponse = await fetch('/api/generate/refund', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ jobId: data.job_id, requestId: intent.requestId }),
                credentials: 'include',
                keepalive: true,
              });
              const refundData = await readApiResponse(refundResponse);
              if (!isCurrent()) return;
              if (isCreditAccountView(refundData.account)) {
                setAccount(refundData.account);
                setQuoteRefreshNonce((value) => value + 1);
              }
              if (refundResponse.ok && refundData.refunded) {
                setRefundNotice('이미지 상태를 서버에서 확인했고 크레딧 환불이 완료되었습니다.');
              } else if (refundResponse.status === 503) {
                keepForRetry = true;
                setRecoveryRequestId(intent.requestId);
                setRefundNotice('환불 검증 서버에 연결하지 못했습니다. 같은 작업 ID로 다시 확인해주세요.');
              } else {
                keepForRetry = true;
                setRecoveryRequestId(intent.requestId);
                setRefundNotice(refundData.error || '서버 확인 결과 자동 환불 대상이 아닙니다.');
              }
              window.dispatchEvent(new Event('user:refresh'));
            } catch {
              keepForRetry = true;
              setRecoveryRequestId(intent.requestId);
              setRefundNotice('환불 상태를 확인하지 못했습니다. 작업 ID는 보존되었습니다.');
            }
          }
          setError('이미지를 불러올 수 없습니다');
        } else {
          setImages(blobUrls);
          if (blobs[0]) saveToHistory(blobs[0], intent, data.generation);
        }
      } else {
        setError(data.detail || data.error || '이미지 생성에 실패했습니다');
      }
    } catch {
      if (!isCurrent()) return;
      keepForRetry = true;
      setRecoveryRequestId(intent.requestId);
      setRetryIntent(intent);
      setError('이미지 생성 중 연결이 끊겼습니다. 같은 작업 ID로 안전하게 다시 시도할 수 있습니다.');
    } finally {
      executionBusy.current = false;
      if (isCurrent()) {
        // Recovery may have completed inside this POST. Do not resurrect its pending state.
        if (!keepForRetry || recoveredIds.current.has(intent.requestId)) {
          clearPendingGeneration();
          setRetryIntent(null);
          setRecoveryRequestId(null);
        }
        setGenerating(false);
      }
    }
  };

  const handleGenerate = () => {
    const prompt = promptText.trim();
    if (!prompt || generating || aiPaused || recoveryRequestId || recoveryBusy.current || Array.from(prompt).length > MAX_PROMPT_CODE_POINTS) return;
    if (!quoteState || quoteState.signature !== quoteSignature || quoteLoading) {
      setError('최신 서버 견적을 확인한 뒤 생성할 수 있습니다.');
      return;
    }
    if (!quoteState.account.isAdmin && quoteState.payableCredits > quoteState.account.balances.available) {
      setError('사용 가능한 크레딧이 부족합니다.');
      return;
    }
    void executeGeneration({
      requestId: createRequestId(),
      prompt,
      ratio: params.ratio,
      quality: params.quality,
      profile: params.profile,
      steps: params.steps,
      seed: params.seed === '' ? Math.floor(Math.random() * 0x7fffffff) : parseInt(params.seed),
      referenceFile,
    });
  };

  const handleKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleGenerate();
    }
  };

  const resumeRef = useRef(recoverGeneration);
  resumeRef.current = recoverGeneration;
  useEffect(() => {
    if (!authResolved || !authUserId) return;
    let alive = true; let checking = false;
    const tick = async () => {
      if (!alive || checking || document.hidden) return;
      checking = true;
      try {
        const status = await fetch('/api/generate', { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
        let paused = runtimeRef.current.aiPaused;
        if (status.ok) {
          const data = await readApiResponse(status);
          if (alive) {
            setQueueWait(typeof data.estimated_wait_seconds === 'number' ? data.estimated_wait_seconds : null);
            if (typeof data.ai_paused === 'boolean') {
              paused = data.ai_paused;
              if (paused && !runtimeRef.current.aiPaused) { setError(''); setRefundNotice(''); }
              setAiPaused(paused);
            }
          }
        }
        if (!alive || runtimeRef.current.generating || recoveryBusy.current) return;
        // sessionStorage belongs to this tab. Never auto-adopt the user's latest job.
        const id = runtimeRef.current.recoveryRequestId;
        if (alive && id && !recoveredIds.current.has(id) && !runtimeRef.current.generating) void resumeRef.current(id, !paused);
      } catch { /* A network interruption is not a failed generation. Retry the same job. */ }
      finally { checking = false; }
    };
    const interval = window.setInterval(() => void tick(), 5_000);
    const resume = () => { if (!document.hidden) void tick(); };
    document.addEventListener('visibilitychange', resume); window.addEventListener('online', resume);
    void tick();
    return () => { alive = false; window.clearInterval(interval); document.removeEventListener('visibilitychange', resume); window.removeEventListener('online', resume); };
  }, [authResolved, authUserId]);

  const workPending = !aiPaused && (generating || !!recoveryRequestId);
  const boxState = workPending ? 'generating' : images.length > 0 ? 'result' : aiPaused ? 'paused' : 'empty';
  const previewRatio = (images.length > 0 || workPending) ? displayRatio : params.ratio;
  const [previewWidth, previewHeight] = previewRatio.split(':').map(Number);
  const promptCodePoints = Array.from(promptText.trim()).length;
  const quoteReady = Boolean(quoteState && quoteState.signature === quoteSignature && !quoteLoading);
  const insufficientCredits = Boolean(
    quoteReady
    && quoteState
    && !quoteState.account.isAdmin
    && quoteState.payableCredits > quoteState.account.balances.available
  );

  return (
    <div ref={workspaceRef} className="generation-workspace ui-copy" style={{ '--preview-ratio': previewWidth / previewHeight, '--preview-min-height': previewWidth < previewHeight ? '320px' : '180px' } as CSSProperties}>
      <GenerationVeilBackground />
      <Navbar variant="authenticated" />

      <div className="generation-layout">
      <GenerationPanel
        params={params}
        profiles={generationProfiles}
        account={account}
        aiPaused={aiPaused}
        onChange={setParams}
        mobileOpen={panelOpen}
        onMobileClose={() => setPanelOpen(false)}
      />

      <main className="generate-main">
        <div ref={announcementsRef} className="generation-announcements">
        {!aiPaused && queueWait !== null && queueWait > 60 && <div role="status" className="queue-wait-notice">
          현재 이용자가 많아 생성 시작까지 약 {Math.ceil(queueWait / 60)}분 대기가 예상됩니다. 이미지 생성 시간은 별도이며 실제 대기 시간은 달라질 수 있어요.
        </div>}
        </div>
        <button
          onClick={() => setPanelOpen((value) => !value)}
          className="hamburger-btn"
          aria-label={panelOpen ? '설정 닫기' : '설정 열기'}
          aria-expanded={panelOpen}
          aria-controls="generation-mobile-settings"
        >
          <span className={`button-morph-bars${panelOpen ? ' is-open' : ''}`} aria-hidden="true"><i /><i /><i /></span>
        </button>

        <div className="preview-stack">
          <div
            className={`glass-card result-box result-box-${boxState}`}
            aria-busy={workPending}
            style={{
              aspectRatio: ratioToCss(previewRatio),
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              background: images.length > 0 ? '#000' : undefined,
            }}
          >
            {images.length === 0 && <GridSpotlight />}
            {workPending ? (
              <GeneratingIndicator />
            ) : images.length > 0 ? (
              <ImageDisplay images={images} />
            ) : aiPaused ? (
              <div className="gpu-paused-state" role="status">
                <svg width="42" height="42" viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                  <rect x="8" y="8" width="24" height="24" rx="2" />
                  <path d="M17 14v12m6-12v12M14 3v5m12-5v5M14 32v5m12-5v5M3 14h5m-5 12h5m24-12h5m-5 12h5" />
                </svg>
                <h2>이미지 생성 일시 중지</h2>
                <p>현재 GPU 서버가 다른 작업에 할당되어 있습니다.</p>
                <small>다른 작업이 끝나면 다시 이용해 주세요.</small>
              </div>
            ) : (
              <EmptyState />
            )}
          </div>

          <div ref={noticesRef} className="preview-notices">
          {profileLoading ? (
            <div
              className="model-config-status"
              role="status"
              style={{ marginTop: '1rem', color: 'var(--text-muted)', fontSize: '0.78rem' }}
            >
              생성 모델 설정을 불러오는 중...
            </div>
          ) : profileError ? (
            <div
              className="tech-error-panel"
              role="alert"
              style={{
                marginTop: '1rem',
                width: '100%',
                padding: '0.75rem 1rem',
                borderRadius: '0.5rem',
                fontSize: '0.85rem',
                background: 'rgba(248, 113, 113, 0.1)',
                border: '1px solid rgba(248, 113, 113, 0.3)',
                color: '#fca5a5',
              }}
            >
              {profileError}
              <button type="button" className="profile-retry" onClick={loadGenerationProfile}>
                다시 시도
              </button>
            </div>
          ) : null}

          {aiPaused && images.length > 0 && <p className="gpu-paused-notice" role="status">{GPU_PAUSED_MESSAGE}</p>}
          {(error || refundNotice) && !(aiPaused && recoveryRequestId) && (
            <div
              className="tech-error-panel"
              role={error ? 'alert' : 'status'}
              style={{
                marginTop: '1rem',
                width: '100%',
                padding: '0.75rem 1rem',
                borderRadius: '0.5rem',
                fontSize: '0.85rem',
                background: error ? 'rgba(248, 113, 113, 0.1)' : 'rgba(var(--accent-highlight-rgb), 0.07)',
                border: `1px solid ${error ? 'rgba(248, 113, 113, 0.3)' : 'rgba(var(--accent-highlight-rgb), 0.32)'}`,
                color: error ? '#fca5a5' : 'var(--accent-highlight-glow)',
              }}
            >
              <div>{error || refundNotice}</div>
              {error && refundNotice && <div className="refund-notice">{refundNotice}</div>}
              {recoveryRequestId && !generating && !aiPaused && (
                <button type="button" className="profile-retry" onClick={() => void recoverGeneration(recoveryRequestId, true)}>
                  같은 작업에 다시 연결
                </button>
              )}
              {retryIntent && !generating && !aiPaused && (
                <button type="button" className="profile-retry" onClick={() => void executeGeneration(retryIntent)}>
                  같은 요청 다시 전송
                </button>
              )}
            </div>
          )}
          </div>
        </div>

        <div ref={composerRef} className="prompt-bar">
          <div className="prompt-inner">
            <div
              className={'glass-card prompt-card' + (dragActive ? ' drag-active' : '')}
              onDragEnter={(event) => {
                event.preventDefault();
                if (!generating) setDragActive(true);
              }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragActive(false);
              }}
              onDrop={handleDrop}
              onPaste={handlePaste}
            >
              <GridSpotlight />
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={generating}
                onChange={(event) => selectReferenceImage(event.target.files?.[0] ?? null)}
                className="reference-file-input"
                aria-label="참조 이미지 선택"
              />

              {referencePreview && referenceFile && (
                <div className="reference-module">
                  <div className="reference-thumb-wrap">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={referencePreview} alt="첨부된 참조 이미지" className="reference-thumb" />
                    <span className="reference-corner" aria-hidden="true" />
                  </div>
                  <div className="reference-meta">
                    <span className="reference-mode">REFERENCE // IMAGE EDIT</span>
                    <strong>{referenceFile.name}</strong>
                    <small>{(referenceFile.size / 1024 / 1024).toFixed(2)} MB · FLUX.2</small>
                  </div>
                  <button
                    type="button"
                    className="reference-remove"
                    onClick={removeReferenceImage}
                    disabled={generating}
                    aria-label="참조 이미지 제거"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                </div>
              )}

              <div className="prompt-row">
                <button
                  type="button"
                  className="attach-btn"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={generating}
                  title="참조 이미지 첨부 · 클립보드 붙여넣기 Ctrl+V"
                  aria-label="참조 이미지 첨부 또는 클립보드 붙여넣기"
                >
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </button>
                <span className={`prompt-length ${promptCodePoints > MAX_PROMPT_CODE_POINTS ? 'over' : ''}`}>
                  {promptCodePoints.toLocaleString('ko-KR')} / 2,000
                </span>
                <textarea
                  ref={textareaRef}
                  placeholder={referenceFile
                    ? '어떻게 바꿀지 적어주세요'
                    : '만들고 싶은 이미지를 설명해주세요'}
                  value={promptText}
                  onChange={(e) => {
                    setPromptText(e.target.value);
                    setError('');
                  }}
                  onKeyDown={handleKey}
                  aria-label="이미지 설명"
                  aria-describedby="prompt-credit-status"
                  rows={2}
                  disabled={generating}
                  autoFocus
                  style={{
                    minWidth: 0,
                    width: '100%',
                    boxSizing: 'border-box',
                    background: 'transparent',
                    outline: 'none',
                    resize: 'none',
                    border: 'none',
                    color: 'var(--text-primary)',
                    fontFamily: 'var(--font-body)',
                    maxHeight: '120px',
                    padding: '0.5rem 0.25rem',
                    fontSize: '0.95rem',
                    lineHeight: 1.5,
                  }}
                />
                <PromptCreditReadout
                  id="prompt-credit-status"
                  state={quoteState}
                  loading={quoteLoading}
                  error={quoteError}
                  stale={!quoteReady && Boolean(quoteState)}
                  hasPrompt={Boolean(promptText.trim())}
                />
                <button
                  onClick={handleGenerate}
                  disabled={aiPaused || workPending || !quoteReady || insufficientCredits || !promptText.trim() || promptCodePoints > MAX_PROMPT_CODE_POINTS}
                  className="btn-primary send-btn button-action-state"
                  data-state={workPending ? 'loading' : buttonSuccess ? 'success' : 'idle'}
                  aria-busy={workPending}
                  aria-label={aiPaused ? 'GPU 다른 작업으로 이미지 생성 일시 중지' : referenceFile ? '이미지 편집' : '이미지 생성'}
                  title={aiPaused ? GPU_PAUSED_MESSAGE : undefined}
                >
                  {workPending ? (
                    <Spinner />
                  ) : buttonSuccess ? (
                    <svg className="button-check-pop" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>
                  ) : (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="22" y1="2" x2="11" y2="13" />
                      <polygon points="22 2 15 22 11 13 2 9 22 2" />
                    </svg>
                  )}
                </button>
              </div>

              {insufficientCredits && (
                <p className="prompt-warning" role="alert">크레딧이 부족합니다. 상단 메뉴에서 잔액을 확인해주세요.</p>
              )}
              {quoteError && promptText.trim() && !quoteLoading && (
                <p className="prompt-warning" role="alert">{quoteError}</p>
              )}

              {dragActive && (
                <div className="drop-overlay" aria-hidden="true">
                  <span>DROP REFERENCE IMAGE</span>
                  <small>PASTE CTRL+V · JPEG · PNG · WEBP / MAX 15MB</small>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
      </div>

      <style jsx global>{`
        html:has(.generation-workspace), body:has(.generation-workspace) {
          height:100%; min-height:0; overflow:hidden; overscroll-behavior:none;
        }
        .generation-workspace {
          --layout-viewport-height: 100dvh;
          --composer-height: 120px;
          --notice-height: 0px;
          --keyboard-inset: 0px;
          --workspace-top: 88px;
          --settings-width: clamp(280px, calc(12.5vw + 110px), 420px);
          --workspace-width: 1840px;
          --content-width: 1280px;
          --columns-gap: clamp(24px, 2.4vw, 40px);
          --workspace-gap: clamp(24px, 2.5dvh, 36px);
          --preview-height: clamp(var(--preview-min-height), min(calc(var(--layout-viewport-height) * .58), calc(var(--layout-viewport-height) - 104px - var(--composer-height) - var(--notice-height) - var(--workspace-gap) * 2)), 720px);
          position: relative;
          isolation: isolate;
          height: 100dvh;
          min-height: 0;
          overflow: hidden;
        }
        .generation-workspace .site-navbar-inner { max-width: var(--workspace-width) !important; }
        .generation-layout {
          display: grid;
          grid-template-columns: var(--settings-width) minmax(0, 1fr);
          gap: var(--columns-gap);
          align-content: start;
          align-items: start;
          width: min(100%, var(--workspace-width));
          height: 100dvh;
          min-height: 0;
          margin-inline: auto;
          padding: var(--workspace-top) clamp(16px, 2vw, 24px) max(16px, env(safe-area-inset-bottom));
        }
        .generate-main {
          position: relative;
          z-index: 1;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: var(--workspace-gap);
          width: 100%;
          max-width: var(--content-width);
          min-width: 0;
          min-height: 0;
          height: max(0px, calc(var(--layout-viewport-height) - var(--workspace-top) - var(--composer-height) - var(--workspace-gap)));
          overflow-y: auto;
          overscroll-behavior-y: contain;
          justify-self: center;
        }
        .preview-stack { display:flex; flex:0 0 auto; flex-direction:column; align-items:center; width:100%; min-width:0; }
        .preview-notices { display:flow-root; width:100%; overflow-wrap:anywhere; }
        .generation-announcements { flex:0 0 auto; width:100%; min-width:0; }
        .generation-announcements:empty { display:none; }
        .prompt-bar {
          position:fixed; bottom:0; left:0; right:0; z-index:10;
          display:grid; grid-template-columns:var(--settings-width) minmax(0,1fr); column-gap:var(--columns-gap);
          width:min(100%,var(--workspace-width)); min-width:0; margin-inline:auto;
          padding:16px clamp(16px,2vw,24px) max(16px,env(safe-area-inset-bottom));
          background:transparent; pointer-events:none;
        }
        .prompt-inner { grid-column:2; width:100%; max-width:var(--content-width); min-width:0; margin-inline:auto; pointer-events:auto; }
        /* A broad, translucent fade supports the composer without painting a
           solid black strip over the star field. No blur/composited motion. */
        .prompt-bar::before {
          content: '';
          display: none;
          position: absolute;
          left: 0;
          right: 0;
          bottom: 0;
          height: clamp(180px, 24svh, 320px);
          background: linear-gradient(to top,
            rgba(2, 6, 10, 0.38) 0%,
            rgba(2, 6, 10, 0.16) 42%,
            rgba(2, 6, 10, 0) 100%);
          pointer-events: none;
          z-index: -1;
        }
        .queue-wait-notice {
          width: 100%; margin: 0; padding: .75rem 1rem;
          border: 1px solid #876732; border-left: 3px solid #e5b962;
          background: #19170f; color: #f1d799; font-size: .8rem; line-height: 1.65;
        }
        .gpu-paused-state {
          padding: 1.5rem;
          text-align: center;
          max-width: 34rem;
          color: #e6c477;
        }
        .gpu-paused-state svg { margin: 0 auto 1rem; opacity: 0.85; }
        .gpu-paused-state h2 { font-size: clamp(1rem, 2vw, 1.3rem); margin: 0 0 0.8rem; }
        .gpu-paused-state p { color: var(--text-primary); font-size: 0.9rem; line-height: 1.65; margin: 0; word-break: keep-all; }
        .gpu-paused-state small { display: block; color: var(--text-muted); line-height: 1.6; margin-top: 0.5rem; }
        .gpu-paused-notice { color: #e6c477; font-size: 0.85rem; line-height: 1.65; margin-top: 1rem; word-break: keep-all; }
        @media (max-width: 1099px) {
          .generation-workspace {
            --workspace-top: 144px;
            --workspace-gap: 16px;
            --preview-height: max(var(--preview-min-height), calc(var(--layout-viewport-height) - 88px - 56px - var(--composer-height) - var(--notice-height) - 32px));
          }
          .generation-layout { display:block; align-content:start; padding:var(--workspace-top) 16px max(16px,env(safe-area-inset-bottom)); }
          .generate-main { max-width:820px; margin-inline:auto; }
          .prompt-bar { display:block; bottom:var(--keyboard-inset); padding:16px 16px max(16px, env(safe-area-inset-bottom)); }
          .prompt-inner { max-width:820px; }
          .prompt-bar::before { display:block; height:calc(100% + 40px); }
          .generation-workspace[data-compact-viewport='true'] .generate-main { height:max(0px,calc(var(--layout-viewport-height) - var(--workspace-top) - 16px)); }
          .generation-workspace[data-compact-viewport='true'] .prompt-bar { position:relative; inset:auto; padding:0; }
          .generation-workspace[data-compact-viewport='true'] .prompt-bar::before { display:none; }
        }
        @media (min-width:1100px) and (max-height:599px) {
          .generate-main { height:max(0px,calc(var(--layout-viewport-height) - var(--workspace-top) - 16px)); justify-content:space-between; }
          .prompt-bar { position:relative; inset:auto; display:block; flex:0 0 auto; width:100%; padding:0; pointer-events:auto; }
        }

        .hamburger-btn {
          display: none;
          position: fixed;
          top: 88px;
          left: 1rem;
          z-index: 20;
          width: 40px;
          height: 40px;
          border-radius: 10px;
          background: var(--button-gradient);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          border: 1px solid var(--button-border);
          color: var(--text-primary);
          cursor: pointer;
          align-items: center;
          justify-content: center;
        }

        @media (max-width: 1099px) {
          .hamburger-btn { display: flex; }
        }

        .hamburger-btn:hover { background: var(--button-gradient); }

        .result-box {
          container-type: inline-size;
          width: min(100%, calc(var(--preview-height) * var(--preview-ratio)));
          flex: 0 0 auto;
          border: 1px solid rgba(139, 92, 246, 0.25) !important;
          will-change: box-shadow;
        }
        .result-box-paused { width:100%; min-height:280px; aspect-ratio:auto !important; }
        .generation-status { max-width:100%; overflow-wrap:anywhere; }

        .result-box-empty {
          box-shadow:
            0 0 24px rgba(139, 92, 246, 0.15),
            0 0 60px rgba(139, 92, 246, 0.07),
            inset 0 0 30px rgba(139, 92, 246, 0.05);
        }

        .result-box-generating {
          border-color: rgba(167, 139, 250, 0.5) !important;
          animation: resultBoxPulse 1.8s ease-in-out infinite;
        }

        @keyframes resultBoxPulse {
          0%, 100% {
            box-shadow:
              0 0 24px rgba(139, 92, 246, 0.3),
              0 0 50px rgba(139, 92, 246, 0.15),
              inset 0 0 30px rgba(139, 92, 246, 0.08);
          }
          50% {
            box-shadow:
              0 0 40px rgba(167, 139, 250, 0.55),
              0 0 100px rgba(139, 92, 246, 0.3),
              inset 0 0 40px rgba(167, 139, 250, 0.18);
          }
        }

        .result-box-result {
          border-color: rgba(167, 139, 250, 0.35) !important;
          box-shadow:
            0 0 20px rgba(139, 92, 246, 0.18),
            0 0 50px rgba(139, 92, 246, 0.08),
            0 0 80px rgba(var(--accent-highlight-rgb), 0.075);
        }

        /* A clipped, full-panel animated shadow causes continuous rasterization
           on mobile. Keep the output surface still; only the small send spinner
           moves while the request is pending. */
        @media (max-width: 1099px), (hover: none) and (pointer: coarse) {
          /* Cover completed results, input, navbar and settings too: the
             recordings show whole-page tile loss, not only loading animation. */
          .generation-workspace .glass-card,
          .generation-workspace .site-navbar,
          .generation-workspace .hamburger-btn {
            backdrop-filter: none !important;
            -webkit-backdrop-filter: none !important;
          }
          .generation-workspace .site-navbar {
            background: #090b17 !important;
          }
          .generation-workspace .hamburger-btn { background: var(--button-gradient) !important; }
          .generation-workspace .hamburger-btn:hover { background: var(--button-gradient) !important; }
          .generation-workspace .glass-card {
            background-color: #0c1020;
          }
          .generate-main .result-box {
            will-change: auto;
            backdrop-filter: none;
            -webkit-backdrop-filter: none;
            transition: none !important;
            animation: none !important;
            box-shadow: none;
          }
          .generate-main .result-box-generating {
            animation: none;
            background:
              linear-gradient(var(--tech-grid) 1px, transparent 1px),
              linear-gradient(90deg, var(--tech-grid) 1px, transparent 1px),
              #0b0d1b;
            background-size: 28px 28px, 28px 28px, auto;
            box-shadow: inset 0 0 24px rgba(139, 92, 246, 0.06);
          }
          .generate-main .generation-status .dot {
            animation: none;
            box-shadow: none;
            opacity: 1;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .generate-main .result-box { transition: none !important; }
          .generate-main .result-box-generating { animation: none; }
          .generate-main .generation-status .dot,
          .generate-main .send-btn svg { animation: none !important; }
        }

        .prompt-card {
          position: relative;
          display: flex;
          flex-direction: column;
          gap: 0.6rem;
          padding: 0.7rem;
          overflow: hidden;
          border-color: rgba(139, 92, 246, 0.25) !important;
          box-shadow:
            0 0 24px rgba(139, 92, 246, 0.15),
            0 0 60px rgba(139, 92, 246, 0.07),
            inset 0 0 30px rgba(139, 92, 246, 0.05);
        }

        .prompt-length {
          grid-column: 2;
          grid-row: 2;
          align-self: end;
          min-width: 0;
          padding: 0 0.25rem 0.05rem;
          color: var(--text-muted);
          font: 0.62rem/1 ui-monospace, SFMono-Regular, Consolas, monospace;
          white-space: nowrap;
          text-align: left;
        }

        .prompt-length.over { color: #fca5a5; }

        .prompt-credit-meter {
          grid-column: 3;
          grid-row: 2;
          align-self: end;
          min-width: 54px;
          padding: 0 0.25rem 0.05rem;
          color: var(--accent-highlight-glow);
          font: 700 0.76rem/1 ui-monospace, SFMono-Regular, Consolas, monospace;
          letter-spacing: 0.02em;
          text-align: right;
          white-space: nowrap;
        }

        .prompt-credit-meter.pending,
        .prompt-credit-meter.empty { color: var(--text-muted); }
        .prompt-credit-meter.error { color: #fca5a5; }

        .prompt-warning {
          margin: 0;
          color: #fca5a5;
          font: 0.72rem/1.5 var(--font-body);
        }

        .refund-notice {
          margin-top: 0.35rem;
          color: var(--accent-highlight-glow);
        }

        .profile-retry {
          margin-left: 0.75rem;
          border: 1px solid rgba(248, 113, 113, 0.45);
          border-radius: 0.35rem;
          background: rgba(248, 113, 113, 0.08);
          color: #fecaca;
          cursor: pointer;
          font: inherit;
          padding: 0.25rem 0.55rem;
        }

        .prompt-card.drag-active {
          border-color: rgba(var(--accent-highlight-rgb), 0.75) !important;
          box-shadow: 0 0 28px rgba(var(--accent-highlight-rgb), 0.2), inset 0 0 36px rgba(var(--accent-highlight-rgb), 0.08);
        }

        .prompt-row {
          display: grid;
          grid-template-columns: 40px minmax(0, 1fr) auto 50px;
          grid-template-rows: minmax(52px, auto) 18px;
          align-items: end;
          column-gap: 0.5rem;
          row-gap: 0;
          width: 100%;
        }

        .prompt-row textarea {
          grid-column: 2 / 4;
          grid-row: 1;
          align-self: stretch;
        }

        .prompt-row .attach-btn {
          grid-column: 1;
          grid-row: 1 / 3;
          margin: 0;
        }

        .prompt-row .send-btn {
          grid-column: 4;
          grid-row: 1 / 3;
        }

        .prompt-row textarea::placeholder {
          color: rgba(196, 188, 216, 0.5);
          font-size: 0.78rem;
        }

        .reference-file-input { display: none; }

        .attach-btn,
        .reference-remove {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex: 0 0 auto;
          border: 1px solid var(--button-border);
          background: var(--button-gradient);
          color: var(--button-foreground);
          cursor: pointer;
          transition: border-color 150ms ease, background 150ms ease, transform 150ms ease;
        }

        .attach-btn {
          width: 40px;
          height: 40px;
          margin: 0 0 0.16rem 0.05rem;
          clip-path: none;
        }

        .attach-btn:hover:not(:disabled),
        .reference-remove:hover:not(:disabled) {
          border-color: var(--button-periwinkle);
          background: var(--button-gradient);
          transform: translateY(-1px);
        }

        .attach-btn:focus-visible,
        .reference-remove:focus-visible {
          outline: 2px solid var(--accent-highlight);
          outline-offset: 2px;
        }

        .attach-btn:disabled,
        .reference-remove:disabled {
          cursor: not-allowed;
          opacity: 0.45;
        }

        .reference-module {
          position: relative;
          display: grid;
          grid-template-columns: 64px minmax(0, 1fr) 30px;
          align-items: center;
          gap: 0.75rem;
          width: min(480px, calc(100% - 0.3rem));
          padding: 0.55rem 0.6rem;
          border: 1px solid rgba(var(--accent-highlight-rgb), 0.34);
          background: linear-gradient(90deg, rgba(var(--accent-highlight-rgb), 0.07), transparent 45%), rgba(5, 10, 22, 0.88);
          clip-path: polygon(0 10px, 10px 0, calc(100% - 10px) 0, 100% 10px, 100% 100%, 0 100%);
        }

        .reference-module::before {
          content: '';
          position: absolute;
          top: 0;
          left: 10px;
          width: 84px;
          height: 2px;
          background: var(--button-gradient);
        }

        .reference-thumb-wrap {
          position: relative;
          width: 64px;
          height: 54px;
          overflow: hidden;
          border: 1px solid rgba(167, 139, 250, 0.42);
          background: #050711;
        }

        .reference-thumb {
          width: 100%;
          height: 100%;
          display: block;
          object-fit: cover;
        }

        .reference-corner {
          position: absolute;
          right: 0;
          bottom: 0;
          width: 12px;
          height: 12px;
          border-right: 2px solid var(--accent-highlight);
          border-bottom: 2px solid var(--accent-highlight);
        }

        .reference-meta {
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 0.18rem;
        }

        .reference-meta strong {
          overflow: hidden;
          color: var(--text-primary);
          font-family: var(--font-body);
          font-size: 0.78rem;
          font-weight: 600;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .reference-meta small {
          color: var(--text-muted);
          font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
          font-size: 0.62rem;
          letter-spacing: 0.04em;
        }

        .reference-mode {
          color: var(--accent-highlight-glow);
          font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
          font-size: 0.59rem;
          letter-spacing: 0.11em;
        }

        .reference-remove {
          width: 28px;
          height: 28px;
          border-color: rgba(248, 113, 113, 0.28);
          background: rgba(30, 8, 16, 0.7);
          color: #fca5a5;
        }

        .send-btn {
          flex-shrink: 0;
          min-width: 50px;
          height: 42px;
          padding: 0.6rem 1rem !important;
        }

        .drop-overlay {
          position: absolute;
          inset: 0;
          z-index: 5;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 0.25rem;
          border: 1px solid var(--accent-highlight);
          background: linear-gradient(rgba(var(--accent-highlight-rgb), 0.055) 1px, transparent 1px), linear-gradient(90deg, rgba(var(--accent-highlight-rgb), 0.055) 1px, transparent 1px), rgba(3, 9, 18, 0.96);
          background-size: 18px 18px;
          color: var(--accent-highlight-glow);
          pointer-events: none;
        }

        .drop-overlay span {
          font-family: var(--font-audiowide), Audiowide, sans-serif;
          font-size: 0.78rem;
          letter-spacing: 0.12em;
        }

        .drop-overlay small {
          color: var(--text-muted);
          font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
          font-size: 0.58rem;
          letter-spacing: 0.08em;
        }

        @media (max-width: 640px) {
          .prompt-row {
            grid-template-columns: 40px minmax(0, 1fr) auto 44px;
            column-gap: 0.3rem;
          }
          .prompt-row .send-btn { min-width: 44px; padding-inline: 0.7rem !important; }
          .prompt-length {
            min-width: 37px;
            font-size: 0.56rem;
          }
          .prompt-credit-meter {
            min-width: 46px;
            font-size: 0.68rem;
          }
          .reference-module {
            grid-template-columns: 54px minmax(0, 1fr) 28px;
            width: 100%;
          }
          .reference-thumb-wrap {
            width: 54px;
            height: 48px;
          }
        }
      `}</style>
    </div>
  );
}

function PromptCreditReadout({
  id,
  state,
  loading,
  error,
  stale,
  hasPrompt,
}: {
  id: string;
  state: QuoteState | null;
  loading: boolean;
  error: string;
  stale: boolean;
  hasPrompt: boolean;
}) {
  if (!hasPrompt) {
    return <output id={id} className="prompt-credit-meter empty" aria-label="서버 견적: 프롬프트 입력 전">—</output>;
  }
  if (loading || stale) {
    return <output id={id} className="prompt-credit-meter pending" aria-live="polite" aria-label="서버 견적 계산 중">…</output>;
  }
  if (error || !state) {
    return (
      <output id={id} className="prompt-credit-meter error" aria-live="polite" aria-label={`서버 견적 오류: ${error || '확인 불가'}`} title={error || '견적 확인 불가'}>
        확인 필요
      </output>
    );
  }
  const label = state.account.isAdmin
    ? `차감 면제 · 명목 ${state.nominalCredits.toLocaleString('ko-KR')} C`
    : `예상 사용 크레딧 ${state.payableCredits.toLocaleString('ko-KR')} C`;
  return (
    <output
      id={id}
      className="prompt-credit-meter"
      aria-live="polite"
      aria-label={label}
      title={label}
      data-policy-version={state.quote.policyVersion}
    >
      {state.payableCredits.toLocaleString('ko-KR')} C
    </output>
  );
}

function EmptyState() {
  return (
    <div style={{ textAlign: 'center', padding: '0 1.5rem' }}>
      <div style={{ fontSize: '4rem', marginBottom: '1rem', opacity: 0.3, color: 'var(--accent-violet-glow)' }}>◈</div>
      <p style={{ fontFamily: 'var(--font-audiowide), Audiowide, sans-serif', fontSize: '1.125rem', color: 'var(--text-secondary)' }}>READY TO CREATE</p>
    </div>
  );
}

function GeneratingIndicator() {
  return (
    <div className="generation-status" role="status" aria-live="polite" aria-atomic="true" style={{ textAlign: 'center', padding: '0 1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
        <span className="dot" style={{ animationDelay: '0s' }} />
        <span className="dot" style={{ animationDelay: '0.15s' }} />
        <span className="dot" style={{ animationDelay: '0.3s' }} />
      </div>
      <p style={{ fontFamily: 'var(--font-audiowide), Audiowide, sans-serif', color: 'var(--accent-violet-glow)' }}>GENERATING...</p>
      <p style={{ marginTop: '0.5rem', fontSize: '0.875rem', color: 'var(--text-muted)' }}>잠시만 기다려주세요</p>
      <style jsx>{`
        .dot {
          width: 12px; height: 12px; border-radius: 50%;
          background: var(--accent-violet);
          box-shadow: 0 0 12px var(--accent-violet-glow);
          animation: pulse 1.2s infinite ease-in-out;
        }
        @keyframes pulse {
          0%, 100% { transform: scale(0.6); opacity: 0.5; }
          50% { transform: scale(1.2); opacity: 1; }
        }
      `}</style>
    </div>
  );
}

function ImageDisplay({ images }: { images: string[] }) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      {images.map((url, i) => (
        <div key={i} style={{ position: 'relative', width: '100%', height: '100%' }} className="group">
          <button type="button" className="result-image-open" aria-label={`생성된 이미지 ${i + 1} 크게 보기`}
            onClick={() => setSelectedIndex(i)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={`생성된 이미지 ${i + 1}`}
              style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
          </button>

          {/* AI 생성 라벨 — 한국 AI 기본법 라벨링 의무 */}
          <div className="result-ai-label" style={{
            position: 'absolute', top: '1rem', left: '1rem',
            padding: '0.4rem 0.7rem', borderRadius: '8px',
            background: 'rgba(10, 8, 20, 0.8)', backdropFilter: 'blur(8px)',
            fontSize: '0.75rem', color: 'var(--accent-violet-glow)',
            border: '1px solid rgba(167, 139, 250, 0.3)',
            fontWeight: 600, letterSpacing: '0.02em',
            display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
            pointerEvents: 'none',
          }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <circle cx="12" cy="12" r="10" />
              <path d="M9 12l2 2 4-4" />
            </svg>
            AI로 생성됨
          </div>

          <a href={url} download={`fluction-${Date.now()}.png`}
            className="btn-ghost result-download"
            style={{
              position: 'absolute', top: '1rem', right: '1rem',
              background: 'var(--button-gradient)', backdropFilter: 'blur(8px)',
              display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
              textDecoration: 'none',
            }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            다운로드
          </a>
        </div>
      ))}
      {selectedIndex !== null && images[selectedIndex] && <ImageLightbox src={images[selectedIndex]}
        alt={`생성된 이미지 ${selectedIndex + 1}`} onClose={() => setSelectedIndex(null)} />}
      <style jsx>{`
        .result-image-open { display:block; width:100%; height:100%; padding:0; border:0; background:transparent; cursor:zoom-in; }
        .result-image-open:focus-visible { outline:3px solid var(--accent-highlight-glow); outline-offset:-4px; }
        @container (max-width:360px) {
          .result-ai-label { top:12px !important; left:12px !important; }
          .result-download { top:auto !important; bottom:12px; right:12px !important; padding:10px 14px; font-size:13px; }
        }
      `}</style>
    </div>
  );
}

function Spinner() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.5" strokeLinecap="round"
      style={{ animation: 'spin 0.8s linear infinite' }}>
      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </svg>
  );
}

function makeQuoteSignature(input: {
  prompt: string;
  quality: Quality;
  profile: PublicGenerationProfile['id'];
  steps: number;
  hasReferenceImage: boolean;
}) {
  return JSON.stringify({ ...input, prompt: input.prompt.trim() });
}

function isCreditAccountView(value: unknown): value is CreditAccountView {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<CreditAccountView>;
  return Boolean(
    candidate.balances
    && Number.isFinite(candidate.balances.available)
    && Number.isFinite(candidate.balances.reserved)
    && candidate.membership
    && typeof candidate.membership.active === 'boolean'
    && typeof candidate.isAdmin === 'boolean'
    && typeof candidate.canUseAdvanced === 'boolean'
  );
}

function isQuoteResponse(value: unknown): value is {
  quote: CreditQuote;
  payableCredits: number;
  nominalCredits: number;
  account: CreditAccountView;
} {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as {
    quote?: Partial<CreditQuote>;
    payableCredits?: unknown;
    nominalCredits?: unknown;
    account?: unknown;
  };
  return Boolean(
    candidate.quote
    && typeof candidate.quote.policyVersion === 'string'
    && Number.isFinite(candidate.quote.totalCredits)
    && Array.isArray(candidate.quote.lines)
    && Number.isFinite(candidate.payableCredits)
    && Number.isFinite(candidate.nominalCredits)
    && isCreditAccountView(candidate.account)
  );
}

function createRequestId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function persistPendingGeneration(intent: GenerationIntent, ownerUserId: string | null) {
  if (!ownerUserId) return;
  const record: PendingGenerationRecord = {
    requestId: intent.requestId,
    ownerUserId,
    // Tab-local, owner-scoped recovery copy; cleared after completion.
    prompt: intent.prompt,
  };
  window.sessionStorage.setItem(PENDING_GENERATION_KEY, JSON.stringify(record));
}

function clearPendingGeneration() {
  window.sessionStorage.removeItem(PENDING_GENERATION_KEY);
}
