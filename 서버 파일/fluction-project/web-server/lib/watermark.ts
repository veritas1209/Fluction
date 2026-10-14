// lib/watermark.ts
// AI 생성 이미지에 다층 워터마크 적용
//
// 1. 가시 워터마크 — 우측 하단 "FLUCTION AI" 텍스트 (opacity 60%)
// 2. PNG 메타데이터 (tEXt chunk) — service, generated_at, user_hash, prompt_hash
// 3. LSB 스테가노그래피 — 같은 정보를 픽셀 LSB에 인코딩
//
// 모두 한국 AI 기본법 (2026.1.22) 라벨링 의무 준수 목적
// admin 호출 시는 워터마크 미적용 (raw 비교 테스트)

import sharp from './image-decoder';
import crypto from 'crypto';

// HMAC 키 — 사용자 ID/프롬프트 해시할 때 사용
// 운영 환경에선 .env.local의 별도 키 사용 권장 (JWT 키와 분리)
const WATERMARK_HMAC_KEY = process.env.WATERMARK_HMAC_KEY
  || process.env.JWT_PUBLIC_KEY  // 폴백: JWT 키 (서버에만 있음)
  || 'fluction-watermark-default-key';

export interface WatermarkPayload {
  service: 'FLUCTION';
  generated_at: string;        // ISO 8601 UTC
  user_hash: string;           // HMAC-SHA256(userId), 첫 16자
  prompt_hash: string;         // HMAC-SHA256(prompt), 첫 16자
}

export function buildPayload(userId: string, prompt: string, generatedAt: Date | string): WatermarkPayload {
  const timestamp = new Date(generatedAt).toISOString();
  const userHash = crypto
    .createHmac('sha256', WATERMARK_HMAC_KEY)
    .update(userId)
    .digest('hex')
    .slice(0, 16);

  const promptHash = crypto
    .createHmac('sha256', WATERMARK_HMAC_KEY)
    .update(prompt)
    .digest('hex')
    .slice(0, 16);

  return {
    service: 'FLUCTION',
    generated_at: timestamp,
    user_hash: userHash,
    prompt_hash: promptHash,
  };
}

/**
 * 모든 워터마크를 적용해서 PNG 버퍼 반환
 *
 * 처리 순서:
 *   1. sharp로 PNG 파싱
 *   2. 가시 워터마크 SVG로 composite (우측 하단)
 *   3. LSB 스테가노그래피 인코딩
 *   4. PNG tEXt chunk 메타데이터 추가
 */
export async function applyWatermark(
  imageBuffer: Buffer,
  payload: WatermarkPayload
): Promise<Buffer> {
  const payloadStr = JSON.stringify(payload);

  // ─── 1. 가시 워터마크 SVG 만들기 ───
  const image = sharp(imageBuffer);
  const metadata = await image.metadata();
  const width = metadata.width || 1024;
  const height = metadata.height || 1024;

  // 텍스트 크기는 이미지 너비 기준 동적
  const fontSize = Math.max(14, Math.round(width / 50));
  const padding = Math.round(fontSize * 0.8);

  // Raster text avoids reopening the globally blocked SVG loader for a watermark.
  const textWidth = Math.max(1, Math.min(width, Math.round(fontSize * 8)));
  const textHeight = Math.max(1, Math.min(height, fontSize * 2));
  const { data: glyphs, info } = await sharp({ text: {
    text: '<span foreground="white">FLUCTION AI</span>', font: `sans bold ${fontSize}`,
    rgba: true, width: textWidth, height: textHeight,
  } }).raw().toBuffer({ resolveWithObject: true });
  const visibleText = Buffer.from(glyphs); const shadowText = Buffer.from(glyphs);
  for (let pixel = 0; pixel < glyphs.length; pixel += 4) {
    visibleText[pixel + 3] = Math.round(glyphs[pixel + 3] * 0.6);
    shadowText[pixel] = shadowText[pixel + 1] = shadowText[pixel + 2] = 0;
    shadowText[pixel + 3] = Math.round(glyphs[pixel + 3] * 0.4);
  }
  const left = Math.max(0, width - info.width - padding);
  const top = Math.max(0, height - info.height - padding);
  const raw = { width: info.width, height: info.height, channels: 4 as const };

  // ─── 2. composite (가시 워터마크) + PNG 출력 ───
  let processed: Buffer = await image
    .composite([
      { input: shadowText, raw, top: Math.min(top + 1, height - info.height), left: Math.min(left + 1, width - info.width) },
      { input: visibleText, raw, top, left },
    ])
    .png()
    .toBuffer();

  // ─── 3. LSB 스테가노그래피 ───
  processed = await embedStego(processed, payloadStr);

  // ─── 4. PNG tEXt chunk 메타데이터 ───
  processed = injectPngTextChunk(processed, 'Fluction', payloadStr);

  return processed;
}

// ─── PNG tEXt chunk 삽입 ───
// PNG 구조: SIG(8) + IHDR + ... + IDAT + IEND
// tEXt chunk를 IHDR 다음에 삽입
function injectPngTextChunk(png: Buffer, key: string, value: string): Buffer {
  const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!png.subarray(0, 8).equals(PNG_SIG)) {
    // PNG 아니면 그대로 반환
    return png;
  }

  // IHDR chunk는 항상 8바이트 SIG 다음에 위치
  // chunk 구조: length(4) + type(4) + data + crc(4)
  const ihdrLength = png.readUInt32BE(8);
  const ihdrEnd = 8 + 4 + 4 + ihdrLength + 4;  // SIG + length + type + data + crc

  // tEXt chunk 만들기
  const textData = Buffer.concat([
    Buffer.from(key, 'latin1'),
    Buffer.from([0]),  // null separator
    Buffer.from(value, 'latin1'),
  ]);
  const textLength = Buffer.alloc(4);
  textLength.writeUInt32BE(textData.length, 0);
  const textType = Buffer.from('tEXt', 'latin1');
  const textCrc = Buffer.alloc(4);
  textCrc.writeUInt32BE(crc32(Buffer.concat([textType, textData])), 0);

  const textChunk = Buffer.concat([textLength, textType, textData, textCrc]);

  return Buffer.concat([
    png.subarray(0, ihdrEnd),
    textChunk,
    png.subarray(ihdrEnd),
  ]);
}

// CRC32 (PNG chunk용)
function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// ─── LSB 스테가노그래피 ───
// 이미지를 raw RGBA로 변환 → 각 픽셀의 R 채널 LSB에 페이로드 인코딩 → 다시 PNG로
//
// 인코딩 형식:
//   [32비트 길이][payload bytes를 비트로 펼친 것]
async function embedStego(pngBuffer: Buffer, payload: string): Promise<Buffer> {
  const payloadBytes = Buffer.from(payload, 'utf8');
  const lengthBytes = Buffer.alloc(4);
  lengthBytes.writeUInt32BE(payloadBytes.length, 0);
  const full = Buffer.concat([lengthBytes, payloadBytes]);

  // raw RGBA 추출
  const { data, info } = await sharp(pngBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const totalBits = full.length * 8;
  const totalPixels = info.width * info.height;
  // 픽셀당 1비트만 (R 채널 LSB) 사용해도 충분히 들어감
  // 1024×1024 = 1M 비트 = 128KB 저장 가능

  if (totalBits > totalPixels) {
    // 페이로드가 너무 큼 — 이론상 안 일어남
    console.warn('[watermark] payload too large for stego');
    return pngBuffer;
  }

  const rgba = Buffer.from(data);  // 수정 가능한 사본

  let bitIdx = 0;
  for (let i = 0; i < totalBits; i++) {
    const byteIdx = i >> 3;       // i / 8
    const bitInByte = 7 - (i & 7); // MSB first
    const bit = (full[byteIdx] >> bitInByte) & 1;

    // 각 픽셀의 R 채널 (i * 4)
    const pixelByteIdx = bitIdx * 4;
    rgba[pixelByteIdx] = (rgba[pixelByteIdx] & 0xfe) | bit;

    bitIdx++;
  }

  // raw → PNG 재인코딩
  return await sharp(rgba, {
    raw: { width: info.width, height: info.height, channels: 4 },
  }).png().toBuffer();
}

// ─── 검증용 — LSB에서 페이로드 추출 ───
// (옵션: 추후 위반자 추적할 때 사용)
export async function extractStego(pngBuffer: Buffer): Promise<string | null> {
  try {
    const { data, info } = await sharp(pngBuffer)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    // 1. 처음 32비트 = 길이
    let length = 0;
    for (let i = 0; i < 32; i++) {
      const bit = data[i * 4] & 1;
      length = (length << 1) | bit;
    }

    if (length <= 0 || length > 65536) return null;

    // 2. payload bytes
    const payload = Buffer.alloc(length);
    for (let byteIdx = 0; byteIdx < length; byteIdx++) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit++) {
        const globalBit = 32 + byteIdx * 8 + bit;
        const pixelByteIdx = globalBit * 4;
        if (pixelByteIdx >= data.length) return null;
        byte = (byte << 1) | (data[pixelByteIdx] & 1);
      }
      payload[byteIdx] = byte;
    }

    return payload.toString('utf8');
  } catch {
    return null;
  }
}
