// app/privacy/page.tsx
// 개인정보처리방침 — 개인정보 보호법 제30조에 따른 의무 게시

import Navbar from '@/components/Navbar';
import CosmicBackground from '@/components/CosmicBackground';
import Link from 'next/link';
import { FREE_ORIGINAL_RETENTION_DAYS, PRO_ORIGINAL_RETENTION_DAYS, LEGACY_HISTORY_RETENTION_DAYS } from '@/lib/retention-policy';

export const metadata = {
  title: 'FLUCTION 개인정보처리방침',
};

export default function PrivacyPage() {
  return (
    <>
      <CosmicBackground position="center" />
      <Navbar variant="default" />

      <main
        style={{
          position: 'relative',
          zIndex: 1,
          minHeight: '100vh',
          paddingTop: '100px',
          paddingBottom: '4rem',
          paddingLeft: '1.5rem',
          paddingRight: '1.5rem',
        }}
      >
        <div style={{ maxWidth: '780px', margin: '0 auto' }}>
          <h1
            className="text-glow"
            style={{
              fontFamily: 'var(--font-audiowide), Audiowide, sans-serif',
              fontSize: 'clamp(1.75rem, 4vw, 2.5rem)',
              marginBottom: '0.5rem',
              lineHeight: 1.2,
            }}
          >
            PRIVACY POLICY
          </h1>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
            개인정보처리방침
          </p>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '2rem' }}>
            최종 수정일: 2026년 9월 3일 · 버전 2026-09-03
          </p>

          <div
            className="glass-card"
            style={{
              padding: '1.25rem 1.5rem',
              marginBottom: '2rem',
              background: 'rgba(167, 139, 250, 0.06)',
              border: '1px solid rgba(167, 139, 250, 0.2)',
            }}
          >
            <p style={{ fontSize: '0.92rem', color: 'var(--text-secondary)', lineHeight: 1.7 }}>
              FLUCTION(이하 &ldquo;서비스&rdquo;)은 「개인정보 보호법」 제30조에 따라 정보주체의 개인정보를
              보호하고 이와 관련한 고충을 신속하고 원활하게 처리하기 위해 다음과 같이 개인정보 처리방침을
              수립·공개합니다.
            </p>
          </div>

          <Section title="제1조 (개인정보의 처리 목적)">
            본 서비스는 다음의 목적을 위하여 개인정보를 처리하며, 이용 목적이 변경되는 경우에는
            「개인정보 보호법」 제18조에 따라 별도의 동의를 받는 등 필요한 조치를 이행할 예정입니다.
            <ul style={ulStyle}>
              <li><strong>회원 가입 및 관리</strong>: 회원제 서비스 이용에 따른 본인 확인, 부정 이용 방지, 계정 복구</li>
              <li><strong>서비스 제공</strong>: AI 이미지 생성 서비스 제공, 크레딧 잔액·차감·반환 관리</li>
              <li><strong>고지 및 안내</strong>: 아이디 확인, 비밀번호 재설정 코드, 약관 변경 및 보안 알림 전달</li>
            </ul>
          </Section>

          <Section title="제2조 (처리하는 개인정보 항목)">
            본 서비스는 다음의 개인정보 항목을 처리하고 있습니다:
            <ul style={ulStyle}>
              <li><strong>필수 항목</strong>: 아이디(username), 비밀번호(암호화 저장), 이메일 주소</li>
              <li><strong>계정 복구 기록</strong>: 이메일·접속 IP의 단방향 해시, 인증코드 해시, 요청 시각, 실패 횟수. 인증코드는 10분, 요청 제한 기록은 최대 2시간 후 자동 삭제됩니다.</li>
              <li>
                <strong>자동 수집 항목</strong>: 세션 쿠키, 접속 IP 주소, 접속 일시,
                생성 횟수, 크레딧 지급·예약·차감·반환 기록 (서비스 이용 통계 및 보안 목적)
              </li>
              <li>
                <strong>생성 기록</strong>: 프롬프트 텍스트, 생성 설정(비율/품질/steps/seed),
                생성 시각, 썸네일(200×200). 회원 탈퇴 또는 사용자 직접 삭제 시 즉시 파기,
                원본 보관 기록은 생성 당시 FREE {FREE_ORIGINAL_RETENTION_DAYS}일, 활성 PRO {PRO_ORIGINAL_RETENTION_DAYS}일 후 만료됩니다.
                이전 썸네일 기록은 {LEGACY_HISTORY_RETENTION_DAYS}일 후 자동 삭제됩니다.
              </li>
              <li>
                <strong>이미지 접근 정보</strong>: 생성 작업 ID, 소유 회원 ID, 프롬프트 해시,
                내부 저장 위치. 이미지 전달과 접근 권한 확인을 위해 해당 원본의 보관 기간 동안 보관합니다.
              </li>
            </ul>
            <p style={{ marginTop: '1rem' }}>
              프롬프트 텍스트와 원본은 생성 당시 FREE {FREE_ORIGINAL_RETENTION_DAYS}일, 활성 PRO {PRO_ORIGINAL_RETENTION_DAYS}일 동안 보관됩니다. 검열 시스템은
              프롬프트 원문을 별도 저장하지 않고 해시와 판정 정보만 최대 30일 보관합니다.
              선정성 즉시 차단 기준을 통과한 프롬프트를 자체 운영 Qwen3Guard가
              일시적으로 분류하며, 검열 목적으로 외부 사업자에게 전송하지 않습니다.
            </p>
          </Section>

          <Section title="제3조 (개인정보의 처리 및 보유 기간)">
            <ul style={ulStyle}>
              <li>회원 정보: 회원 탈퇴 시까지</li>
              <li>접속 로그: 최대 30일 (서비스 운영 및 보안 목적)</li>
              <li>원본 이미지 및 이미지 접근 정보: 자체 원본 저장소 및 데이터베이스에 생성 당시 FREE {FREE_ORIGINAL_RETENTION_DAYS}일, 활성 PRO {PRO_ORIGINAL_RETENTION_DAYS}일 보관 후 만료·삭제. PRO 만료는 기존 원본의 보관 기간을 단축하지 않습니다.</li>
              <li>법령에 따른 보존이 필요한 경우 해당 법령에서 정한 기간</li>
              <li>생성 기록: 원본 보관 기록은 해당 원본과 같은 기간, 이전 썸네일 기록은 최대 {LEGACY_HISTORY_RETENTION_DAYS}일 또는 이용자 삭제 요청 시까지</li>
              <li>로그인 세션: 발급 후 최대 24시간. 로그아웃 시 해당 기기의 세션을 폐기하며, 비밀번호 변경·복구 및 보안상 키 교체 시 기존 세션은 무효화됩니다.</li>
            </ul>
            <p style={{ marginTop: '1rem' }}>
              회원 탈퇴 시 모든 개인정보는 지체 없이 파기됩니다.
            </p>
          </Section>

          <Section title="제4조 (개인정보의 제3자 제공)">
            본 서비스는 정보주체의 개인정보를 제1조에서 명시한 목적 범위 내에서만 처리하며,
            정보주체의 동의, 법률의 특별한 규정 등 「개인정보 보호법」 제17조 및 제18조에
            해당하는 경우에만 개인정보를 제3자에게 제공합니다.
            <p style={{ marginTop: '1rem' }}>
              <strong>현재 본 서비스는 정보주체의 개인정보를 제3자에게 제공하지 않습니다.</strong>
            </p>
          </Section>

          <Section title="제5조 (개인정보 처리 위탁)">
            현재 본 서비스는 프롬프트 검열 업무를 외부 사업자에게 위탁하지 않습니다.
            <div
              style={{
                marginTop: '0.75rem',
                padding: '0.85rem 1rem',
                borderRadius: '10px',
                background: 'rgba(10, 8, 20, 0.4)',
                border: '1px solid var(--border-subtle)',
                fontSize: '0.88rem',
              }}
            >
              <p><strong>운영 방식</strong>: 학교 프로젝트의 자체 GPU 서버에서 Qwen3Guard 모델 실행</p>
              <p style={{ marginTop: '0.3rem' }}><strong>처리 데이터</strong>: 즉시 차단되지 않은 프롬프트 텍스트 (사용자 식별 정보 미포함)</p>
              <p style={{ marginTop: '0.3rem' }}><strong>외부 전송</strong>: 없음</p>
              <p style={{ marginTop: '0.3rem' }}><strong>검열 기록</strong>: 프롬프트 원문 없이 해시와 판정 정보만 최대 30일 보관</p>
            </div>
            <p style={{ marginTop: '1rem' }}>
              향후 외부 업체에 개인정보 처리 업무를 위탁하는 경우 수탁자와 위탁 업무의 내용,
              전송 항목 및 보관 기간을 본 방침에 공개하고 필요한 보호 조치를 적용합니다.
            </p>
          </Section>

          <Section title="제6조 (정보주체의 권리·의무 및 행사 방법)">
            정보주체는 본 서비스에 대해 언제든지 다음의 권리를 행사할 수 있습니다:
            <ul style={ulStyle}>
              <li>개인정보 열람 요구</li>
              <li>개인정보 정정·삭제 요구</li>
              <li>개인정보 처리 정지 요구</li>
              <li>개인정보 처리에 대한 동의 철회</li>
            </ul>
            <p style={{ marginTop: '1rem' }}>
              위 권리는 마이페이지에서 직접 행사하실 수 있습니다 (이메일 변경, 비밀번호 변경, 계정 삭제).
              그 밖의 요청은 제9조의 개인정보 보호책임자에게 서면, 전자우편을 통하여 하실 수 있으며,
              본 서비스는 이에 대해 지체 없이 조치하겠습니다.
            </p>
            <p style={{ marginTop: '0.75rem' }}>
              만 14세 미만 아동의 개인정보는 처리하지 않습니다. 만 14세 미만 아동임이 확인된 경우
              해당 계정은 즉시 삭제됩니다.
            </p>
          </Section>

          <Section title="제7조 (개인정보의 파기)">
            본 서비스는 개인정보 보유 기간이 경과하거나 처리 목적이 달성된 경우 지체 없이 개인정보를 파기합니다.
            <ul style={ulStyle}>
              <li><strong>파기 절차</strong>: 회원 탈퇴 시점부터 데이터베이스에서 즉시 삭제</li>
              <li><strong>파기 방법</strong>: 전자적 파일 형태의 정보는 복구 및 재생할 수 없는 기술적 방법으로 삭제</li>
            </ul>
          </Section>

          <Section title="제8조 (개인정보의 안전성 확보 조치)">
            본 서비스는 개인정보의 안전성 확보를 위해 다음과 같은 조치를 취하고 있습니다:
            <ul style={ulStyle}>
              <li><strong>비밀번호 암호화</strong>: bcrypt 해시 알고리즘으로 단방향 암호화 저장</li>
              <li><strong>세션 보안</strong>: JWT(ES256) 기반 세션 관리, HttpOnly 쿠키 사용</li>
              <li><strong>접근 제어</strong>: 데이터베이스 접근 제한, 관리자 권한 분리</li>
              <li><strong>네트워크 보안</strong>: Rate Limiting, fail2ban 기반 침입 차단</li>
              <li>
                <strong>이미지 보안</strong>: 로그인 사용자와 생성 작업 소유자가 일치할 때만 전달하며,
                브라우저 URL에 GPU 노드·파일명·프롬프트를 노출하지 않음
              </li>
            </ul>
          </Section>

          <Section title="제9조 (개인정보 보호책임자)">
            본 서비스의 개인정보 처리에 관한 업무를 총괄해서 책임지고, 개인정보 처리와 관련한
            정보주체의 불만 처리 및 피해 구제 등을 위하여 아래와 같이 개인정보 보호책임자를
            지정하고 있습니다.
            <div
              style={{
                marginTop: '0.75rem',
                padding: '0.85rem 1rem',
                borderRadius: '10px',
                background: 'rgba(10, 8, 20, 0.4)',
                border: '1px solid var(--border-subtle)',
                fontSize: '0.88rem',
              }}
            >
              <p><strong>개인정보 보호책임자</strong>: FLUCTION 운영자</p>
              <p style={{ marginTop: '0.3rem' }}><strong>소속</strong>: 학교 학술 프로젝트 팀</p>
              <p style={{ marginTop: '0.3rem' }}><strong>문의</strong>: 서비스 내 마이페이지를 통해 요청</p>
            </div>
          </Section>

          <Section title="제10조 (자동 수집 장치의 설치·운영 및 거부)">
            본 서비스는 이용자 인증을 위해 세션 쿠키(session)를 사용합니다.
            <ul style={ulStyle}>
              <li><strong>쿠키 명</strong>: <code style={codeStyle}>session</code></li>
              <li><strong>목적</strong>: 로그인 세션 유지 (JWT 토큰)</li>
              <li><strong>유효 기간</strong>: 24시간</li>
              <li><strong>속성</strong>: HttpOnly, Secure (HTTPS 환경)</li>
            </ul>
            <p style={{ marginTop: '1rem' }}>
              브라우저 설정에서 쿠키 저장을 거부할 수 있으나, 쿠키를 거부하는 경우 로그인이 필요한
              서비스를 이용하실 수 없습니다.
            </p>
          </Section>

          <Section title="제11조 (정보주체의 권익 침해에 대한 구제 방법)">
            정보주체는 개인정보 침해로 인한 구제를 받기 위하여 아래 기관에 분쟁 해결이나 상담 등을
            신청할 수 있습니다:
            <ul style={ulStyle}>
              <li>개인정보분쟁조정위원회: (국번없이) 1833-6972 / www.kopico.go.kr</li>
              <li>개인정보침해신고센터: (국번없이) 118 / privacy.kisa.or.kr</li>
              <li>대검찰청 사이버수사과: (국번없이) 1301 / www.spo.go.kr</li>
              <li>경찰청 사이버수사국: (국번없이) 182 / ecrm.cyber.go.kr</li>
            </ul>
          </Section>

          <Section title="제12조 (개인정보처리방침의 변경)">
            본 개인정보처리방침은 시행일로부터 적용되며, 법령 및 방침에 따른 변경 내용의 추가, 삭제 및
            정정이 있는 경우에는 변경 사항의 시행 7일 전부터 서비스 내 공지를 통하여 고지할 것입니다.
          </Section>

          <div
            style={{
              marginTop: '3rem',
              padding: '1.5rem',
              borderRadius: '12px',
              background: 'rgba(139, 92, 246, 0.06)',
              border: '1px solid rgba(139, 92, 246, 0.15)',
              textAlign: 'center',
            }}
          >
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '0.75rem' }}>
              관련 문서
            </p>
            <div style={{ display: 'flex', justifyContent: 'center', gap: '1.5rem', flexWrap: 'wrap' }}>
              <Link
                href="/terms"
                style={{
                  color: 'var(--accent-violet-glow)',
                  textDecoration: 'none',
                  fontSize: '0.9rem',
                }}
              >
                이용약관
              </Link>
              <Link
                href="/"
                style={{
                  color: 'var(--accent-violet-glow)',
                  textDecoration: 'none',
                  fontSize: '0.9rem',
                }}
              >
                ← 메인으로
              </Link>
            </div>
          </div>
        </div>
      </main>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section
      className="glass-card"
      style={{
        padding: '1.75rem',
        marginBottom: '1.25rem',
        lineHeight: 1.7,
        color: 'var(--text-secondary)',
        fontSize: '0.93rem',
      }}
    >
      <h2
        style={{
          fontFamily: 'var(--font-body)',
          fontSize: '1.05rem',
          fontWeight: 700,
          marginBottom: '0.85rem',
          color: 'var(--text-primary)',
        }}
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

const ulStyle: React.CSSProperties = {
  paddingLeft: '1.2rem',
  marginTop: '0.5rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.4rem',
};

const codeStyle: React.CSSProperties = {
  padding: '0.1rem 0.4rem',
  borderRadius: '4px',
  background: 'rgba(10, 8, 20, 0.6)',
  fontSize: '0.85em',
  fontFamily: 'monospace',
};
