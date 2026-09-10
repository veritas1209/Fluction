import { createHash } from 'crypto';
import sharp from 'sharp';
import { NextRequest, NextResponse } from 'next/server';
import { verifyToken } from '@/lib/crypto/jwt';
import { connectDB } from '@/lib/mongodb';
import { moderateText, getBlockedReasonMessage } from '@/lib/moderation';
import { tryAcquireSlot, commitUsage, releaseSlot, getUsageInfo } from '@/lib/quota';
import {
  GenerationProfile,
  PublicGenerationProfile,
  generationProfileMismatch,
  parseOptionalInteger,
  toPublicGenerationProfile,
} from '@/lib/generation-profile';
import { getActiveGenerationProfile } from '@/lib/generation-profile-server';
import {
  buildFlux2ImageEditWorkflow,
  buildFlux2Workflow,
  getDimension,
  Quality,
  Ratio,
} from '@/lib/workflow';
import GeneratedImageAccess from '@/models/GeneratedImageAccess';
import User from '@/models/User';

export const runtime = 'nodejs';

const LB_URL = process.env.LB_URL || 'http://172.141.0.208:8000';
const LB_SHARED_TOKEN = process.env.LB_SHARED_TOKEN || '';
const LB_JOB_TIMEOUT_MS = Math.max(
  60_000,
  Number(process.env.LB_JOB_TIMEOUT_MS || '360000') || 360_000
);
const LB_POLL_INTERVAL_MS = 1500;
const MAX_REQUEST_BYTES = 16 * 1024 * 1024;
const MAX_REFERENCE_BYTES = 15 * 1024 * 1024;
const MAX_REFERENCE_PIXELS = 16_777_216;
const MAX_REFERENCE_EDGE = 4096;
const MAX_NORMALIZED_BYTES = 16 * 1024 * 1024;
const REFERENCE_PLACEHOLDER = '__FLUCTION_ASSET_0__';
const VALID_RATIOS: Ratio[] = ['1:1', '16:9', '9:16', '4:3', '3:4'];
const VALID_QUALITIES: Quality[] = ['low', 'medium', 'high'];
const NODE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

interface ParsedGenerateRequest {
  prompt: string;
  ratio: Ratio;
  quality: Quality;
  steps: number;
  seed: number;
  profile: GenerationProfile['id'];
  referenceFile: File | null;
}

interface LbJobStatus {
  job_id: string;
  state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  result?: { status?: string; node?: string; images?: string[]; job_id?: string };
  error?: string;
}

interface ImageLocation {
  node: string;
  filename: string;
  subfolder: string;
  type: string;
}

class RequestInputError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly code?: string,
    readonly profile?: PublicGenerationProfile
  ) {
    super(message);
  }
}

class LbJobError extends Error {}

function lbHeaders(contentType = 'application/json'): Record<string, string> {
  return {
    'Content-Type': contentType,
    ...(LB_SHARED_TOKEN ? { 'X-LB-Token': LB_SHARED_TOKEN } : {}),
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function validateFields(
  fields: Record<string, unknown>,
  referenceFile: File | null,
  activeProfile: GenerationProfile
): ParsedGenerateRequest {
  const prompt = typeof fields.prompt === 'string' ? fields.prompt.trim() : '';
  const ratio = fields.ratio as Ratio;
  const quality = fields.quality as Quality;
  const steps = parseOptionalInteger(fields.steps, activeProfile.defaultSteps);
  const seed = parseOptionalInteger(fields.seed, -1);

  if (!prompt || prompt.length > 2000) {
    throw new RequestInputError('프롬프트는 1자 이상 2000자 이하로 입력해주세요');
  }
  if (!VALID_RATIOS.includes(ratio)) {
    throw new RequestInputError('지원하지 않는 이미지 비율입니다');
  }
  if (!VALID_QUALITIES.includes(quality)) {
    throw new RequestInputError('지원하지 않는 이미지 품질입니다');
  }
  const publicProfile = toPublicGenerationProfile(activeProfile);
  if (generationProfileMismatch(publicProfile, fields.profile, steps)) {
    throw new RequestInputError(
      `생성 모델 설정이 ${activeProfile.label}로 변경되었습니다. 페이지를 새로고침한 뒤 다시 시도해주세요`,
      400,
      'GENERATION_PROFILE_MISMATCH',
      publicProfile
    );
  }
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0x7fffffff) {
    throw new RequestInputError('지원하지 않는 Seed 값입니다');
  }
  return { prompt, ratio, quality, steps, seed, profile: activeProfile.id, referenceFile };
}

async function parseGenerateRequest(
  req: NextRequest,
  activeProfile: GenerationProfile
): Promise<ParsedGenerateRequest> {
  const declaredLength = Number(req.headers.get('content-length') || '0');
  if (declaredLength > MAX_REQUEST_BYTES) {
    throw new RequestInputError('첨부 이미지는 15MB 이하만 사용할 수 있습니다', 413);
  }

  const contentType = req.headers.get('content-type') || '';
  if (contentType.startsWith('multipart/form-data')) {
    const form = await req.formData();
    const candidate = form.get('referenceImage');
    const referenceFile = candidate instanceof File && candidate.size > 0 ? candidate : null;
    if (!referenceFile) {
      throw new RequestInputError('참조 이미지가 없습니다');
    }
    return validateFields({
      prompt: form.get('prompt'),
      ratio: form.get('ratio'),
      quality: form.get('quality'),
      steps: form.get('steps'),
      seed: form.get('seed'),
      profile: form.get('profile'),
    }, referenceFile, activeProfile);
  }

  if (!contentType.includes('application/json')) {
    throw new RequestInputError('지원하지 않는 요청 형식입니다', 415);
  }
  const body = await req.json() as Record<string, unknown>;
  return validateFields(body, null, activeProfile);
}

async function normalizeReferenceImage(file: File): Promise<Buffer> {
  if (file.size > MAX_REFERENCE_BYTES) {
    throw new RequestInputError('첨부 이미지는 15MB 이하만 사용할 수 있습니다', 413);
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new RequestInputError('JPEG, PNG, WebP 이미지만 첨부할 수 있습니다');
  }

  const source = Buffer.from(await file.arrayBuffer());
  try {
    const metadata = await sharp(source, {
      failOn: 'error',
      limitInputPixels: MAX_REFERENCE_PIXELS,
      animated: false,
    }).metadata();
    if (!metadata.width || !metadata.height || !['jpeg', 'png', 'webp'].includes(metadata.format || '')) {
      throw new Error('unsupported image');
    }
    if ((metadata.pages || 1) > 1) {
      throw new RequestInputError('움직이는 이미지는 첨부할 수 없습니다');
    }

    const normalized = await sharp(source, {
      failOn: 'error',
      limitInputPixels: MAX_REFERENCE_PIXELS,
      animated: false,
    })
      .rotate()
      .resize({
        width: MAX_REFERENCE_EDGE,
        height: MAX_REFERENCE_EDGE,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .png({ compressionLevel: 8, adaptiveFiltering: true })
      .toBuffer();

    if (normalized.length > MAX_NORMALIZED_BYTES) {
      throw new RequestInputError('처리된 이미지의 용량이 너무 큽니다', 413);
    }
    return normalized;
  } catch (error) {
    if (error instanceof RequestInputError) throw error;
    throw new RequestInputError('손상되었거나 지원하지 않는 이미지입니다');
  }
}

async function uploadAssetToLb(image: Buffer): Promise<string> {
  const response = await fetch(LB_URL + '/assets', {
    method: 'POST',
    headers: lbHeaders('image/png'),
    body: new Uint8Array(image),
  });
  const data = await response.json().catch(() => ({})) as { asset_id?: string; detail?: unknown };
  if (!response.ok || typeof data.asset_id !== 'string') {
    throw new LbJobError(
      typeof data.detail === 'string' ? data.detail : '참조 이미지 전달에 실패했습니다'
    );
  }
  return data.asset_id;
}

async function deleteLbAsset(assetId: string): Promise<void> {
  try {
    await fetch(LB_URL + '/assets/' + encodeURIComponent(assetId), {
      method: 'DELETE',
      headers: LB_SHARED_TOKEN ? { 'X-LB-Token': LB_SHARED_TOKEN } : {},
    });
  } catch {
    // LB의 TTL 정리 작업이 최종적으로 회수한다.
  }
}

function parseLbImageUrl(value: string): ImageLocation | null {
  try {
    const parsed = new URL(value, 'http://lb.internal');
    if (parsed.pathname !== '/api/image') return null;
    const node = parsed.searchParams.get('node') || '';
    const filename = parsed.searchParams.get('filename') || '';
    const subfolder = parsed.searchParams.get('subfolder') || '';
    const type = parsed.searchParams.get('type') || 'output';
    if (!NODE_ID_PATTERN.test(node)) return null;
    if (!filename || filename.length > 255 || /[\\/]/.test(filename) || filename.includes('..')) return null;
    if (subfolder.length > 255 || subfolder.includes('..') || subfolder.includes('\\')) return null;
    if (type.length > 32) return null;
    return { node, filename, subfolder, type };
  } catch {
    return null;
  }
}

async function waitForLbJob(jobId: string): Promise<NonNullable<LbJobStatus['result']>> {
  const deadline = Date.now() + LB_JOB_TIMEOUT_MS;
  let consecutiveTransportErrors = 0;
  while (Date.now() < deadline) {
    await delay(LB_POLL_INTERVAL_MS);
    try {
      const response = await fetch(LB_URL + '/jobs/' + encodeURIComponent(jobId), {
        headers: LB_SHARED_TOKEN ? { 'X-LB-Token': LB_SHARED_TOKEN } : {},
        cache: 'no-store',
      });
      if (!response.ok) {
        if (response.status === 404) throw new LbJobError('LB 작업을 찾을 수 없습니다');
        consecutiveTransportErrors += 1;
        if (consecutiveTransportErrors >= 10) throw new LbJobError('LB 상태 조회가 반복 실패했습니다');
        continue;
      }
      consecutiveTransportErrors = 0;
      const job = await response.json() as LbJobStatus;
      if (job.state === 'done' && job.result?.images?.length) return job.result;
      if (job.state === 'failed' || job.state === 'cancelled') {
        throw new LbJobError(job.error || 'LB 작업이 ' + job.state + ' 상태로 종료되었습니다');
      }
    } catch (error) {
      if (error instanceof LbJobError) throw error;
      consecutiveTransportErrors += 1;
      if (consecutiveTransportErrors >= 10) throw new LbJobError('LB 상태 조회가 반복 실패했습니다');
    }
  }
  throw new LbJobError('LB 작업 대기 시간이 초과되었습니다');
}

async function requireAuth(req: NextRequest) {
  const token = req.cookies.get('session')?.value;
  if (!token) return null;
  try {
    return await verifyToken(token) as { userId: string; username: string };
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다' }, { status: 401 });

  let activeProfile: GenerationProfile;
  try {
    activeProfile = getActiveGenerationProfile();
  } catch (error) {
    console.error('Generation profile config error:', error);
    return NextResponse.json({ error: '생성 모델 설정을 불러올 수 없습니다' }, { status: 503 });
  }

  let input: ParsedGenerateRequest;
  try {
    input = await parseGenerateRequest(req, activeProfile);
  } catch (error) {
    const status = error instanceof RequestInputError ? error.status : 400;
    const message = error instanceof Error ? error.message : '잘못된 요청입니다';
    return NextResponse.json({
      error: message,
      ...(error instanceof RequestInputError && error.code ? { code: error.code } : {}),
      ...(error instanceof RequestInputError && error.profile ? { profile: error.profile } : {}),
    }, { status });
  }

  await connectDB();
  const userDoc = await User.findById(user.userId).lean<{ role: string }>();
  const isAdmin = userDoc?.role === 'admin';

  try {
    const mod = await moderateText(input.prompt, { userId: user.userId, isAdmin });
    if (!mod.ok) {
      const unavailable = mod.moderationUnavailable === true;
      return NextResponse.json({
        error: getBlockedReasonMessage(mod.flaggedCategory ?? 'custom'),
        code: unavailable ? 'MODERATION_UNAVAILABLE' : 'MODERATION_BLOCKED',
      }, { status: unavailable ? 503 : 400 });
    }

    const quota = await tryAcquireSlot(user.userId);
    if (!quota.ok) {
      return NextResponse.json({
        error: quota.message,
        code: quota.reason,
        resetAt: quota.resetAt,
        usage: {
          dailyCount: quota.dailyCount,
          dailyLimit: quota.dailyLimit,
          isAdmin: quota.isAdmin,
        },
      }, { status: 429 });
    }

    let assetId: string | null = null;
    let jobAccepted = false;
    try {
      if (input.referenceFile) {
        const normalized = await normalizeReferenceImage(input.referenceFile);
        assetId = await uploadAssetToLb(normalized);
      }

      const { width, height } = getDimension(input.ratio, input.quality);
      const workflow = assetId
        ? buildFlux2ImageEditWorkflow({
            prompt: input.prompt,
            referenceImage: REFERENCE_PLACEHOLDER,
            width,
            height,
            steps: input.steps,
            seed: input.seed,
            profile: input.profile,
          })
        : buildFlux2Workflow({
            prompt: input.prompt,
            width,
            height,
            steps: input.steps,
            seed: input.seed,
            profile: input.profile,
          });

      const response = await fetch(LB_URL + '/jobs', {
        method: 'POST',
        headers: lbHeaders(),
        body: JSON.stringify({
          prompt: workflow,
          priority: quota.queuePriority,
          assets: assetId ? [assetId] : [],
        }),
      });
      const submitted = await response.json().catch(() => ({})) as {
        job_id?: string;
        detail?: unknown;
        error?: string;
      };
      if (!response.ok || !submitted.job_id) {
        await releaseSlot(user.userId);
        if (assetId) await deleteLbAsset(assetId);
        return NextResponse.json({
          error: typeof submitted.detail === 'string'
            ? submitted.detail
            : submitted.error || '이미지 작업 접수 실패',
          usage: {
            dailyCount: quota.dailyCount,
            dailyLimit: quota.dailyLimit,
            isAdmin: quota.isAdmin,
          },
        }, { status: response.status >= 400 && response.status < 600 ? response.status : 500 });
      }
      jobAccepted = true;
      const jobId = submitted.job_id;
      const data = await waitForLbJob(jobId);
      const imageLocations = (data.images ?? [])
        .slice(0, 16)
        .map(parseLbImageUrl)
        .filter((item): item is ImageLocation => item !== null);
      if (imageLocations.length === 0) throw new Error('LB 이미지 결과가 유효하지 않습니다');

      await GeneratedImageAccess.create({
        jobId,
        userId: user.userId,
        promptHash: createHash('sha256').update(input.prompt).digest('hex'),
        images: imageLocations,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      });
      await commitUsage(user.userId);
      const updated = await getUsageInfo(user.userId);
      const protectedImages = imageLocations.map((_, index) =>
        '/api/image?job=' + encodeURIComponent(jobId) + '&image=' + index
      );
      return NextResponse.json({
        ...data,
        mode: assetId ? 'image' : 'text',
        images: protectedImages,
        generation: {
          profile: toPublicGenerationProfile(activeProfile),
          steps: input.steps,
        },
        usage: updated ? {
          dailyCount: updated.dailyCount,
          dailyLimit: updated.dailyLimit,
          isAdmin: updated.isAdmin,
          resetAt: updated.resetAt,
        } : null,
      });
    } catch (error) {
      await releaseSlot(user.userId);
      if (assetId && !jobAccepted) await deleteLbAsset(assetId);
      console.error('Generate error:', error);
      const message = error instanceof RequestInputError
        ? error.message
        : '이미지 생성 중 오류가 발생했습니다';
      const status = error instanceof RequestInputError ? error.status : 500;
      return NextResponse.json({ error: message }, { status });
    }
  } catch (error) {
    console.error('Generate outer error:', error);
    return NextResponse.json({ error: '요청 처리 중 오류가 발생했습니다' }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ error: '로그인이 필요합니다' }, { status: 401 });
  try {
    const response = await fetch(LB_URL + '/status', {
      headers: LB_SHARED_TOKEN ? { 'X-LB-Token': LB_SHARED_TOKEN } : {},
      cache: 'no-store',
    });
    return NextResponse.json(await response.json());
  } catch {
    return NextResponse.json({ error: '상태 확인 실패' }, { status: 500 });
  }
}
