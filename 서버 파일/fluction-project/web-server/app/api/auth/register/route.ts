import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { connectDB } from '@/lib/mongodb';
import User from '@/models/User';
import { validateUsername, validatePassword, validateEmail } from '@/lib/validate';
import { PRIVACY_VERSION, TERMS_VERSION } from '@/lib/legal';

export async function POST(req: NextRequest) {
  try {
    await connectDB();
    const {
      username,
      password,
      passwordConfirm,
      email,
      acceptTerms,
      acceptPrivacy,
      termsVersion,
      privacyVersion,
    } = await req.json();

    // ─────── 1. 입력 검증 ───────
    const usernameCheck = validateUsername(username);
    if (!usernameCheck.valid) {
      return NextResponse.json({ error: usernameCheck.error }, { status: 400 });
    }

    const passwordCheck = validatePassword(password);
    if (!passwordCheck.valid) {
      return NextResponse.json({ error: passwordCheck.error }, { status: 400 });
    }

    if (password !== passwordConfirm) {
      return NextResponse.json({ error: '비밀번호가 일치하지 않습니다' }, { status: 400 });
    }

    if (
      acceptTerms !== true
      || acceptPrivacy !== true
      || termsVersion !== TERMS_VERSION
      || privacyVersion !== PRIVACY_VERSION
    ) {
      return NextResponse.json(
        { error: '현재 이용약관과 개인정보처리방침에 동의해야 합니다' },
        { status: 400 }
      );
    }

    if (typeof email !== 'string' || email.trim() === '') {
      return NextResponse.json({ error: '계정 복구에 사용할 이메일을 입력해주세요' }, { status: 400 });
    }
    const emailCheck = validateEmail(email.trim().toLowerCase());
    if (!emailCheck.valid) {
      return NextResponse.json({ error: emailCheck.error }, { status: 400 });
    }

    // ─────── 2. 중복 검사 ───────
    const normalizedEmail = email.trim().toLowerCase();
    const existing = await User.findOne({ $or: [
      { username },
      ...(normalizedEmail ? [{ emailNormalized: normalizedEmail }] : []),
    ] });
    if (existing) {
      return NextResponse.json({ error: existing.username === username
        ? '이미 존재하는 사용자입니다'
        : '이미 등록된 이메일입니다' }, { status: 409 });
    }

    // ─────── 3. 생성 ───────
    const hashedPassword = await bcrypt.hash(password, 12);
    const acceptedAt = new Date();
    const user = await User.create({
      username,
      password: hashedPassword,
      email: normalizedEmail,
      emailNormalized: normalizedEmail,
      termsVersion: TERMS_VERSION,
      privacyVersion: PRIVACY_VERSION,
      termsAcceptedAt: acceptedAt,
      privacyAcceptedAt: acceptedAt,
    });

    return NextResponse.json({ message: '회원가입 성공', userId: user._id }, { status: 201 });
  } catch (error) {
    console.error('Register error:', error);
    return NextResponse.json({ error: '서버 오류' }, { status: 500 });
  }
}
