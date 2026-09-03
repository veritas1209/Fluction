// app/terms/page.tsx
// 이용약관 페이지

import Navbar from '@/components/Navbar';
import CosmicBackground from '@/components/CosmicBackground';
import Link from 'next/link';

export const metadata = {
  title: 'FLUCTION 이용약관',
};

export default function TermsPage() {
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
              fontSize: 'clamp(2rem, 5vw, 3rem)',
              marginBottom: '0.5rem',
            }}
          >
            TERMS OF SERVICE
          </h1>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
            이용약관
          </p>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '3rem' }}>
            최종 수정일: 2026년 9월 3일 · 버전 2026-09-03
          </p>

          <Section title="제1조 (목적)">
            본 약관은 FLUCTION(이하 &ldquo;서비스&rdquo;)이 제공하는 AI 이미지 생성 서비스의 이용과 관련하여
            서비스와 이용자의 권리, 의무 및 책임 사항을 규정함을 목적으로 합니다.
          </Section>

          <Section title="제2조 (서비스의 정의)">
            본 서비스는 이용자가 입력한 프롬프트(텍스트)를 기반으로 인공지능 모델(FLUX.2)을 이용하여
            이미지를 생성하는 서비스입니다. 본 서비스는 학술 및 연구 목적으로 운영되며,
            상업적 운영을 목적으로 하지 않습니다.
          </Section>

          <Section title="제3조 (이용 자격)">
            <ul style={ulStyle}>
              <li>본 서비스는 만 14세 이상만 이용 가능합니다.</li>
              <li>이용자는 회원가입 시 정확한 정보를 제공해야 합니다.</li>
              <li>타인의 정보를 도용하거나 허위 정보를 제공한 경우 이용이 제한될 수 있습니다.</li>
            </ul>
          </Section>

          <Section title="제4조 (AI 생성물의 라벨링)">
            <p>
              본 서비스는 「인공지능 발전과 신뢰 기반 조성에 관한 기본법」(AI 기본법) 제31조에 따라
              생성된 모든 이미지에 다음과 같은 라벨을 적용합니다:
            </p>
            <ul style={ulStyle}>
              <li><strong>가시 워터마크</strong>: 이미지 우측 하단에 &ldquo;FLUCTION AI&rdquo; 표시</li>
              <li><strong>메타데이터</strong>: PNG 파일에 AI 생성 정보 임베드</li>
              <li><strong>UI 표시</strong>: 서비스 화면 내 &ldquo;AI로 생성됨&rdquo; 안내</li>
              <li><strong>비가시 디지털 워터마크</strong>: 픽셀 단위에 추적 가능한 정보 임베드</li>
            </ul>
            <p style={{ marginTop: '1rem' }}>
              <strong style={{ color: '#fca5a5' }}>이용자는 위 라벨을 임의로 제거하거나 훼손할 수 없습니다.</strong>
              {' '}이를 위반할 경우 관련 법령에 따른 제재를 받을 수 있습니다.
            </p>
            <p style={{ marginTop: '1rem' }}>
              이용자가 입력한 프롬프트와 생성 설정, 썸네일은 생성 기록으로 자동 저장되며
              최대 7일 또는 이용자가 직접 삭제할 때까지 보관됩니다. 원본 이미지는
              GPU 서버에 일시적으로만 저장되며, 일정 시간 후 자동 삭제됩니다.
            </p>
          </Section>

          <Section title="제5조 (금지 행위)">
            이용자는 다음 행위를 해서는 안 됩니다:
            <ul style={ulStyle}>
              <li>성적이거나 외설적인 컨텐츠 생성</li>
              <li>아동·청소년 관련 부적절한 컨텐츠 생성 (절대 금지)</li>
              <li>실존 인물의 동의 없는 초상권 침해 (특히 딥페이크)</li>
              <li>폭력적이거나 잔혹한 컨텐츠 생성</li>
              <li>혐오·차별·괴롭힘 표현이 포함된 컨텐츠 생성</li>
              <li>타인의 저작권, 상표권 등 지식재산권을 침해하는 컨텐츠 생성</li>
              <li>허위 정보 유포 또는 사기에 사용될 컨텐츠 생성</li>
              <li>본 서비스의 안전 장치 우회 시도 (자동화 도구, 어뷰징 등)</li>
              <li>워터마크/라벨의 임의 제거·변경</li>
            </ul>
          </Section>

          <Section title="제6조 (안전 장치 및 컨텐츠 검열)">
            <p>
              본 서비스는 부적절한 컨텐츠 생성을 방지하기 위해 다음의 안전 장치를 운영합니다:
            </p>
            <ul style={ulStyle}>
              <li>관리자가 설정한 단어별 가중치 기반 프롬프트 사전 검사</li>
              <li>로컬 위험 점수가 검토 기준 이상인 경우 자체 운영 Qwen3Guard 추가 검사</li>
              <li>생성 이미지에 대한 워터마크 및 메타데이터 적용</li>
            </ul>
            <p style={{ marginTop: '1rem' }}>
              일반적인 요청은 가중치 검사만 수행합니다. 로컬 위험 점수가 운영자가 정한 검토 기준
              이상인 경우에만 프롬프트를 자체 GPU 서버에 상주하는 Qwen3Guard가 추가 분류합니다.
              프롬프트는 이 검열을 위해 외부 사업자에게 전송되지 않습니다. 검열 기록에는 원문 대신
              해시와 판정 정보만 최대 30일 보관되며, 생성 기록은 제13조에 따라 별도로 보관됩니다.
            </p>
            <p style={{ marginTop: '1rem' }}>
              안전 장치가 모든 부적절한 컨텐츠를 완벽히 차단할 수는 없으며, 이용자가 본 약관을
              위반하여 생성한 컨텐츠로 인한 책임은 전적으로 이용자에게 있습니다.
            </p>
          </Section>

          <Section title="제7조 (생성물의 권리 및 책임)">
            <ul style={ulStyle}>
              <li>이용자가 생성한 이미지의 사용에 대한 모든 권리와 책임은 이용자 본인에게 있습니다.</li>
              <li>생성된 이미지를 이용하여 발생한 법적 분쟁, 손해배상, 형사 처벌 등의 책임은
                  본 서비스가 부담하지 않습니다.</li>
              <li>본 서비스는 생성 이미지의 품질, 정확성, 적합성을 보장하지 않습니다.</li>
              <li>생성된 이미지가 의도치 않게 실존 인물, 상표, 저작물과 유사할 수 있으며,
                  이로 인한 분쟁은 이용자가 직접 해결해야 합니다.</li>
            </ul>
          </Section>

          <Section title="제8조 (사용량 제한)">
            <ul style={ulStyle}>
              <li>일반 이용자는 1일 10장까지 이미지를 생성할 수 있습니다 (한국 표준시 기준 자정 리셋).</li>
              <li>Pro 이용자는 1일 50장, 동시에 2건까지 생성할 수 있으며 우선 대기열이 적용됩니다.</li>
              <li>일반 이용자는 동시에 1건의 이미지 생성만 처리됩니다.</li>
              <li>위 제한은 서비스 운영 정책에 따라 변경될 수 있습니다.</li>
            </ul>
          </Section>

          <Section title="제9조 (개인정보)">
            <p>
              본 서비스는 「개인정보 보호법」에 따라 이용자의 개인정보를 보호하기 위해 노력하며,
              개인정보의 수집·이용·보관·파기 등 처리에 관한 자세한 사항은
              {' '}
              <Link href="/privacy" style={{ color: 'var(--accent-violet-glow)', textDecoration: 'underline' }}>
                개인정보처리방침
              </Link>
              에서 확인하실 수 있습니다.
            </p>
          </Section>

          <Section title="제10조 (계정 정지 및 삭제)">
            <p>
              본 서비스는 다음의 경우 이용자의 계정을 정지하거나 삭제할 수 있습니다:
            </p>
            <ul style={ulStyle}>
              <li>본 약관 또는 관련 법령을 위반한 경우</li>
              <li>제5조에서 정한 금지 행위를 한 경우</li>
              <li>서비스 운영을 방해하거나 다른 이용자에게 피해를 주는 경우</li>
              <li>장기간 미사용 (1년 이상)</li>
            </ul>
            <p style={{ marginTop: '1rem' }}>
              이용자는 마이페이지에서 언제든지 계정을 직접 삭제할 수 있습니다.
            </p>
          </Section>

          <Section title="제11조 (면책 조항)">
            <ul style={ulStyle}>
              <li>본 서비스는 학술 및 연구 목적의 무료 서비스로, 24시간 안정적 운영을 보장하지 않습니다.</li>
              <li>서버 장애, 네트워크 문제, 천재지변 등으로 인한 서비스 중단에 대해 책임지지 않습니다.</li>
              <li>AI 모델의 출력 결과는 예측이 불가능하며, 결과물의 정확성·적합성을 보장하지 않습니다.</li>
              <li>본 서비스는 이용자가 생성한 컨텐츠를 검토할 의무가 없으며, 이용자의 약관 위반으로
                  발생한 모든 법적 책임은 이용자에게 있습니다.</li>
            </ul>
          </Section>

          <Section title="제12조 (약관의 변경)">
            <p>
              본 약관은 관련 법령 변경 또는 서비스 정책 변경에 따라 수정될 수 있습니다.
              변경 시에는 서비스 내 공지를 통해 안내드립니다.
              변경된 약관은 공지 후 7일이 경과한 시점부터 효력을 가집니다.
            </p>
          </Section>

          <Section title="제13조 (생성 기록 보관)">
            본 서비스는 이용자가 생성한 이미지의 기록을 다음과 같은 조건으로 보관합니다:
            <ul style={ulStyle}>
              <li><strong>보관 항목</strong>: 프롬프트 텍스트, 생성 설정(비율/품질/steps/seed),
                  생성 시각, 썸네일 이미지(200×200)</li>
              <li><strong>저장 안 함</strong>: 원본 이미지 (썸네일만 저장)</li>
              <li><strong>보관 위치</strong>: 본 서비스가 운영하는 데이터베이스</li>
              <li><strong>보관 기간</strong>: 최대 7일 (이후 자동 삭제)</li>
              <li><strong>보관 한도</strong>: 이용자당 최대 30개 (초과 시 가장 오래된 기록부터 삭제)</li>
              <li><strong>접근 권한</strong>: 본인만 조회 가능. 다른 이용자의 기록은 열람할 수 없음</li>
              <li><strong>삭제 권리</strong>: 마이히스토리 페이지에서 언제든 개별 또는 전체 삭제 가능</li>
              <li><strong>회원 탈퇴 시</strong>: 모든 기록 즉시 삭제</li>
            </ul>
            <p style={{ marginTop: '1rem' }}>
              생성 직후 원본 이미지는 작업 ID와 회원 ID를 연결한 접근 정보로 보호됩니다.
              해당 정보와 GPU 서버의 원본 이미지는 최대 1시간 보관되며, 로그인한 생성자 본인만
              조회할 수 있습니다. 관리자도 다른 이용자의 원본 이미지를 일반 이미지 API로 열람할 수 없습니다.
            </p>
          </Section>

          <Section title="제14조 (컨텐츠 검열 시스템)">
            본 서비스는 부적절한 컨텐츠 생성을 방지하기 위해 다음의 검열 시스템을 운영합니다:
            <ul style={ulStyle}>
              <li><strong>가중치 기반 로컬 검사</strong>: 관리자가 단어별 위험 점수와 차단 기준을 실시간 관리</li>
              <li><strong>자체 운영 Qwen3Guard 연동</strong>: 로컬 점수가 검토 기준 이상인 요청만 추가 분류</li>
              <li><strong>AI 모델 자체 안전 장치</strong>: FLUX.2 모델 내장 안전 정렬</li>
            </ul>
            <p style={{ marginTop: '1rem' }}>
              낮은 위험 점수의 일반 요청은 AI 분류를 생략합니다. 로컬 검사 결과가 검토 기준 이상인
              경우에만 자체 운영 Qwen3Guard가 프롬프트를 분류하며, <strong>Safe</strong>와
              <strong> Controversial</strong> 판정은 생성을 허용하고 <strong>Unsafe</strong> 판정만 차단합니다.
            </p>
          </Section>

          <Section title="제15조 (준거법 및 분쟁 해결)">
            본 약관은 대한민국 법률에 따라 해석되며, 본 서비스와 이용자 간 분쟁은
            대한민국 법원을 관할 법원으로 합니다.
          </Section>

          <div
            style={{
              marginTop: '4rem',
              padding: '1.5rem',
              borderRadius: '12px',
              background: 'rgba(139, 92, 246, 0.06)',
              border: '1px solid rgba(139, 92, 246, 0.15)',
              textAlign: 'center',
            }}
          >
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              본 서비스는 학교 학술 프로젝트의 일환으로 운영됩니다.
            </p>
            <Link
              href="/"
              style={{
                display: 'inline-block',
                marginTop: '1rem',
                color: 'var(--accent-violet-glow)',
                textDecoration: 'none',
                fontSize: '0.9rem',
              }}
            >
              ← 메인으로 돌아가기
            </Link>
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
        fontSize: '0.95rem',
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
