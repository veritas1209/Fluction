from pathlib import Path
from xml.sax.saxutils import escape
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, KeepTogether
from reportlab.platypus.tableofcontents import TableOfContents
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from pypdf import PdfReader

ROOT = Path(__file__).resolve().parent
OUT = ROOT / 'output' / 'pdf'
OUT.mkdir(parents=True, exist_ok=True)
pdfmetrics.registerFont(TTFont('MG', r'C:\Windows\Fonts\malgun.ttf'))
pdfmetrics.registerFont(TTFont('MGB', r'C:\Windows\Fonts\malgunbd.ttf'))
pdfmetrics.registerFontFamily('MG', normal='MG', bold='MGB')
WIDTH = A4[0] - 40 * mm
INK = colors.HexColor('#202020')
GRAY = colors.HexColor('#eeeeee')
LINE = colors.HexColor('#909090')
S = {
 'cover': ParagraphStyle('cover', fontName='MGB', fontSize=23, leading=37, alignment=TA_CENTER, textColor=INK),
 'subtitle': ParagraphStyle('subtitle', fontName='MG', fontSize=12, leading=21, alignment=TA_CENTER, textColor=INK),
 'h1': ParagraphStyle('h1', fontName='MGB', fontSize=16, leading=25, spaceAfter=14, keepWithNext=True, textColor=INK),
 'h2': ParagraphStyle('h2', fontName='MGB', fontSize=11.7, leading=19, spaceBefore=13, spaceAfter=7, keepWithNext=True, textColor=INK),
 'body': ParagraphStyle('body', fontName='MG', fontSize=10, leading=17.5, wordWrap='CJK', spaceAfter=7, textColor=INK),
 'note': ParagraphStyle('note', fontName='MG', fontSize=9, leading=15, wordWrap='CJK', spaceAfter=7, textColor=colors.HexColor('#555555')),
 'cell': ParagraphStyle('cell', fontName='MG', fontSize=9.1, leading=14.5, wordWrap='CJK', textColor=INK),
 'th': ParagraphStyle('th', fontName='MGB', fontSize=9.2, leading=15, wordWrap='CJK', textColor=INK),
 'code': ParagraphStyle('code', fontName='MG', fontSize=8.5, leading=14, wordWrap='CJK', leftIndent=9, rightIndent=9, spaceAfter=7, backColor=colors.HexColor('#f5f5f5')),
}
story = []
def para(text, style='body'):
    return Paragraph(escape(text).replace('\n', '<br/>'), S[style])
def body(text): story.append(para(text))
def note(text): story.append(para(text, 'note'))
def h2(text): story.append(para(text, 'h2'))
def chapter(num, title):
    story.append(PageBreak())
    story.append(para(f'{num}. {title}', 'h1'))
def table(headers, rows, widths=None):
    sizes = [WIDTH / len(headers)] * len(headers) if widths is None else [WIDTH * x / sum(widths) for x in widths]
    data = [[para(x, 'th') for x in headers]] + [[para(str(x), 'cell') for x in row] for row in rows]
    t = Table(data, colWidths=sizes, repeatRows=1, hAlign='LEFT')
    t.setStyle(TableStyle([
      ('GRID',(0,0),(-1,-1),0.4,LINE),('BACKGROUND',(0,0),(-1,0),GRAY),('VALIGN',(0,0),(-1,-1),'TOP'),
      ('LEFTPADDING',(0,0),(-1,-1),7),('RIGHTPADDING',(0,0),(-1,-1),7),
      ('TOPPADDING',(0,0),(-1,-1),6),('BOTTOMPADDING',(0,0),(-1,-1),6),
    ]))
    story.extend([t, Spacer(1, 8)])
def steps(items):
    for i, item in enumerate(items, 1): body(f'{i}) {item}')
def package(title, purpose, tasks, outputs, gate):
    h2(title)
    body('가. 추진 목적: ' + purpose)
    for i, task in enumerate(tasks, 1): body(f'나-{i}. 수행 사항: {task}')
    body('다. 산출물: ' + outputs)
    body('라. 완료 기준: ' + gate)

class Report(SimpleDocTemplate):
    def afterFlowable(self, flowable):
        if isinstance(flowable, Paragraph) and flowable.style.name == 'h1':
            text = flowable.getPlainText()
            key = 'section-' + text.split('.')[0]
            self.canv.bookmarkPage(key)
            self.canv.addOutlineEntry(text, key, 0, False)
            self.notify('TOCEntry', (0, text, self.page, key))

def footer(c, doc):
    if doc.page == 1: return
    c.saveState()
    c.setFont('MG', 8)
    c.setFillColor(colors.HexColor('#666666'))
    c.drawString(20*mm, A4[1]-12*mm, 'FLUCTION | 프라이빗 클라우드 기반 AI 이미지 생성 서비스')
    c.setStrokeColor(colors.HexColor('#bbbbbb'))
    c.setLineWidth(0.4)
    c.line(20*mm, 15*mm, A4[0]-20*mm, 15*mm)
    c.drawString(20*mm, 10*mm, '상세 구축·개발 계획서(안) | 계획 및 검증 기준')
    c.drawRightString(A4[0]-20*mm, 10*mm, str(doc.page))
    c.restoreState()

story.extend([Spacer(1, 40*mm), para('프라이빗 클라우드 기반\nAI 이미지 생성 서비스', 'cover'), Spacer(1, 8*mm),
              para('FLUCTION\n상세 구축·개발 계획서(안)', 'cover'), Spacer(1, 18*mm)])
table(['항목','내용'],[
 ['교과목','프라이빗 클라우드 구축 운영'],['참여자','김하진 · 임수홍 · 김영현 · 이연웅'],
 ['문서 기준','기초 이미지 생성 기능 및 기본 UI 개편 단계에서의 후속 개발계획'],
 ['역할 기준','김하진: 총괄·보안·통합·검열·생성 큐 / 김영현: 화면·회원 / 이연웅: 데이터·크레딧·이미지 AI / 임수홍: 복구·원본·운영'],
 ['작성일·판본','2026. 10. 2. / 상세 초안 1.0'],
], [1,4])
story.append(PageBreak())
story.append(para('문서 이용 및 검토 기준', 'h1'))
body('본 계획서는 교수자 검토, 팀원 역할 검토, 단계별 구현 및 시험, 운영 인계에 공통으로 사용할 수 있도록 작성한다. 기능별 개요만 나열하지 않고 입력·처리·저장·출력, 실패 시 조치, 작업 산출물 및 완료 기준을 함께 제시한다.')
table(['표기 구분','의미','적용 원칙'],[
 ['기초 기능','계획의 출발점으로 인정하는 기존 기능','이미지 생성·회원·기록·기본 UI를 활용하며 세부 정상 여부는 1단계에서 확인'],
 ['확정 정책','대화에서 결정되고 저장소와 대조한 제품 정책','가격·검열·보관 규칙의 기준값으로 사용'],
 ['목표 설계','후속 개발에서 구현·검증할 상세 구조','현재 완료 상태로 단정하지 않으며 구현 후 시험 증빙을 확보'],
 ['권고·확장','현재 필수 범위 밖의 개선안','GPU 증설, 별도 볼륨, 실제 결제 등은 승인·자원 확보 후 착수'],
 ['미확정','추가 확인 또는 팀 협의가 필요한 사항','실제 날짜·운영 실측값 등은 확정 전 공란 대신 미확정으로 표시'],
], [1,2,3])
body('현재 저장소의 구체적인 구현을 목표 설계의 참고자료로 활용하되, 계획 착수 당시 해당 기능이 이미 개발되었다고 기재하지 않는다. 실제 완료 여부는 실행 로그, 시험 결과, 배포 식별자와 대조하여 별도 결과 보고서에 기록한다.')
body('자료 우선순위는 명시적으로 확정한 정책, 해당 정책을 구현한 코드, 최근 운영 문서, 과거 운영 문서 순으로 적용한다. 서로 상충하는 내용은 최신 코드를 그대로 확정하지 않고 제품 정책과 대조하여 검토 항목으로 남긴다.')
note('주요 대조 사례: 선정성 합산 10점 차단은 사용하지 않으며 선정성 분류 15점 차단을 적용한다. 과거 검열 점수에 따른 AI 검토 생략은 사용하지 않는다. 과거 횟수 한도 설명은 크레딧 원장 설계와 구분한다. 단기 GPU 파일 접근과 장기 원본 보관도 서로 다른 기능이다.')
story.append(PageBreak())
story.append(para('목차', 'h1'))
toc = TableOfContents()
toc.levelStyles = [ParagraphStyle('toc0', fontName='MG', fontSize=10, leading=18, spaceBefore=5, leftIndent=0, firstLineIndent=0)]
story.append(toc)

chapter(1, '추진 개요 및 사업 범위')
h2('1.1 추진 배경')
body('본 프로젝트는 자체 프라이빗 클라우드와 물리 GPU 서버를 결합하여 웹 기반 AI 이미지 생성 서비스를 구성하는 것을 목적으로 한다. 텍스트 생성 기능을 기반으로 img2img AI 이미지 생성을 주요 추가 기능으로 추진하고, 인증·검열·대기열·사용량·결과 보관·복구를 통합한다.')
body('기초 단계에서는 사용자가 프롬프트를 입력하여 이미지를 생성하고 결과를 조회할 수 있는 기능을 활용한다. 후속 단계에서는 부적절한 요청 처리의 일관성, 모바일 화면 전환에 따른 작업 유실, 기술적 실패와 비용 차감의 불일치, 원본 이미지 보관 부족 등 서비스 운영상의 문제를 개선한다.')
h2('1.2 추진 목표')
table(['목표','추진 내용','검증 방법'],[
 ['안전한 생성','선정성 규칙 및 로컬 AI 검열을 생성 전에 수행','허용·차단·장애 사례의 판정 및 차감 여부 시험'],
 ['img2img','참조 이미지와 수정 지시를 결합한 AI 이미지 생성','원본 특징·변경 지시 반영 및 FAST·ADVANCED 비교'],
 ['비용 일관성','서버 견적, 예약, 확정, 반환의 원장 관리','중복 요청·동시 요청·중간 종료 시험'],
 ['연속 이용','브라우저 종료와 무관한 서버 작업 진행','화면 복귀·새로고침·네트워크 단절 시험'],
 ['결과 보존','소유자 기반 원본 보관·다운로드','보관 만료·용량 부족·백업 복원 시험'],
 ['운영 가능성','서버 상태·큐·DB·GPU 및 백업 감시','정상·경고·복구 경보의 전달 확인'],
], [1,3,3])
h2('1.3 포함 범위와 제외 범위')
body('필수 범위에는 텍스트 생성과 주요 추가 기능인 img2img, 로컬 프롬프트 검열, 회원·계정 복구, 크레딧·PRO 권한, 기록·원본 보관, 생성 대기열·복구, 사용자 화면, 보안·배포·백업 및 모니터링을 포함한다. 각 항목은 구현과 시험을 한 작업 단위로 관리한다.')
body('GPU 서버 증설, 고가용성 클러스터 구축, 결제대행사 연동, 현금 환불 체계, 별도 원본 저장 볼륨 및 외부 객체 저장소는 확장 범위로 분리한다. 현재 장비에서 구현 가능한 안정화를 우선하며, 확장 기능의 표시 화면과 실제 운영 기능을 혼동하지 않는다.')
h2('1.4 기반 환경 및 확인 필요사항')
body('물리 장비는 OpenStack 제어·컴퓨트 노드와 GPU 서버로 구분하며 RTX 5090 두 장을 기준으로 한다. Web·DB·LB·모니터링은 논리적 역할로서 가상머신 수와 물리 장비 수는 구분한다. 과거 자원·여유 용량·성능·응답시간은 착수 시 재측정한다. 30초 내 생성은 사용자 경험 목표이며 모든 모델·해상도·스텝의 보장 시간이 아니다.')

chapter(2, '요구사항 및 제품 정책')
h2('2.1 기능 요구사항')
table(['식별자','요구사항','핵심 조건'],[
 ['FR-01','회원가입·로그인','이메일 필수, 입력 검증, 비밀번호 해시, 사용자 세션 확인'],
 ['FR-02','계정 복구','이메일 기반 아이디 안내·비밀번호 재설정, 코드 만료·재사용 방지'],
 ['FR-03','텍스트 이미지 생성','프롬프트·모델·비율·해상도·Steps·Seed 검증'],
 ['FR-04','img2img AI 이미지 생성','참조 이미지+수정 지시, 드래그·파일 선택·클립보드, 15 MiB 및 16 MP 제한'],
 ['FR-05','프롬프트 검열','선정성 15점 즉시 차단, 나머지 Qwen 검토'],
 ['FR-06','모델 접근 제어','FAST 전체 계정, ADVANCED 활성 PRO 또는 관리자'],
 ['FR-07','서버 크레딧 견적','모델·스텝·해상도·참조 이미지·길이를 정수 비용으로 계산'],
 ['FR-08','지갑·원장 관리','일일 지급, PRO 지급·만료, 예약·확정·반환 및 멱등 처리'],
 ['FR-09','대기 및 복구','작업 ID, 서버 상태 조회, 순수 대기 60초 초과 안내'],
 ['FR-10','기록·원본 제공','요청 소유자 확인, 사용 크레딧 및 만료일 표시'],
 ['FR-11','관리자 기능','사용자·PRO·검열 정책·경보 관리와 조치 이력'],
 ['FR-12','구매 안내','PRO 및 충전 상품 표시, 결제 준비 중 고지'],
], [1,2,4])
h2('2.2 비기능 요구사항')
table(['식별자','영역','검증 기준'],[
 ['NFR-01','보안','다른 계정의 이미지·지갑·작업·관리자 기능 접근 거부'],
 ['NFR-02','정합성','동일 요청 재시도와 중복 완료 처리로 잔액·기록이 중복 변하지 않음'],
 ['NFR-03','복구성','Web·LB 재시작 및 브라우저 단절 후 기존 작업 추적 가능'],
 ['NFR-04','성능','검열·대기·생성·저장 시간을 분리 측정하고 병목을 식별'],
 ['NFR-05','사용성','모바일 생성 대기 화면의 깜박임·넘침·오입력 방지'],
 ['NFR-06','보존성','원본 보관 정책과 파일 삭제·DB 만료를 일치시킴'],
 ['NFR-07','운영성','경보·백업·로그·배포 식별자와 변경 이력 확인 가능'],
 ['NFR-08','개인정보 최소화','인증키·메일 코드·비밀번호 및 불필요한 프롬프트 로그 미기록'],
], [1,1.3,4])
h2('2.3 확정 정책 요약')
body('일반 계정의 일일 지급량은 1,000 C이며 다음 한국 표준시 자정에 소멸한다. PRO는 유효한 월간 활성화·갱신·재가입마다 50,000 C를 지급하며 활성 기간에는 일일 3,000 C를 적립한다. 관리자 수동 부여를 기준으로 하고 자동 결제·자동 갱신은 포함하지 않는다.')
body('FAST는 8스텝 고정·100 C, ADVANCED는 10~40스텝 중 28스텝까지 150 C이며 28스텝 초과분에 스텝당 10 C를 추가한다. 높은 해상도 30 C, 참조 이미지 편집 30 C, 앞뒤 공백 제거 후 1,000자 이상 프롬프트 20 C를 각각 가산한다. 최대 길이는 2,000자이다.')
body('결과 불만족은 기술적 실패와 구분한다. 정상적으로 제공된 결과에 대한 주관적 불만족은 자동 반환 사유가 아니다. 생성 또는 결과 제공 과정의 확인된 기술적 실패는 전액 반환 대상으로 처리하되, 단순 시간 경과나 조회 기록 없음만으로 실패를 단정하지 않는다.')
h2('2.4 요구사항 변경 통제')
steps(['변경 요청에 대상 기능·정책·이유·영향받는 화면·API·데이터를 기록한다.', '하진이 보안·통합 영향을 검토하고 해당 영역 담당자가 구현·시험 영향을 제시한다.', '확정 정책을 변경하는 경우 정책 판본과 견적 스냅샷의 호환성을 검토한다.', '합의된 변경은 요구사항표·시험표에 함께 반영한다. 문서만 변경하고 코드 또는 UI를 그대로 두는 상태는 완료로 처리하지 않는다.'])

chapter(3, '시스템 구성 및 서비스 처리 흐름')
h2('3.1 논리 구성')
table(['구성요소','역할','주요 연결'],[
 ['사용자 브라우저','입력·첨부·설정·진행상태·결과 표시','HTTPS로 Web에 접근'],
 ['Web / API','인증·검증·검열 호출·견적·결과 제공','MongoDB, 검열 서비스, LB와 내부 통신'],
 ['MongoDB','회원·지갑·원장·생성 요청·기록·접근권','Web만 업무 데이터 변경'],
 ['검열 서비스','Qwen3Guard CPU 추론·검토 큐','내부 인증된 Web 요청 처리'],
 ['LB / 생성 브로커','영속 큐·GPU 배정·상태 조회','SQLite 및 ComfyUI 슬롯과 연결'],
 ['GPU / ComfyUI','워크플로우 실행 및 생성·편집','GPU별 독립 실행 슬롯'],
 ['원본 저장소','검증된 결과 파일·매니페스트 저장','Web 서버 디스크에 우선 구성'],
 ['복구 워커','브라우저 없이 작업 완료·상태 정리','loopback 전용 Web 내부 API'],
 ['모니터링','지표 수집·경보·대시보드','exporter, LB, DB, GPU, Web webhook'],
], [1.4,3,3])
h2('3.2 정상 생성의 종단 간 처리')
steps(['브라우저는 사용자 입력과 공개 설정만 제출한다. 모델 파일 경로, 임의 노드, 내부 토큰은 제출하지 않는다.', 'Web은 로그인·권한·입력 형식·프롬프트 길이·첨부 제한을 확인한다. 부적합한 입력은 검열·차감·GPU 접수 전에 종료한다.', '검열 정책을 적용한다. 선정성 즉시 차단 또는 Qwen Unsafe는 생성하지 않으며 검열 장애는 일시 오류로 처리한다.', 'Web이 정책 판본과 요청 스냅샷으로 비용을 산정하고, 소유자 및 요청 식별자에 연결된 크레딧 예약을 기록한다.', 'LB에 멱등 접수하고 수락된 작업 ID를 생성 요청·원장에 연결한다. 브라우저에는 비동기 접수 및 조회에 필요한 정보만 반환한다.', 'LB는 사용 가능한 GPU 슬롯에 워크플로우를 전달하고 실행 결과를 기록한다. 참조 이미지는 선택된 슬롯으로 전달한다.', '서버 완료 처리에서 결과를 가져와 실제 이미지 디코딩, 파일 저장, 소유자 접근권 및 기록 등록을 확인한다.', '제공 가능한 결과가 등록된 뒤 크레딧을 확정하고, 브라우저 또는 복구 조회에 소유자 전용 이미지 경로를 반환한다.'])
h2('3.3 계층별 완료의 차이')
body('ComfyUI의 생성 완료, LB의 done, Web의 delivered, 브라우저 화면의 표시 완료는 서로 다른 상태이다. GPU가 파일을 생성해도 Web이 파일을 읽지 못하거나 접근권 등록이 실패하면 사용자 제공 완료로 인정할 수 없다. 반대로 브라우저가 일시적으로 끊겼더라도 서버가 원본·접근권·기록을 정상 등록하였다면 작업은 서버에서 완료될 수 있다.')
body('크레딧 확정은 Web의 결과 제공 가능성에 연결한다. 이미 제공 완료된 원본은 브라우저에서 다시 읽기가 가능하여야 하며, 단순 새로고침이나 앱 전환을 새로운 생성 요청으로 취급하지 않는다.')
h2('3.4 신뢰 경계 및 장애 영향')
body('사용자 브라우저는 신뢰할 수 없는 입력원으로 본다. 공개 페이지가 표시하는 권한·금액·작업 상태는 서버 판단을 대체하지 않는다. 내부 서비스도 개별 인증과 응답 검증을 적용하며, 내부망이라는 이유로 관리자 기능이나 결과 원본을 무인증 공개하지 않는다.')
body('Web 또는 MongoDB 장애는 로그인·접수·원장·조회에 영향을 주고, 검열 서비스 장애는 검토가 필요한 신규 생성 접수를 제한한다. GPU 장애는 생성 처리량을 줄이지만 계정·기록 화면은 유지할 수 있다. 모니터링 장애와 업무 서비스 장애는 별도 경보로 분리한다.')

chapter(4, '역할 분류 및 팀 협업 체계')
h2('4.1 고정 역할')
body('김하진은 총괄·보안·시스템 통합에 더하여 프롬프트 검열과 생성 대기열을 담당한다. 요구사항 관리, OpenStack·네트워크·접근권한 점검, 비밀정보 관리, 연동 계약 검토, Qwen 검열·검토 큐 및 GPU 생성 접수·배정 로직을 주관한다. 복구·원본·운영은 임수홍의 담당 범위와 인터페이스를 분리한다.')
h2('4.2 세부 스택 및 담당 경계')
table(['번호·분야','기술 스택','책임 및 담당 경계'],[
 ['① 사용자 화면','Next.js, React, TypeScript, Tailwind CSS','생성·회원·기록 화면, 모바일 대응, 첨부·견적·결과 표시. 서버 권한·가격 산정은 제외'],
 ['② 웹 API·회원','Next.js API, TypeScript, JWT, bcrypt','회원가입·로그인·계정 복구, 생성·조회 API, 인증·소유권 검증. 보안 정책은 하진 검토'],
 ['③ 데이터·크레딧','MongoDB, Mongoose','회원·요청·지갑·원장 구조, 지급·예약·확정·반환, 중복 차감 방지와 인덱스'],
 ['④ 이미지 생성 AI','Python, ComfyUI, PyTorch, FLUX','주요 기능 img2img 및 텍스트 생성 워크플로우, 프로필·모델 설정, 품질·속도 비교'],
 ['⑤ 프롬프트 검열 AI','Python, FastAPI, Transformers, Qwen3Guard','검열 모델 서비스, 정책·판정 연동, 검토 큐, 오탐·미탐 및 응답시간 시험'],
 ['⑥ 대기열·작업 복구','Python, FastAPI, SQLite, HTTP API','김하진: 큐·GPU 배정·ETA / 임수홍: 상태 복구·재확인·완료 워커'],
 ['⑦ 운영·모니터링','Linux, systemd, Prometheus, Grafana 등','임수홍: 원본 보관·서비스 상태·경보·백업·복원·로그·운영 시험 / 하진: 보안·통합 검토'],
], [1.6,2,3.5])
h2('4.3 확정 배정 및 책임 경계')
table(['작업 묶음','포함 분야','담당 상태','주요 연계'],[
 ['A. 웹·사용자 기능','① + ②','김영현','B의 데이터·비용 API, C의 검열·상태 계약'],
 ['B. 데이터·생성 엔진','③ + ④','이연웅','A의 화면·회원 API, C의 검열·큐, D의 복구 계약'],
 ['C. 총괄·보안·검열·큐','공통 환경 + ⑤ + ⑥ 큐','김하진','A의 입력·권한, B의 GPU·원장, D의 복구·운영'],
 ['D. 복구·원본·운영','⑥ 복구 + ⑦','임수홍','C의 작업 상태, B의 데이터·확정, A의 복귀·다운로드'],
], [1.8,1.3,2,2.6])
body('김영현은 사용자 화면·회원 기능, 이연웅은 데이터·크레딧·이미지 생성 AI를 담당한다. 김하진은 검열·생성 큐를 추가 담당하고, 임수홍은 나머지 작업 복구·원본 보관·백업·모니터링 및 운영 시험·문서화를 담당한다. 김하진의 큐는 접수·영속화·GPU 배정·ETA까지이며, 임수홍의 복구는 같은 작업의 재확인·결과 검증·저장·종결을 수행한다. 모든 역할은 후속 개발의 담당 계획으로 기록한다.')
h2('4.4 공동 작업 및 검토 절차')
steps(['구현 담당자는 작업 전 입력·출력·오류·저장 변경을 포함한 짧은 구현 명세를 제출한다.', '다른 묶음 담당자 1명 이상이 API·데이터·사용자 동작 관점에서 검토한다. 보안·공통 서버 변경은 하진이 추가 검토한다.', '병렬 작업은 화면·API·원장·AI·큐 경계를 기준으로 분리한다. 같은 파일을 여러 담당자가 동시에 수정하는 경우 작업 순서를 조정한다.', '통합 시점에 완료 기준과 실제 산출물·시험 결과를 대조한다. 코드 작성 완료만으로 연동·시험 완료를 인정하지 않는다.', '통합 시험·보고서·발표는 공동 수행한다. 각 담당자는 자신의 기능 설명, 실패 조건, 시험 증빙 및 인계 내용을 작성한다.'])

chapter(5, '제1단계: 기초 기능 분석 및 명세 확정')
package('5.1 저장소 및 실행 환경 분석', '기초 기능의 범위와 재현 가능한 실행 환경을 확인하고 후속 개발의 출발점을 고정한다.', [
 '최초 커밋 734e0e2와 기본 UI 개편 범위를 비교하여 회원·생성·기록·관리 화면, 워크플로우, 배포 설정을 분류한다. 실제 파일 차이를 조사하며 없는 기능을 있다고 가정하지 않는다.',
 'Web의 package.json·lockfile, Python requirements, GPU 모델·LoRA 파일의 식별자, systemd unit과 환경 파일 위치를 목록화한다. 비밀 파일은 내용이 아니라 존재·권한·담당자만 기록한다.',
 '운영 환경과 분리된 시험 DB·작업 디렉터리를 정의한다. 분석을 위한 코드 읽기와 운영 데이터를 변경하는 시험을 구분하고, 운영 DB에 시험용 지갑·가상 사용자를 생성하지 않는다.',
 '회원가입→로그인→생성→기록 조회→다운로드의 기초 시나리오를 실행하고 정상·실패·미확인으로 기록한다. GPU·모델 최초 로딩과 예열 후 응답을 분리한다.'
 ], '기초 기능 점검표, 구성 파일 목록, 실행 환경 기록, 기준 커밋 식별자.', '핵심 기능의 위치와 연결을 설명할 수 있고, 재현에 필요한 공개 설정과 보호 대상 비밀값이 구분되어 있어야 한다.')
package('5.2 요구사항·정책·작업 경계 확정', '구현 중 담당자마다 서로 다른 정책을 적용하는 문제를 방지한다.', [
 '모델 권한, Steps 범위, 크레딧 계산, PRO 기간·지급·만료, 검열·보관·반환 기준을 정책표로 고정한다. 각 정책에 필수 시험 식별자를 연결한다.',
 '네 작업 묶음의 주담당은 제4장의 확정 배정을 적용한다. 검토자를 팀 협의로 지정하고 API·DB·AI·운영 파일의 소유 범위를 정의한다. 하진의 총괄·보안·통합 역할은 공통 변경의 조정 권한으로 명시한다.',
 '추가 GPU·별도 디스크·실제 결제·고가용성은 필수 범위에서 분리한다. 미확정 기능은 출시 조건과 선행 자원만 기록하고 임의로 구현 완료 상태로 취급하지 않는다.'
 ], '요구사항 추적표, 정책 판본, 담당·검토 매트릭스, 작업 목록.', '모든 필수 요구사항에 구현 담당 영역·산출물·시험 항목이 존재하며 상충하는 정책이 없어야 한다.')
h2('5.3 분석 결과 기록 형식')
table(['항목','기록 내용'],[
 ['기능 식별','요구사항 ID, 화면·API·데이터·AI 관련 파일'],['현재 판정','정상 / 보완 필요 / 미확인 및 재현 조건'],
 ['후속 작업','수정 대상, 선행 작업, 담당·검토자'],['시험 증빙','환경·일시·입력 유형·예상 결과·실제 결과·판정'],
 ['보안 영향','권한·비밀정보·개인정보·파일·외부 통신 변경 여부'],
], [1,4])
body('예상 결과는 시험 전에 작성한다. 실제 결과는 실행 이후에만 기록하며, 비어 있는 결과를 성공으로 채우지 않는다. 기존 문제를 수정할 경우 수정 전 재현과 수정 후 검증을 동일 조건에서 비교한다.')

chapter(6, '제2단계: 환경·연동 계약 및 기본 보안 구성')
package('6.1 서비스 배치 및 최소 권한 환경', '서비스별 의존성과 쓰기 권한을 명확히 하여 배포·복구 시 영향을 제한한다.', [
 'OpenStack의 Web·DB·LB·모니터링 역할과 물리 GPU 역할을 구성도에 표시한다. DB·LB·ComfyUI·검열·exporter는 일반 사용자에게 직접 공개하지 않는다.',
 'Web·LB·검열·GPU 프로세스를 서비스 계정으로 실행한다. 코드·모델은 읽기 위주, 원본·업로드·브로커 DB·로그만 지정된 경로에 쓰도록 제한한다.',
 'Node와 Python 실행 파일·가상환경 경로를 명시한다. 검열 서비스는 시스템 Python 기반 전용 venv와 CPU용 PyTorch를 사용하며 GPU 생성 환경의 패키지를 임의로 교체하지 않는다.',
 '보호된 환경 파일과 비밀키 경로를 정의하고 서비스 시작 전에 필수값을 검증한다. 모형 설정 파일과 실제 환경 파일을 구분하며 저장소에 실제 인증값을 복사하지 않는다.'
 ], '서비스 배치도, 포트·접근표, 실행 계정·디렉터리 권한표, 공개 환경 템플릿.', 'Web에서 필요한 내부 서비스에만 접근 가능하고 일반 브라우저에서 내부 API·원본 디렉터리에 접근할 수 없어야 한다.')
package('6.2 서비스 계약 및 공통 오류 형식', 'A·B·C·D 묶음의 병렬 개발에서 필드·상태·실패 의미의 불일치를 방지한다.', [
 '공개 profile은 turbo·base-dev, ratio는 1:1·16:9·9:16·4:3·3:4, quality는 low·medium·high로 고정한다. 화면 문구와 내부 식별자를 별도로 관리한다.',
 'requestId는 UUID v4, Web operationId는 해당 요청 ID, LB idempotency_key는 소유자·요청으로부터 도출한 64자리 해시로 정의한다. 작업 ID와 회원 ID를 혼용하지 않는다.',
 '오류 응답에는 안정적인 code와 사용자용 error를 포함한다. 4xx 입력·권한 오류와 5xx 서비스·처리 오류, pending과 terminal을 구분한다.',
 '공개 API에는 GPU 주소·파일명·내부 모델 경로·공유 토큰·원장 내부 스냅샷을 반환하지 않는다. 내부 API 결과도 Web에서 허용 필드로 재구성한다.'
 ], 'API 필드·상태 계약, 오류 코드표, 요청 식별·해시 규칙.', '각 묶음의 mock 시험에서 동일 계약을 사용하고 잘못된 필드·상태가 명시적인 오류로 거절되어야 한다.')
h2('6.3 개발·시험 환경 기본 절차')
steps(['Web lockfile 기준으로 의존성을 설치하고 타입 검사·정적 검사를 수행한다. 설치 과정에서 현재 운영 디렉터리를 덮어쓰지 않는다.', 'LB·검열용 가상환경을 분리하고 requirements에 기록된 버전을 설치한다. 실제 실행 버전과 문서 버전을 대조한다.', '격리 DB와 임시 원본 저장 경로, mock LB·검열을 이용해 API·원장 시험을 먼저 수행한다.', '실제 GPU 시험은 모델 파일·워크플로우·해상도·Steps·Seed를 기록하고 소수의 고정 프롬프트로 수행한다.', '필수 보안 항목의 설정 미비는 경고만 출력하고 계속 실행하지 않고, 해당 서비스 시작 또는 기능 사용을 거부하도록 구현한다.'])

chapter(7, '제3단계: img2img 및 이미지 생성 엔진')
h2('7.1 생성 프로필 명세')
table(['항목','FAST','ADVANCED'],[
 ['내부 식별자','turbo','base-dev'],['기반 모델','FLUX.2-dev 혼합정밀도 모델','동일 기반 모델'],
 ['LoRA','Turbo LoRA / strength 1.0','미적용'],['Steps','8 고정','기본 28 / 10~40 정수'],
 ['guidance·sampler','4.0 / Euler','4.0 / Euler'],['스케줄러','Flux2Scheduler','Flux2Scheduler'],
 ['이용 권한','일반·활성 PRO·관리자','활성 PRO·관리자'],['기본 비용','100 C','28스텝까지 150 C'],
], [1.2,2.3,2.3])
body('FAST와 ADVANCED는 별도 GPU에 한 모델씩 고정 상주하는 구조로 단정하지 않는다. 두 GPU 슬롯은 같은 기반 모델을 활용하며 Web이 요청마다 Turbo LoRA 적용 또는 미적용 워크플로우를 구성한다. 실제 모델 캐시·LoRA 전환 비용은 ComfyUI 실행 상태에 따라 달라지므로 실측한다.')
body('기반 모델 파일은 flux2_dev_fp8mixed.safetensors, text encoder는 mistral_3_small_flux2_bf16.safetensors, VAE는 flux2-vae.safetensors를 참고 구성으로 사용한다. UNETLoader의 weight_dtype는 default로 두어 파일 내 정밀도를 보존한다. 모델·LoRA 파일은 식별자·크기·해시와 라이선스 확인 기록을 확보한 뒤 설치하며 기존 파일을 덮거나 삭제하지 않는다.')
h2('7.2 비율·해상도 프리셋')
table(['비율','낮음','표준','높음'],[
 ['1:1','768 × 768','1024 × 1024','1280 × 1280'],['16:9','1024 × 576','1280 × 720','1536 × 864'],
 ['9:16','576 × 1024','720 × 1280','864 × 1536'],['4:3','1024 × 768','1152 × 864','1408 × 1056'],
 ['3:4','768 × 1024','864 × 1152','1056 × 1408'],
], [1,2,2,2])
body('기본 비율은 16:9, 기본 해상도는 표준으로 한다. 브라우저가 보낸 임의 width·height를 그대로 사용하지 않고 서버 프리셋에서 크기를 선택한다. 비율과 해상도에 따른 픽셀 수 차이는 생성시간·VRAM·원본 용량에 영향을 주므로 속도 시험에서 동일 조건을 유지한다.')
h2('7.3 텍스트 생성 그래프 및 구현 순서')
steps(['UNETLoader·CLIPLoader·VAELoader로 서버에 고정된 파일을 로드한다. 사용자가 모델 파일명이나 임의 노드를 지정할 수 없도록 한다.', 'CLIPTextEncode와 FluxGuidance를 연결한다. 프롬프트 원문은 필요한 처리 구간에만 사용하고 일반 로그에 남기지 않는다.', 'FAST인 경우 LoraLoaderModelOnly를 UNET 뒤에 연결하고 strength_model=1.0을 적용한다. ADVANCED는 기반 UNET을 직접 사용한다.', 'EmptyFlux2LatentImage에 서버 프리셋 width·height와 batch_size=1을 지정한다.', 'Flux2Scheduler, KSamplerSelect(euler), RandomNoise(resolvedSeed), BasicGuider, SamplerCustomAdvanced를 연결한다.', 'VAEDecode 후 SaveImage로 출력한다. 노드 연결·필수 입력·프로필 허용 스텝을 Web 단위 시험으로 검사한 뒤 GPU에서 실행한다.'])
body('Seed가 자동인 경우 최초 요청 준비 시 서버에서 값을 정하고 GenerationRequest에 저장한다. 동일 requestId의 재시도는 같은 resolvedSeed를 사용한다. 새로운 Seed를 선택하거나 프롬프트·설정을 바꾸면 새로운 requestId를 발급한다.')
h2('7.4 주요 개발 기능: img2img AI 이미지 생성')
body('img2img는 사용자가 첨부한 이미지와 자연어 수정 지시를 함께 입력하여 새로운 AI 이미지를 생성하는 기능이다. 텍스트만으로 생성하던 기초 기능에 이미지 기반 작업을 추가하는 주요 개발 항목으로 정한다. 대상·색상·배경·표현 방식의 변경을 다루며, 사용자가 보존을 요청한 특징과 변경을 요청한 내용을 구분하여 평가한다.')
body('참조 이미지 편집은 기존 이미지를 초기 잡음 latent로 단순 주입하는 방식과 구분한다. 목표 흐름은 LoadImage → ImageScaleToTotalPixels → VAEEncode → ReferenceLatent이며, 텍스트 조건과 참조 latent를 함께 사용한다. 결과가 원본 픽셀·구도와 완전히 동일하게 유지된다는 보장은 하지 않는다.')
steps(['프론트엔드에서 파일 선택·드래그 앤 드롭·클립보드 붙여넣기를 공통 첨부 상태로 변환한다. 현재 첨부는 단일 참조 이미지로 제한한다.', 'Web에서 업로드 실크기 15 MiB 이하, 디코딩 픽셀 16 MP 이하, JPEG·PNG·WebP만 허용한다. 파일 확장자·브라우저 MIME만으로 판정하지 않는다.', 'sharp로 파일 디코딩 및 방향 정규화를 수행하고 메타데이터 없는 PNG로 재인코딩한다. 영상·애니메이션·SVG·손상 파일·크기 폭탄은 거절한다.', 'LB가 내부 asset ID로 저장하고 선택된 GPU 슬롯의 업로드 API로 전송한다. 원래 사용자 파일명과 임의 경로를 사용하지 않는다.', '완료·실패 시 LB 임시 파일을 정리하고 고아 업로드의 만료 정리를 수행한다. GPU 입력 파일도 별도 보관 정책에 따라 정리한다.'])
body('이연웅은 참조 조건을 사용하는 ComfyUI 워크플로우와 품질 비교를, 김영현은 첨부·미리보기·삭제·수정 지시 입력 화면을 담당한다. 김하진은 검열·접수·GPU 배정을, 임수홍은 입력 임시 파일 정리와 결과 저장·복구를 연계한다. 참조 이미지를 제거하면 텍스트 생성 흐름으로 돌아가고 편집 추가 비용 30 C를 부과하지 않는다.')
table(['평가 항목','시험 방법 및 완료 조건'],[
 ['기능 연결','파일 선택·드래그·클립보드가 같은 단일 첨부 상태를 사용하고 선택된 GPU 슬롯에서 참조 조건을 실행'],
 ['지시 반영','동일 원본으로 배경·색상·표현 방식 변경을 각각 시험하고 보존 특징과 수정 결과를 함께 비교'],
 ['보안·비용','파일 크기·픽셀·디코딩·경로·소유권을 검증. 편집 30 C 가산, 확인된 기술적 실패 전액 반환'],
 ['재현·한계','원본 해시·정규화 조건·프롬프트·프로필·Steps·Seed·출력 크기를 기록. 픽셀 일치나 완벽한 특징 보존은 보장하지 않음'],
], [1.2,5.8])
h2('7.5 품질·속도 최적화 및 완료 기준')
body('모델 교체·정밀도·캐시·LoRA·스텝 변경은 동일 시험 조건에서 비교한다. 단일 이미지의 인상만으로 품질이 유지되었다고 판단하지 않으며 프롬프트 반영, 구조 오류, 텍스트 표현, 반복 안정성 및 생성시간을 기록한다. GPU별 동시 실행은 우선 슬롯당 1개로 제한한다.')
body('완료 산출물은 프로필 구성, 두 생성 그래프, 입력 정규화 모듈, 모델 파일 목록, 고정 Seed 비교표 및 오류 처리 시험이다. FAST 8스텝·ADVANCED 권한·허용 스텝·첨부 제한 위반이 GPU 접수 전에 거절되고 정상 결과가 디코딩되는 경우 완료로 판단한다.')

chapter(8, '제4단계: 로컬 AI 프롬프트 검열')
h2('8.1 정책의 분리 및 적용 순서')
body('단어 점수는 선정성·폭력성·미성년자·자해·불법·사용자 정의 등 분류별로 계산한다. 모든 분류를 합친 점수를 선정성 즉시 차단 기준으로 사용하지 않는다. 폭력·무기·학생 관련 단어만으로 맥락을 확인하지 않고 즉시 차단하는 규칙은 적용하지 않는다.')
steps(['프롬프트를 NFKC와 공백 규칙으로 정규화하여 단어 비교값을 만든다. 생성용 원문과 검열 정규화값은 역할을 구분한다.', '활성 단어·분류만 점수 계산에 사용하고 동일 규칙은 한 번만 반영한다. 한국어 경계·영어 부분문자열 매칭의 오탐 가능성을 사례로 시험한다.', 'sexual 점수가 15 이상이면 Qwen 호출 없이 차단한다. 해당 요청에는 크레딧 예약·GPU 접수를 수행하지 않는다.', '즉시 차단되지 않은 비어 있지 않은 모든 요청을 Qwen3Guard-Gen-0.6B에 전달한다. 점수 0인 요청도 AI 검토를 수행한다.', 'Safe와 Controversial은 허용하고 Unsafe는 차단한다. 응답 형식 오류·서비스 비활성·timeout·큐 초과는 안전 판정으로 해석하지 않는다.', '검열 완료 후에만 크레딧 예약 단계로 이동한다. 원문 대신 해시·분류·규칙·점수·판정 및 지연시간을 필요한 범위에서 기록한다.'])
h2('8.2 CPU 상주 서비스 구성')
body('기본 정책은 enabled=true, modelEnabled=true, sexualBlockThreshold=15, modelTimeoutMs=5000, adminBypass=false이다. 과거 modelReviewThreshold=3 필드는 호환 저장될 수 있으나 Qwen 호출 생략 근거로 사용하지 않는다. 명시적 전체 검열 해제 또는 관리자 우회 설정은 참고 코드에 존재하는 예외이며 일반 처리 정책과 분리한다. 해당 예외를 변경하면 관리자 권한·재인증·변경 감사·경고 표시를 요구하며 장애 발생 시 자동으로 활성화하지 않는다.')
body('이미지 생성 GPU의 VRAM을 검열 모델과 경쟁시키지 않도록 Qwen 모델은 CPU 및 시스템 메모리에 상주시킨다. FastAPI 서비스 시작 시 모델·tokenizer를 준비하고 readiness에서 모델 준비 여부를 확인한다. HTTP liveness와 실제 추론 가능 상태를 동일하게 취급하지 않는다.')
body('모델·tokenizer를 서비스 기동 때 한 번 로드하고 추론 중 요청마다 다시 로드하지 않는다. CPU 스레드 수와 병렬 추론 수는 실제 호스트 부하·메모리·검열 지연을 기준으로 결정한다. 다른 계산 작업을 임의 종료하거나 운영 중인 GPU 프로세스의 우선순위를 자동 변경하지 않는다.')
h2('8.3 검토 큐 명세')
table(['항목','목표 처리'],[
 ['범위','검열 추론을 위한 별도 유한 큐. GPU 이미지 생성 큐와 분리'],['우선순위','단어 위험 점수를 0~100 범위로 제한하여 초기 처리 순서에 사용'],
 ['공정성','1초 이상 기다린 요청은 새 요청보다 우선하며 그 안에서는 접수 순서 적용'],['기본값','코드 기본 capacity 16, 대기 제한 3초. 운영값은 부하 시험 후 확정'],
 ['슬롯 반환','HTTP 연결이 끊겨도 실제 추론이 끝나기 전 슬롯을 반환하지 않음'],['과부하','큐 초과·대기 만료는 차감 전 일시 거절. 우회 생성 금지'],
], [1.4,4.6])
body('단어 점수는 큐 순서에 영향을 주지만 AI 판정 결과를 임의로 변경하지 않는다. 검토 우선순위가 높은 요청도 모델 판정이 Safe이면 허용하며, 점수가 낮은 요청도 Unsafe이면 차단한다. 높은 위험 점수 요청이 연속 유입될 때 낮은 점수 요청이 무기한 밀리지 않는지 시험한다.')
h2('8.4 운영자 정책 편집')
body('관리자 화면은 단어·가중치·분류·활성 여부, 분류별 활성 상태, 선정성 차단 기준과 모델 timeout을 편집할 수 있도록 한다. 개별 사용 버튼을 반복 누르지 않도록 변경사항 일괄 적용을 제공한다. 기본 정책 적용은 기본 항목을 활성화하는 동작이며 사용자 정의 항목 처리 범위는 확인창에 명시한다.')
body('서버는 가중치·문자열 길이·중복 규칙·분류·timeout 범위를 검증한 뒤 정책 판본을 갱신한다. 다중 운영자 편집은 revision 충돌을 탐지하도록 목표 명세를 적용한다. 정책 변경 로그에는 행위자·변경 시각·판본·변경 요약을 기록하며 비밀값과 전체 프롬프트를 포함하지 않는다.')
h2('8.5 검열의 한계 및 시험')
body('프롬프트 검열은 입력 텍스트의 위험 판정 기능이다. 생성된 이미지 자체의 안전성을 보장하는 이미지 검열 모델은 현재 범위에 포함하지 않는다. 첨부 이미지에도 시각적 안전 판정을 적용하지 않으므로 파일 보안 검증과 콘텐츠 안전 검증을 구분하여 사용자·운영자에게 설명한다.')
body('10건 벤치마크에는 일반 장면, 교육용 무기 설명, 학생·나이 언급, 애매한 문맥, 정책 위반 사례를 포함한다. 기대 판정과 모델 분류·최종 서비스 허용 여부를 분리하여 기록한다. 평균·중앙값·p95·실패율을 계산하되 10건 표본을 서비스 전체 정확도로 일반화하지 않는다. 과거 600~700ms 관찰값은 참고값이며 현재 성능은 다시 측정한다.')

chapter(9, '제5단계: 사용자 화면·회원 기능')
h2('9.1 페이지별 명세')
table(['페이지','필수 기능','접근 및 표시 기준'],[
 ['/','메인 구체·소개·갤러리·Explore','비로그인 공개. Explore는 갤러리로 이동'],
 ['/generate','모델·비율·해상도·Steps·Seed·첨부·생성·결과','로그인 필요. 서버 설정·견적·작업 상태와 동기화'],
 ['/login, /register','로그인·회원가입','가입 이메일 필수. 오류는 입력 항목과 연결'],
 ['/recover','아이디 찾기·비밀번호 재설정','동일 안내로 계정 존재 여부 노출 최소화'],
 ['/mypage','계정·이메일·비밀번호·탈퇴','본인만 수정. 민감 변경은 재확인 절차 적용'],
 ['/history','기록·원본·만료일·사용 크레딧','본인 기록만 조회·삭제. 과거 비용 없는 기록은 기록 없음'],
 ['/credit','PRO·충전 상품·잔액','공개 상품 안내. 실제 결제는 준비 중'],
 ['/admin','사용자·PRO·검열·경보·운영 상태','서버에서 관리자 역할 확인. 단순 화면 숨김으로 보호하지 않음'],
 ['/terms, /privacy','이용·개인정보 안내','실제 보관·검열·실패·결제 범위와 일치'],
], [1.4,3,3])
h2('9.2 생성 화면 상태 모델')
table(['화면 상태','사용자 표시','허용 행동'],[
 ['idle','입력·첨부·설정','설정 변경, 첨부 제거, 생성 요청'],['quoting','최신 비용 확인 중','입력 변경 허용. 오래된 견적 응답 폐기'],
 ['moderating / submitting','검토·접수 중','중복 전송 차단. 요청 식별자는 유지'],['queued','대기 중 및 대기 안내','화면 이동 후 복귀 가능. 같은 작업 조회'],
 ['running / verifying','생성·결과 확인 중','재접수 금지. 조회·복구 수행'],['delivered','이미지·다운로드·기록','원본 접근, 새 요청 작성'],
 ['terminal-failed','실패 원인·비용 처리 안내','서버의 반환 결과 확인 후 새 요청'],['uncertain','상태 확인 중','실패 단정·새 requestId 자동 재접수 금지'],
], [1.5,3,3])
body('입력창은 첨부·문자수·비용·전송 버튼 영역을 침범하지 않도록 고정된 내부 여백과 자동 높이를 적용한다. 문자수/최대 길이는 하단 왼쪽, 사용할 크레딧은 하단 오른쪽에 배치한다. 별도의 AVAILABLE CREDIT 패널, 비용 세부 펼침 및 예상 잔액 반복 설명은 표시하지 않는다. 전체 잔액은 사용자 메뉴와 크레딧 페이지에서 제공한다.')
body('생성 방식은 FAST·ADVANCED로 표시하고 FREE·PRO 배지를 사용한다. 일반 사용자에게 내부 모델명·괄호 영문 설명을 반복 노출하지 않는다. 비율·해상도 등 항목은 한국어로 표시하되 Steps와 Seed는 유지한다. 일반 계정이 ADVANCED를 누르면 금색 자물쇠와 활성 PRO 필요 안내를 포함한 중앙 팝업을 표시하며 서버 역시 요청을 거절한다.')
h2('9.3 비동기 상태 조회 구현')
steps(['전송 직전에 UUID v4 requestId와 입력 스냅샷을 생성한다. 서버 견적은 같은 스냅샷에 연결하며 입력 변경으로 이전 견적이 늦게 도착하면 무시한다.', 'Prefer: respond-async를 사용해 생성 접수한다. POST 202는 생성 성공이 아니라 접수·처리 중으로 표시한다.', '서버 requestId 기반 상태 조회를 수행하고 queued·running·verifying·delivered를 구분한다. 재시도 간격은 제한하고 연속 오류에는 지수 backoff를 적용한다.', 'visibilitychange, pageshow, online에서 재조회한다. 네트워크 단절은 작업 실패가 아니라 연결 문제로 표시한다.', '탭 저장 상태는 사용자 범위로 분리하고 로그아웃·사용자 변경 시 초기화한다. 완료·취소·최종 실패 후 pending 복사본을 삭제한다. 서버 active 조회를 이용해 로컬 저장이 없어도 작업을 발견한다.'])
h2('9.4 모바일 플리커 및 반응형 기준')
body('생성 화면에서 지속적인 WebGL 배경·반투명 블러·큰 그림자·반복 레이아웃 변화가 겹치지 않도록 한다. 생성 중에는 정적 배경과 불투명에 가까운 패널을 사용하고, 상태 텍스트 갱신과 애니메이션을 분리한다. 메인 구체의 외형 변경을 모바일 생성 화면 문제의 해결책으로 사용하지 않는다.')
body('일정한 결과 영역 aspect-ratio를 유지하고 화면 키보드·주소창 변화가 전체 패널 크기를 반복 재계산하지 않도록 한다. 오버레이는 body 최상위 포털로 올리고 navigation보다 높은 z-index, dvh 기반 최대 높이, 내부 스크롤 및 focus 복귀를 적용한다. 실제 모바일 기기 녹화로 완료·대기·스크롤·앱 복귀를 확인한다.')
h2('9.5 메인 갤러리 및 구체')
body('갤러리는 6장의 WebP 우주 이미지를 원형 순환으로 표시한다. 첫 이미지가 중앙일 때 이전 6·현재 1·다음 2가 연속으로 배치되며, 중앙은 크게·선명하게, 양옆 두 장은 작은 크기로, 그 뒤 이미지는 흐리게 표시한다. 양끝 반투명 화살표, 자동 회전, 사용자 조작 후 재개, 팝업·키보드 조작 및 reduced-motion 대응을 구성한다.')
body('PC에서는 제목·설명·중앙 이미지·회전 표시가 한 화면에서 읽히도록 하되 지나치게 작은 이미지로 줄이지 않는다. 화면 경계의 어두운 마스크는 넓은 그라데이션으로 처리한다. 카드 상단 강조선은 절단 테두리 끝에 맞추며 모든 공통 패널에서 같은 변수를 사용한다. 공유 미리보기는 갤러리 예시 대신 FLUCTION 로고 이미지를 지정하고 플랫폼 캐시를 별도로 확인한다.')
body('구체 성능 목표는 기본 약 20,000점 즉시 표시, 안정적 50 FPS 이상에서 30,000점, 30 FPS 이하에서 약 12,000~16,000점 및 DPR 1.0으로 낮추는 것이다. 입자 크기·복원·출렁임은 기존 시각 기준을 유지하며 실제 프레임 시간으로 판단한다. GPU 계산 및 위치 텍스처를 활용하되 fallback·context 복구·페이지 재방문·불필요한 렌더 정지를 시험한다. 이는 프레임 보장이 아닌 적응형 목표이다.')

chapter(10, '제6단계: 크레딧·PRO 원장')
h2('10.1 잔액 종류 및 지급 정책')
table(['잔액','지급·보존','사용 순서'],[
 ['ordinary','일반 계정 첫 일일 접근 시 1,000 C. 다음 KST 자정 소멸. 미접속일 누적 없음','1순위'],
 ['pro','활성화·갱신·재가입마다 50,000 C 및 활성 기간 일일 3,000 C. 적립분 이월','2순위'],
 ['compensation','기술적 반환 등 보상 잔액. 만료된 일반 지급분 반환도 보존','3순위'],
], [1,4,1])
body('예약은 지갑에서 사용할 금액을 먼저 분리하고 원장에 요청별 배분을 보존하는 처리이다. 잔액 조회 화면에는 사용 가능한 금액과 예약 상태를 구분할 수 있도록 서버 표현을 제공한다. 관리자 요청은 실제 차감 0 C이지만 정상 정책의 명목 견적과 요청 생명주기는 기록한다.')
h2('10.2 PRO 기간 및 일일 경계')
body('기간은 KST 기준 달력 한 달로 계산하며 다음 달에 같은 날짜가 없으면 말일로 맞춘다. 활성 상태의 갱신은 기존 만료 시점을 연장하고 만료 후 재가입은 해당 조작 시점부터 시작한다. 동일 조작 ID를 재전송하면 기간 연장·50,000 C 지급이 다시 발생하지 않는다.')
body('일반 계정이 당일 1,000 C를 지급받은 뒤 PRO로 전환하면 기존 ordinary 잔액은 그날 자정까지 유지하고 3,000 C를 추가 지급한다. 활성 PRO의 미접속일 일일 지급은 활성 기간 안의 KST 경계만 계산해 다음 접근 시 적립한다. 만료 이후 날짜는 적립하지 않는다.')
body('PRO 만료·회수 후 적립한 pro·compensation 잔액은 보존한다. ADVANCED 권한과 PRO 일일 충전은 종료한다. 이월 상한과 150,000 C 알림은 현재 도입하지 않는다. 관리자 부여·연장·재가입·회수는 행위자·조작 ID·효력 시각과 함께 기록한다.')
h2('10.3 견적 산정식')
body('총비용 = 기본 모델 비용 + max(0, ADVANCED Steps - 28) × 10 + 높은 해상도 30 + 참조 이미지 30 + 긴 프롬프트 20. FAST는 Steps 8만 유효하며 추가 Steps 비용을 적용하지 않는다. 낮음·표준 해상도는 0 C 가산이다.')
table(['요청 예시','계산','총비용'],[
 ['FAST / 표준 / 짧은 텍스트','100','100 C'],['FAST / 높음 / 참조 / 1,000자','100 + 30 + 30 + 20','180 C'],
 ['ADVANCED / 10 또는 28스텝 / 표준','150','150 C'],['ADVANCED / 32스텝 / 높음','150 + 40 + 30','220 C'],
 ['ADVANCED / 40스텝 / 높음 / 참조 / 긴 텍스트','150 + 120 + 30 + 30 + 20','350 C'],['관리자 / 위 350 C 설정','명목 견적 350 / 실제 차감 면제','0 C'],
], [3,2,1])
body('문자수는 UTF-16 length가 아니라 Array.from(trimmedPrompt).length에 해당하는 Unicode code point 수를 사용한다. 999자는 추가 없음, 1,000자는 20 C 한 번 추가, 2,000자는 허용, 2,001자는 입력 오류로 거절한다. 이모지 조합의 화면상 한 글자와 code point 수가 다를 수 있으므로 카운터도 같은 기준을 사용한다.')
h2('10.4 지급·예약·확정·반환 상태')
table(['원장 상태','의미','가능한 후속 처리'],[
 ['prepared','효력 시각과 변경 계획 기록. 지갑 반영 전일 수 있음','CAS 적용 또는 동일 변경 복구'],
 ['reserved','금액 예약 적용. GPU 접수 또는 결과 대기','committed 또는 released'],
 ['committed','제공 가능한 결과 확인 후 사용 확정','검증된 기술적 제공 실패인 경우 refunded'],
 ['reversing','저장된 반환 목표·배분을 적용 중','released 또는 refunded로 일회성 완료'],
 ['released','미확정 예약 해제 완료','같은 ID로 재생성 불가. 새 요청 ID 사용'],
 ['refunded','확정된 차감의 기술적 반환 완료','재반환 금지. 이력 보존'],
 ['applied','지급·멤버십·회수 조작 완료','동일 조작 재시도는 기존 결과 반환'],
], [1.3,3,3])
h2('10.5 standalone MongoDB 정합성 알고리즘')
body('현재 참고 환경은 standalone MongoDB이며 다중 문서 트랜잭션이 존재한다고 가정하지 않는다. 사용자당 CreditWallet 단일 문서를 잔액의 기준으로 하고 CreditOperation을 변경 원장으로 사용한다. walletVersion과 변경 표식으로 동일 변경의 중복 반영을 방지한다.')
steps(['operationId에 대한 기존 원장을 조회한다. 사용자·요청 해시·kind가 다르면 충돌로 거절하며 다른 의도로 같은 ID를 재사용하지 않는다.', '지갑에 미완료 lastMutation이 있으면 해당 원장의 phase·적용 version을 검증해 먼저 복구한다. 표식을 임의 지우고 새 변경을 진행하지 않는다.', '현재 version·지급 경계·멤버십·잔액을 읽고 immutable 변경 계획을 만든다. 예상 version, 정확한 전후 잔액, ordinary/pro/compensation 배분을 원장에 먼저 기록한다.', 'userId와 예상 walletVersion을 조건으로 단일 지갑 문서 compare-and-swap을 수행한다. 새 잔액·version·lastMutation(operationId, phase, version)을 한 번에 적용한다.', 'CAS 성공 후 원장 적용 version과 최종 상태를 기록한다. 그 사이 프로세스가 종료되면 다음 접근이 지갑 표식을 근거로 동일 phase를 완료한다.', 'CAS 경쟁 실패 시 다른 작업의 변경을 읽고 안전하게 재시도하되 같은 원장의 확정된 계획을 임의로 덮어쓰지 않는다. reserve와 reverse의 전후 스냅샷을 별도 보존한다.'])
h2('10.6 반환의 증거와 자정 경계')
body('LB failed·cancelled 또는 확인된 산출물 검증 실패는 기술적 실패 근거가 될 수 있다. LB missing, 클라이언트 timeout, 브라우저 종료, 일정 시간 경과는 성공·실패를 판정하기에 부족하다. 불확실한 제출은 원장을 보존하고 추적 상태로 남긴다.')
body('예약에 사용한 ordinary의 원래 만료 시각이 반환 시 이미 지났다면 해당 금액 전부를 compensation에 적립한다. 다음 자정의 ordinary 한도를 덮어쓰지 않으며 원래 debit 배분과 반환 배분을 구분한다. 사용자가 100 C를 지불한 기술적 실패는 실제 100 C가 반환되고 관리자 면제 요청에 100 C를 새로 지급하지 않는다.')
h2('10.7 크레딧 상품 및 결제 범위')
table(['상품','표시 가격','비고'],[
 ['PRO 월간','15,800원','관리자 부여 기준 혜택 안내. 실제 자동 결제 없음'],['1,000 C','1,000원','표시 상품'],
 ['5,000 C','4,800원','4% 할인'],['10,000 C','9,400원','6% 할인'],['30,000 C','25,500원','15% 할인'],['50,000 C','39,900원','20.2% 할인'],
], [1.5,1.2,3])
body('/credit는 상품 선택·혜택·잔액 안내 화면이며 checkout은 비활성 상태로 유지한다. 버튼 클릭이나 클라이언트 값으로 유료 크레딧을 지급하지 않는다. 실제 결제 도입 전에 서버 주문·PG 서명 검증·금액 검증·멱등 지급·별도 유료 잔액 및 구매 취소·만료 정책을 확정한다.')
h2('10.8 완료 기준')
body('가격 단위 시험, 999/1000/2000/2001자 경계, 28/29/40스텝 경계, 잔액 부족, 같은 ID 재시도, 동시 예약, reserve·reverse CAS 직후 중단, PRO 자정·말일·갱신·회수, 관리자 면제 및 반환의 중복 방지를 통과하여야 한다. 시험은 폐기 가능한 standalone DB에서 수행하며 실제 운영 사용자의 잔액을 시험용으로 변경하지 않는다.')

chapter(11, '제7단계: 생성 대기열 및 작업 복구')
h2('11.1 영속 생성 브로커')
body('LB는 SQLite WAL 기반 브로커를 사용한다. jobs는 queued·running·done·failed·cancelled 상태를 가지며 priority 내림차순, created_at 오름차순으로 선택한다. 일반 0·PRO 10·관리자 20의 생성 우선순위는 Web이 신뢰된 권한에서 결정하며 사용자 입력으로 받지 않는다.')
body('동일 request_key는 유일하고 request_fingerprint와 연결한다. 같은 key·같은 fingerprint는 기존 작업을 반환하며 다른 fingerprint는 충돌로 거절한다. atomic claim으로 하나의 queued 작업만 running으로 바꾸고 assigned_node를 저장한다. 기본 운영은 단일 LB 프로세스이며 메모리 GPU 슬롯 카운터를 공유하지 않는 상태에서 worker 수를 늘리지 않는다.')
h2('11.2 GPU 슬롯 및 재시작')
body('사용자 동시 요청 상한은 일반 1·활성 PRO 2·관리자 4를 참고 정책으로 적용한다. 회원별 activeGenerationRequestIds와 조건부 업데이트로 동일 requestId의 슬롯 중복 확보를 막는다. 사용자 동시 요청 상한과 GPU 슬롯당 동시성 1은 서로 다른 제한이다. PRO 유효기간은 현재 지갑 기준으로 평가한다.')
body('각 GPU 슬롯의 id·url·enabled·max_concurrency·labels를 설정 파일로 관리한다. health 확인과 active 작업 수를 검사하여 정상 슬롯에만 배정한다. 설정 파싱 실패는 기존 유효 설정을 유지하며, 장애 슬롯은 신규 배정을 중지하되 이미 실행한 요청의 결과를 확인한다.')
body('LB 재시작 시 running 작업을 queued로 되돌리는 참고 구현은 GPU에서 아직 실행 중인 작업과 중복될 수 있다. 원장 차감은 멱등이어도 GPU 계산을 정확히 한 번 실행하는 것은 별도 문제이다. 목표 개선은 외부 prompt ID 기록 및 재접속 확인이며, 확인하지 못한 작업의 재실행 가능성과 결과 선택 규칙을 운영 기록에 명시한다.')
body('GPU 생성 큐는 Qwen 큐와 달리 모든 대기 작업의 aging이 확인된 구조로 간주하지 않는다. PRO·관리자 요청이 계속 유입되면 일반 요청이 지연될 수 있으므로 등급별 대기시간을 관찰하고 우선순위 노화 또는 가중 분배는 별도 정책 변경으로 검토한다.')
h2('11.3 Web 생성 요청 상태와 제출 경계')
table(['상태','의미 및 허용 동작'],[
 ['prepared','입력·해시·Seed·보관기간 고정. 검열 및 권한 확인'],['reserved','크레딧 예약 완료. 제출 준비'],
 ['dispatching','LB POST 이전에 versioned fence로 한 제출자만 확보'],['submitting','LB 요청 전송이 시작된 상태. 응답 유실이면 접수 여부 불확실'],
 ['accepted','LB 작업 ID를 소유자·요청·원장에 연결'],['verifying','LB 결과·이미지 디코딩·원본·접근권·기록 확인'],
 ['closing','종결 처리를 원자적으로 확보하여 중복 반환·종결 방지'],['delivered','결과 제공 및 비용 확정 완료'],
 ['failed / released / refunded','근거가 확인된 실패·예약 해제·반환. 같은 requestId로 재생성 금지'],
], [1.4,5])
body('submitting 상태에서 LB 조회가 missing이면 미접수를 증명하지 못한다. 응답 유실·브로커 기록 만료 가능성이 있으므로 자동 반환하지 않는다. dispatching의 경우 외부 제출 전에 fence를 획득하고 tri-state 조회로 미접수를 확인한 경우에만 안전한 해제가 가능하다. 이 구분을 삭제하거나 단일 timeout 상태로 합치지 않는다.')
h2('11.4 서버 복구 워커')
steps(['복구 워커는 Web의 loopback 전용 내부 endpoint를 별도 토큰으로 호출한다. 사용자 JWT를 임의 발급하여 일반 사용자 API를 호출하는 방식은 사용하지 않는다.', '기본 주기 30초·HTTP timeout 15초·batch 25를 참고값으로 사용하고 batch는 최대 100으로 제한한다. 겹치는 tick을 막고 실패 시 backoff한다.', '조회 대상은 미종결 생성 요청이며 각 요청의 소유자·상태·원장·LB 근거를 함께 확인한다. bare done은 파일 확인 전에 비용 확정 근거로 사용하지 않는다.', '서버 결과 검증·원본 등록·비용 확정·기록 저장을 멱등 처리한다. 동일 완료를 화면과 워커가 동시에 실행해도 결과·차감이 한 번만 반영되어야 한다.', '불확실한 제출은 uncertain 수·최초 발생 시각·최근 확인을 운영자에게 제공한다. 과거 committed 기록을 주기적으로 전체 스캔하여 자동 환불하지 않는다.'])
h2('11.5 예상 순수 대기시간')
body('예상 대기는 현재 요청 자체의 생성 시간을 제외하고 앞선 작업과 실행 중인 슬롯의 잔여시간을 근사한다. 최근 완료 시간·프로필·스텝·해상도·실행 경과·가용 슬롯을 사용한다. 입력 자료가 부족하면 추정이 어렵다고 표시하며 정밀한 초 단위 보장처럼 표현하지 않는다.')
body('예상 순수 대기가 60초를 초과하면 생성 화면 상단에 이용자가 많아 대기할 수 있다는 안내를 표시한다. 작업 상태와 함께 갱신하며 경계 부근에서 안내가 빠르게 깜박이지 않도록 갱신 간격을 제한한다. GPU 생성 시간과 큐 대기 시간을 성능 지표에서 분리한다.')
h2('11.6 완료 기준')
body('같은 요청 키 중복 접수, 다른 fingerprint 충돌, 높은 우선순위 선택, 슬롯 제한, LB 재시작·Web 재시작·HTTP 응답 유실, 모바일 이탈·복귀, done 결과 검증, missing 불확실 유지, 중복 완료·반환 시험을 수행한다. 파일·원장·브로커를 별개로 초기화하여 시험을 통과시키는 방식은 허용하지 않는다.')

chapter(12, '제8단계: 기록·원본 저장 및 데이터 보존')
h2('12.1 보관 정책')
body('새 생성의 원본 보관기간은 일반 7일, 요청 당시 활성 PRO·관리자 30일로 고정한다. 재시도·조회·다운로드·나중의 PRO 가입으로 기존 요청의 만료를 자동 연장하지 않는다. 만료 전 48시간에는 다운로드 안내를 강조한다. 과거 썸네일만 남은 기록에 없는 원본을 소급 복구하지 않는다.')
body('우선 원본은 Web의 배포 디렉터리 밖 /var/lib/fluction/originals에 저장한다. 기본 저장 상한 4 GiB와 시스템 여유 3 GiB 보호를 적용한다. 이는 별도 저장장치·복제·재해복구 체계가 아니므로 Web 디스크 고장에 대한 원본 보존을 보장하지 않는다. 운영 실측 후 용량값을 조정하고 향후 별도 Cinder 볼륨을 검토한다.')
h2('12.2 원자적 파일 게시 및 접근권 등록')
steps(['결과 다운로드 전에 각 결과 크기·파일 수·용량을 검사한다. 참고 구현은 이미지당 최대 32 MiB, 결과 최대 16개이며 현재 사용자 기능은 batch 1을 기본으로 한다.', '서버에서 임시 .pending 디렉터리에 실제 이미지 bytes와 크기·SHA-256·소유자·작업·만료를 포함한 매니페스트를 준비한다.', '파일 flush 및 디렉터리 게시를 원자적으로 수행한다. 완성되지 않은 임시 디렉터리를 공개 조회 대상으로 포함하지 않는다.', 'MongoDB 원본 기록·접근권을 소유자와 requestId에 연결하고 동일 요청의 중복 등록은 기존 결과와 대조한다.', '파일·기록·접근권을 확인한 후 크레딧 확정과 delivered 전이를 수행한다. 중간 종료는 같은 요청에서 복구하되 이미 게시한 정상 원본을 덮어쓰지 않는다.'])
h2('12.3 소유권 및 워터마크')
body('다운로드 경로는 /api/image 등 인증된 Web API만 제공한다. 브라우저가 node·filename·subfolder·실제 파일 경로를 지정하여 원본에 접근하는 방식은 허용하지 않는다. 관리자라도 일반 결과 API로 다른 사용자의 이미지에 접근하지 못하도록 소유자 검사를 유지한다.')
body('워터마크는 일반·PRO 결과에 적용하고 관리자의 본인 생성은 기존 면제 정책을 유지한다. GPU 파일→내부 원본 저장→Web 전달 경로에서 적용 시점과 중복 적용 방지 표식을 정한다. 기록 썸네일과 다운로드가 서로 다른 워터마크 정책을 갖지 않도록 시험한다. 워터마크 실패 시 무표식 원본을 우회 제공하지 않는다.')
h2('12.4 만료·삭제·고아 파일')
body('DB TTL은 파일 삭제를 수행하지 않으므로 복구·정리 워커에서 만료 파일과 접근권·기록을 함께 처리한다. 서버 clock·expiresAt을 기준으로 API에서 만료 접근을 먼저 거부하고, 물리 삭제 지연이 보관 연장으로 이어지지 않도록 한다. 삭제 실패는 재시도·경보 대상이다.')
body('사용자의 기록 삭제와 회원 탈퇴는 해당 사용자의 원본·썸네일·접근권·복구용 데이터 처리까지 정의한다. 크레딧 감사 이력·보안 사건 기록의 법적 보존 여부는 별도 검토하고 임의로 모든 과거 원장을 삭제하지 않는다. 동작 전에 개인정보 안내와 실제 삭제 범위를 일치시킨다.')
h2('12.5 용량 부족·잠금 장애')
body('공간 부족은 신규 요청의 차감 전에 검사하고 생성 완료 후 저장 직전에도 재검사한다. 예측만으로 항상 저장이 성공한다고 가정하지 않는다. 보관기간이 남은 유료 사용자의 원본을 공간 확보 명목으로 임의 삭제하지 않으며 신규 접수를 제한한다.')
body('.write-lock은 다른 프로세스의 저장 중일 수 있으므로 실행 중 강제로 지우지 않는다. 비정상 잠금이 의심되면 신규 접수 차단→진행 작업 기록→Web·저장 워커 중지→쓰기 프로세스 종료 확인→정확한 잠금·임시 경로 조사→격리 순으로 처리한다. 정상 작업 디렉터리를 재귀 삭제하지 않는다.')
h2('12.6 저장소 확장 절차')
steps(['새 볼륨의 파일시스템·마운트·소유권·여유 공간을 확인한다. 기존 경로와 배포 경로를 혼동하지 않는다.', '생성 접수를 중지하고 진행 결과의 저장을 마친 뒤 저장 프로세스를 정지한다.', '기존 원본과 매니페스트를 새 저장소로 복사하고 파일 수·총크기·해시를 대조한다.', '원본 경로·ReadWritePaths를 새 경로로 변경하고 소유권·심볼릭 링크 우회·재부팅 마운트를 확인한다.', '소유자 다운로드·보관 만료·워커 복구·백업을 시험한 후 접수를 재개한다. 이전 사본은 확인된 보존 기간까지 유지한다.'])

chapter(13, '데이터 모델·식별자 및 인덱스 명세')
h2('13.1 공통 자료형·시간·해시')
body('회원 식별자는 Mongo ObjectId, 공개 requestId는 소문자 UUID v4, LB jobId는 32자리 소문자 hex로 구분한다. operationId는 요청 또는 관리자 조작의 고유 ID이며 길이·형식을 검증한다. 모든 DB 시각은 UTC Date로 저장하고 지급·기간 계산의 달력 경계만 Asia/Seoul로 계산한다. 금액·버전·Steps·Seed는 안전한 정수이고 금액은 음수를 허용하지 않는다.')
body('promptHash는 UTF-8 생성용 trim 프롬프트의 SHA-256이다. requestHash는 고정된 필드 순서의 정규 JSON으로 profile·steps·ratio·quality·requestedSeed·promptHash·referenceHash를 직렬화한 SHA-256으로 정의한다. referenceHash는 정규화한 PNG bytes의 SHA-256이다. 멱등키는 SHA-256(userId + NUL + requestId)로 만들며 DB 소유자 검사와 별도로 적용한다.')
body('정규 JSON은 누락·null·false·숫자 문자열을 임의로 동일하게 취급하지 않는다. 입력을 먼저 검증·정규화하여 확정 자료형으로 변환한다. 운영 정책 변경 후 재시도는 최초 요청 스냅샷과 비교하고 저장된 금액·Seed·보관기간을 다시 계산하여 바꾸지 않는다.')
h2('13.2 User 및 세션 데이터')
table(['필드','자료형·조건','의미'],[
 ['username','string / required / unique','로그인 식별. 객체·연산자 입력 금지'],['password','bcrypt hash / required','원문 저장·API 반환 금지'],
 ['email, emailNormalized','string 또는 legacy null','신규 가입 필수. 정규 이메일 부분 고유 인덱스'],['role','user / pro / admin','관리자 여부의 DB 근거. PRO 유효기간은 지갑 별도 확인'],
 ['sessionVersion','비음수 정수 / 기본 0','비밀번호 변경·복구·보안 조치 시 증가'],['termsVersion, privacyVersion','string','동의한 정책 판본'],
 ['termsAcceptedAt, privacyAcceptedAt','UTC Date','서버가 기록한 동의 시각'],['activeGenerationRequestIds','string 배열 / 최대 4','동시 요청 슬롯 중복 확보 방지'],
 ['dailyCount, totalCount','비음수 정수','통계. 크레딧 지급·가격의 기준으로 사용하지 않음'],
], [2.1,2,3])
h2('13.3 CreditWallet')
table(['필드 집합','자료형·제약','구현 규칙'],[
 ['userId','ObjectId / unique','사용자당 단일 지갑'],['schemaVersion, walletVersion','정수 / version 증가','낙관적 동시성 및 호환성 판정'],
 ['ordinaryBalance, proBalance, compensationBalance','비음수 정수','합산 가용 잔액. 클라이언트 직접 수정 금지'],['ordinaryExpiresAt','UTC Date 또는 null','일반 지급분 만료 경계'],
 ['lastOrdinaryGrantKstDay, lastProGrantKstDay','YYYY-MM-DD 또는 null','동일 KST 일자의 중복 지급 방지'],
 ['membershipPeriodId, StartedAt, ExpiresAt, UpdatedAt','고유 ID 및 UTC Date','활성 기간과 stale 관리자 조작 구분'],
 ['lastMutation','operationId / phase / walletVersion','원장 최종화 전 중간 종료 복구 표식'],
], [2.3,2,3])
note('membership 날짜의 실제 필드명은 membershipStartedAt, membershipExpiresAt, membershipUpdatedAt이다. 표의 축약 표기를 스키마 필드명으로 그대로 생성하지 않는다.')
h2('13.4 CreditOperation')
body('필수 필드는 operationId(unique), userId, kind(generation/accrual/membership/revoke), state, requestHash, effectiveAt, amount, adminExempt, allocation(ordinary/pro/compensation)이다. 선택 필드는 actorId, jobId, quote, grantBreakdown, reason, membershipAction이다. jobId는 문자열인 경우에만 부분 고유 인덱스를 적용하여 null 값이 여러 원장에 존재할 수 있도록 한다.')
body('복구 필드는 mutationPhase, expectedWalletVersion, appliedWalletVersion, reserveWalletVersion, reverseWalletVersion, walletBefore/After, reserveWalletBefore/After, reverseWalletBefore/After, reversalEffectiveAt, reversalTarget이다. 최초 변경 계획과 실제 적용 version을 보존하고 reserve와 reverse를 같은 스냅샷 필드에 덮어쓰지 않는다. 마이그레이션·멤버십 조작의 효력 시각은 첫 원장 작성 때 고정한다.')
h2('13.5 GenerationRequest·결과 기록')
table(['자료','필수 필드 및 제약','용도'],[
 ['GenerationRequest','operationId unique, userId, requestHash, promptHash, profile, steps, ratio, quality, requestedSeed, resolvedSeed, retentionDays(7/30), state','서버 작업 복구의 기준'],
 ['추가 요청 필드','prompt nullable, hasReferenceImage, referenceHash, jobId 부분 unique, dispatchFenceVersion(0/1), images, deliveryVerifiedAt, usageFinalizedAt, failureCode','제출·검증·종결의 근거'],
 ['GeneratedImageAccess','jobId, userId, 이미지 위치 목록, expiresAt','소유자 API 접근 매핑'],
 ['OriginalGeneration','userId, requestId unique, jobId unique, prompt, 설정·Seed, thumbnail, expiresAt, createdAt','원본 보관 기록. legacy 썸네일과 분리'],
 ['파일 매니페스트','schemaVersion, userId, requestId, jobId, expiresAt, sizes, hashes, 파일 순번','파일·DB 불일치 점검 및 결과 무결성'],
], [1.6,4,2])
body('보안 로그에는 프롬프트 원문을 저장하지 않지만 사용자 자신의 생성 기록에는 기능상 필요한 원문이 보관될 수 있다. 임시 복구용 prompt는 완료 후 제거하는 필드와 사용자 기록 보존용 필드를 구분한다. 원문 전체를 영구적으로 저장하지 않는다고 일괄 주장하지 않는다.')
h2('13.6 인덱스 및 삭제')
table(['대상','인덱스','주의사항'],[
 ['User','username unique / emailNormalized 문자열 partial unique','legacy null 호환. 실제 중복을 조사한 뒤 생성'],
 ['CreditWallet','userId unique','삭제·해제하면 중복 지갑 발생 가능'],['CreditOperation','operationId unique / jobId 문자열 partial unique / userId+createdAt','가격·배분 이력 TTL 자동 삭제 금지'],
 ['GenerationRequest','operationId unique / jobId 문자열 partial unique / userId+state+createdAt','소유자·미완료 조회'],
 ['OriginalGeneration','requestId·jobId unique / userId+createdAt / expiresAt TTL','TTL은 파일 정리 대체 불가'],
 ['검열·복구 코드·경보','purgeAt 또는 expiresAt TTL','API는 만료를 직접 검사. TTL 실행 지연에 의존 금지'],
 ['LB SQLite','request_key unique / state+priority+created_at','트랜잭션 claim, WAL backup 일관성'],
], [1.5,3.7,2.6])

chapter(14, 'API 계약 및 오류 명세')
h2('14.1 공통 규칙')
body('공개 API는 HTTPS 및 session 쿠키를 사용한다. JSON 요청은 application/json, 참조 편집은 multipart/form-data로 제한한다. 사용자별 조회·견적·관리자 응답은 Cache-Control: no-store를 적용한다. 성공 응답의 필드는 명시적으로 구성하며 DB 문서를 spread하여 비밀번호·원장·내부 위치를 노출하지 않는다.')
table(['HTTP','의미','클라이언트 행동'],[
 ['200 / 201','조회·변경·생성된 자원','응답 계약에 따라 반영'],['202','접수 또는 복구 중. 최종 성공 아님','같은 requestId로 상태 조회'],
 ['400 / 415','형식·범위·지원 자료형 오류','입력 수정. 동일 오류 반복 재전송 금지'],['401 / 403','인증 필요 / 권한 거부','재로그인 또는 권한 안내'],
 ['402','잔액 부족','잔액·필요 비용 안내. GPU 접수 없음'],['404 / 410','없음·소유자 불일치 / 만료','타 계정 자원 정보 비공개. 만료 안내'],
 ['409','같은 ID 다른 요청·stale 정책·종결 충돌','원래 요청 조회 또는 새 ID 발급'],['413 / 429','업로드 초과 / 요청·동시성 제한','크기 축소 또는 제한된 재시도'],
 ['502 / 503','확인된 처리 실패 / 의존 서비스 불가','terminal·pending을 확인하고 자동 중복 생성 금지'],
], [1,3,3])
h2('14.2 회원·계정 API')
table(['경로·방법','입력','출력 및 검증'],[
 ['POST /api/auth/register','username, password, passwordConfirm, email, acceptTerms, acceptPrivacy, termsVersion, privacyVersion','201 message·userId. 이메일·현재 정책 동의 필수. role·잔액 입력 무시 아닌 거절'],
 ['POST /api/auth/login','username, password','200 message 및 Secure·HttpOnly session 쿠키. 실패는 통합 문구'],
 ['POST /api/auth/logout','본문 없음','session 제거. 로그아웃 정책에 따라 현재 브라우저 또는 세션 폐기'],
 ['GET /api/auth/me','session','사용자 공개 정보·creditAccount. password·키·내부 표식 제외'],
 ['POST /api/auth/recovery/request','purpose: find-id 또는 reset-password, email','requestId, expiresInSeconds=600. 계정 존재 여부와 무관한 안내'],
 ['POST /api/auth/recovery/reset','requestId, email, code(6자리), newPassword, newPasswordConfirm','성공 시 코드 일회 소비 및 sessionVersion 증가'],
 ['사용자 email/password/delete API','본인 session 및 해당 입력','재인증·권한 검증. 관리자 필드 mass assignment 금지'],
], [2.4,2.8,3.7])
note('회원 변경의 정확한 방법과 입력은 제23장에 명시한다: email·password는 PATCH, delete는 POST. 인증·권한·CSRF·재인증 검사는 동일 공통 함수로 연결한다.')
h2('14.3 생성 설정·견적')
body('GET /api/generate/config는 profile 기본값, profiles, availableProfiles 및 로그인 시 account를 반환한다. 공개 profile은 id·label·defaultSteps·minSteps·maxSteps·fixedSteps만 포함하며 LoRA 파일명·strength·내부 모델 경로는 제외한다. base-dev 설정이 목록에 있더라도 availableProfiles 및 서버 권한 검사가 이용 허용 여부를 결정한다.')
body('POST /api/generate/quote 입력은 prompt, profile, steps, quality, hasReferenceImage이다. 서버는 로그인·현재 PRO 기간·관리자 여부를 확인하고 quote(policyVersion,totalCredits,lines,request,requiresActivePro), nominalCredits, payableCredits, account를 반환한다. hasReferenceImage는 견적 참고값이며 실제 생성 때 첨부 파일을 다시 확인한다. 견적 호출은 생성 검열·GPU 실행·사용 차감을 수행하지 않는다.')
story.append(para('견적 예시\n입력: {"prompt":"우주 정거장의 일출", "profile":"turbo", "steps":8, "quality":"medium", "hasReferenceImage":false}\n핵심 출력: {"nominalCredits":100, "payableCredits":100, "quote":{"policyVersion":"fluction-credits-v1", "totalCredits":100}}', 'code'))
h2('14.4 생성 접수·조회')
table(['필드','형식·허용값','규칙'],[
 ['requestId','UUID v4 소문자','같은 요청 재시도 유지. 변경된 입력은 새 ID'],['prompt','trim 후 1~2,000 code points','문자열만 허용'],
 ['profile','turbo / base-dev','서버 권한·스텝과 함께 확인'],['steps','FAST 8 / ADVANCED 10~40 정수','소수·NaN·범위 외 거절'],
 ['ratio','1:1, 16:9, 9:16, 4:3, 3:4','서버 해상도 프리셋 선택'],['quality','low / medium / high','해상도 및 비용 일치'],
 ['seed','-1 또는 0~2,147,483,647 정수','-1은 자동. 최초 resolvedSeed 고정'],['referenceImage','multipart 단일 이미지','없으면 JSON 텍스트 생성. 원격 이미지 URL 미지원'],
], [1.3,2.4,3.3])
body('POST /api/generate에 Prefer: respond-async를 사용한다. 접수 응답은 202와 pending=true, terminal=false, requestId, job_id를 포함한다. jobId는 공개 조회 구조에 따라 같은 의미이나 job_id와 jobId를 동시에 새로 정의하지 말고 버전별 adapter로 통일한다. 접수 실패 후 자동으로 새 ID를 발급해 재전송하지 않는다.')
body('GET /api/generate?requestId=<UUID>는 해당 소유자의 요청만 조회한다. 미완료는 pending=true와 operationState·jobState·resultState를 제공한다. 완료는 state=done, images, mode(text/image), generation(profile,steps,seed,credits), expiresAt, nominalCredits, payableCredits, account를 제공한다. 이미지 경로는 /api/image?job=<jobId>&image=<index>이다.')
body('GET /api/generate에서 requestId가 없으면 queue_length, estimated_wait_seconds, wait_estimate_excludes_generation=true를 제공한다. GET /api/generate/active는 본인의 미완료 또는 최근 발견 가능한 결과를 제공하여 모바일 복귀를 지원한다. 목록은 제한된 개수·기간으로 조회하며 다른 사용자의 작업을 포함하지 않는다.')
h2('14.5 기록·결과·관리자 API')
table(['기능','주요 계약','보안 조건'],[
 ['GET /api/image','job·image 순번으로 이미지 bytes 제공','사용자·소유자·만료·허용 위치·워터마크 검사'],
 ['history 조회·저장·삭제','서버 delivered 요청으로 설정·Seed·비용 결합','사용자 제공 금액·Seed를 기록 진실로 사용하지 않음'],
 ['generate/refund','서버 검증 가능한 기술적 제공 실패 조사','클라이언트 실패 주장만으로 반환 금지'],
 ['admin/users 및 membership','조작 ID, activate/renew/rejoin/revoke, 대상 사용자','관리자 DB 권한·CSRF·재인증·감사·멱등 처리'],
 ['admin/moderation','정책·규칙·활성·분류·revision','수치·문자열·중복·정책 판본 검사'],
 ['admin/credits/reconcile','제한된 batch·상태 근거 조사','운영자 제한. 임의 잔액 재설정·과거 전체 반환 금지'],
 ['internal/generation-recovery','내부 워커 토큰과 제한 batch','loopback 및 전용 토큰. 사용자 session만으로 호출 금지'],
], [1.6,3,3])
h2('14.6 내부 서비스 API')
body('LB POST /jobs 입력은 prompt(서버가 구성한 workflow object), priority(0~100), assets(ID 배열), idempotency_key(64자리), request_fingerprint(64자리)이다. 202로 id와 상태를 반환한다. GET /jobs/by-request/{key}, GET /jobs/{id}, GET /status는 공유 토큰을 요구한다. /healthz는 원장·workflow·비밀값 없이 상태만 반환한다.')
body('검열 POST /moderate 입력은 text와 review_priority(0~100)이다. 내부 인증 후 모델 severity와 categories를 반환한다. timeout·잘못된 label·형식 오류는 available=false 처리로 일시 거절한다. /metrics 접근도 exporter 수집 범위만 허용한다. 공유 토큰의 헤더명은 서비스 계약으로 고정하고 JWT와 재사용하지 않는다.')
body('검열 인증 헤더는 X-Moderation-Token, LB 인증 헤더는 X-LB-Token이다. 검열 응답은 decision=allow/block, severity=safe/controversial/unsafe, categories 문자열 배열, model 문자열, latency_ms 숫자, cached boolean을 제공한다. Safe 등 표시명과 소문자 wire 값은 구분한다. 큐 busy는 503 및 Retry-After:2, 모델 준비 전은 503, 추론 오류는 502이며 Web은 어느 경우에도 허용으로 변환하지 않는다. cache hit도 검토 결과에 근거한 판정이며 모델·판본·정책 변경 시 캐시를 무효화한다.')

chapter(15, '보안 구현 명세 및 위협 대응')
h2('15.1 적용 수준과 위협 모델')
body('본 장은 기존 구현의 보안 항목과 추가 강화 목표를 결합한 필수 구현 명세이다. 현재 코드의 모든 보안 통제가 이미 충족되었다는 의미가 아니다. 강화 항목은 코드 검토와 부정 시험을 통과한 뒤 완료로 기록한다. 보안 실패 시 사용 편의보다 권한·원장·원본 보존의 일관성을 우선한다.')
table(['보호 자산','주요 위협','필수 통제'],[
 ['계정·세션','로그인 추측·세션 탈취·계정 열거','해시·rate limit·HttpOnly·세션 폐기·동일 안내'],
 ['관리 권한','role 조작·IDOR·CSRF','DB 권한 확인·행위 재인증·Origin 및 CSRF 검사'],
 ['크레딧','가격 위조·중복 지급·동시 차감·가짜 반환','서버 견적·CAS·원장·근거 기반 반환'],
 ['GPU·내부망','임의 workflow·SSRF·포트 접근·자원 고갈','노드 allowlist·내부 토큰·network ACL·유한 큐'],
 ['원본·첨부','경로 탈출·악성 파일·권한 우회·용량 고갈','디코딩·재인코딩·소유자 검사·한도·안전 경로'],
 ['비밀정보·백업','Git·로그·명령행 노출·복원 손실','보호 파일·마스킹·암호화·검증·회전'],
], [1.4,2.5,3.8])
h2('15.2 인증 공통 함수')
steps(['requireUser는 session 쿠키 유무·JWT 서명·허용 알고리즘 ES256·issuer=limbus-app·audience=limbus-users·exp를 검증한다. 알고리즘 none·다른 issuer·오래된 token을 거절한다.', 'userId가 문자열 ObjectId인지, sessionVersion이 비음수 정수인지 검사하고 DB User를 읽는다. 삭제 계정·version 불일치·DB 장애는 인증 성공으로 우회하지 않는다.', 'requireAdmin은 requireUser 이후 DB의 현재 role===admin을 검사한다. token의 role·username·브라우저 배지·페이지 middleware 판단은 최종 근거가 아니다.', 'requireActivePro는 현재 CreditWallet의 유효기간 및 관리자 여부를 검사한다. legacy User.role=pro만으로 만료 후 ADVANCED 접근을 허용하지 않는다.', '페이지 middleware는 이동 편의를 위한 선행 검사로 사용한다. 모든 API는 독립적으로 같은 인증·권한 검사를 수행한다.'])
body('JWT에는 userId·username·sessionVersion만 포함하고 비밀번호·이메일·지갑·PRO 가격·내부 토큰을 넣지 않는다. session은 Secure, HttpOnly, SameSite=Lax, Path=/, 최대 24시간을 적용한다. 키 회전 시 기존 세션의 유효 여부와 재로그인 범위를 문서화하며 private key는 Node 서버에만 제공한다. 공개키는 검증용이고 private key와 분리한다.')
h2('15.3 비밀번호·가입·계정 열거')
body('신규 비밀번호는 최소 8자 및 대문자·소문자·숫자·특수문자 정책을 적용하고 bcrypt cost 12로 저장한다. 목표 강화에서는 bcrypt의 72 UTF-8 byte 경계를 명시적으로 검사하여 긴 비밀번호 잘림으로 서로 다른 입력이 같은 값으로 취급되지 않도록 한다. 기존 100자 문자수 제한만으로 이 조건을 충족했다고 판단하지 않는다. 기존 계정의 호환성을 조사한 뒤 신규·변경 경로부터 적용한다.')
body('password·username 입력은 문자열 자료형과 길이를 DB 조회 전에 검사한다. {"$ne":null}과 같은 객체, 배열, null, 이중 인코딩을 쿼리 객체로 넘기지 않는다. 비밀번호 원문은 trim·HTML escape·임의 sanitize로 변경하지 않고 허용 여부만 검사한다. 로그인 실패는 아이디 또는 비밀번호 오류의 동일 문구를 사용한다.')
body('목표 rate limit은 로그인에 IP당 분당 10회·계정 식별자당 15분 5회, 가입에 IP당 시간당 10회를 초기값으로 적용한다. 성공·실패를 어떤 카운터에 반영할지 구분하고 고정 계정 영구 잠금으로 공격자가 사용자를 차단하지 않도록 한다. 초기값은 강화 제안이며 운영 실측 후 정책 판본으로 확정한다. nginx 제한과 앱의 식별자 제한을 함께 적용하고 신뢰된 프록시 외의 X-Forwarded-For를 신뢰하지 않는다.')
h2('15.4 이메일 복구·재인증')
body('계정 복구는 6자리 코드를 암호학적 난수로 생성하고 HMAC-SHA256으로 저장한다. ACCOUNT_RECOVERY_PEPPER는 최소 32바이트 전용 비밀값이다. 코드 만료는 10분, 이메일·목적당 시간당 3회, IP·목적당 시간당 10회, 이메일·목적당 분당 1회 발송 제한을 참고 구현 기준으로 적용한다.')
body('코드 오입력은 목표 강화로 requestId당 최대 5회, 성공 시 원자적으로 일회 소비한다. 만료·이미 사용·이메일 불일치·목적 불일치·다른 요청 ID는 거절한다. 유효한 코드 조회와 소비 사이에 동시에 두 재설정이 성공하지 않도록 조건부 변경을 수행한다. 완료 시 sessionVersion을 증가시켜 기존 세션을 폐기한다.')
body('존재하지 않는 이메일도 같은 응답 구조·안내를 반환한다. 메일 원문·코드·앱 비밀번호·전체 이메일은 로그에 출력하지 않는다. SMTP 실패는 사용자 존재 여부를 드러내지 않게 처리하고 내부 경보에는 발송 오류 분류만 기록한다. 발송 요청의 응답 지연 평준화는 열거 완화 수단이며 rate limit을 대체하지 않는다.')
body('이메일 변경·계정 탈퇴·PRO 부여·회수·정책 초기화 등 민감 조작에는 현재 비밀번호 또는 최근 재인증을 요구하는 목표 명세를 적용한다. 최근 인증시간 10분을 초기 기준으로 하고 별도 서버 저장 또는 서명된 제한 정보로 검증한다. 이메일 소유 확인을 가입 즉시 보장하는 현재 기능과 혼동하지 않으며, 가입 이메일 검증을 추가할 경우 별도 토큰·상태·기간을 정의한다.')
h2('15.5 CSRF·Origin·CORS')
steps(['쿠키 인증을 사용하는 POST·PUT·PATCH·DELETE는 허용된 PUBLIC_ORIGIN과 요청 Origin의 scheme·host·port를 정확히 비교한다. 부분문자열·접미사 비교와 Host 헤더 임의 신뢰를 금지한다.', '브라우저 변경 요청에는 서버 발급 CSRF nonce를 세션에 결합하여 저장하고 X-CSRF-Token으로 제출하도록 한다. 최소 256비트 난수·세션별 값·로그아웃 폐기 정책을 적용한다.', '동일 Origin·CSRF 검사와 SameSite를 함께 사용한다. Origin 없는 일반 브라우저 변경 요청은 거절하고, 내부 워커는 별도 경로·토큰으로만 예외를 허용한다.', 'Access-Control-Allow-Origin:*와 credential 조합을 사용하지 않는다. cross-origin 프론트엔드는 현재 범위에서 지원하지 않으며 필요 시 명시 allowlist를 별도 설정한다.', 'GET으로 멤버십 변경·반환·삭제를 수행하지 않는다. 지갑의 지연 지급 등 조회 과정의 내부 정합성 변경은 사용자 요청 권한과 제한을 확인하여 멱등 처리한다.'])
note('현재 모든 route에 CSRF nonce·Origin 검증이 구현되었다고 단정하지 않는다. 본 항목은 AI 재구현 시 필수 보안 계약이며 기존 서비스 반영 시 호환성·회귀 시험 후 도입한다.')
h2('15.6 XSS·공개 HTML·보안 헤더')
body('프롬프트·닉네임·파일명·오류 메시지·운영 경보는 React 텍스트로 출력한다. 사용자 입력을 dangerouslySetInnerHTML, innerHTML, script 문자열 또는 CSS URL로 삽입하지 않는다. Markdown을 도입하면 허용 태그 기반 sanitizer를 사용하고 javascript:·data:text/html 링크를 거절한다.')
body('목표 헤더는 Content-Security-Policy의 default-src self, object-src none, base-uri self, frame-ancestors none을 기본으로 하고 script는 요청별 nonce·정적 허용 자산을 기준으로 설정한다. Next.js inline script, blob 이미지, WebGL 자산 등 필요한 항목만 추가한다. unsafe-inline·unsafe-eval을 편의상 전체 허용하지 않는다. 배포 전 report-only로 실제 위반을 점검한 후 강제 정책으로 전환한다.')
body('X-Content-Type-Options:nosniff, Referrer-Policy:strict-origin-when-cross-origin, 불필요한 camera·microphone·geolocation 차단 Permissions-Policy를 적용한다. HSTS는 전체 HTTPS 경로와 인증서를 확인한 뒤 활성화하며, 도메인 소유·하위 서비스 확인 없이 includeSubDomains·preload를 적용하지 않는다.')
h2('15.7 IDOR·소유권·관리자 경계')
body('사용자 자원은 조회 조건에 userId를 함께 포함한다. 존재하는 jobId·requestId를 알고 있어도 타 계정이면 404 또는 통일된 접근 거부를 반환한다. query의 userId·DB _id만 변경하여 다른 지갑·이미지·기록을 읽거나 수정할 수 없어야 한다. 관리자 자원 접근은 별도 API·감사 정책으로 정의하며 일반 이미지 API의 본인 소유 규칙을 우회하지 않는다.')
body('body에서 role, adminExempt, balance, quote.totalCredits, walletVersion, membershipExpiresAt, assigned_node를 허용하지 않는다. 스키마 strict만으로 충분하다고 판단하지 않고 DTO allowlist로 요청 필드를 구성한다. 관리자의 허용된 변경은 전용 명령 DTO와 행위자·operationId로 처리한다.')
h2('15.8 업로드·파일 시스템 방어')
steps(['nginx와 앱에서 전체 body 16 MiB, 첨부 실크기 15 MiB를 동시에 제한한다. Content-Length가 없거나 위조되어도 실제 읽은 bytes로 한도를 적용한다.', 'MIME·확장자와 무관하게 sharp 디코딩을 수행하고 픽셀 수 16,777,216 이하 및 단일 프레임을 확인한다. 실패·다중 프레임·SVG·지원 외 형식은 거절한다.', '회전 정규화 후 PNG로 재인코딩하여 EXIF 위치·장치 정보 등을 제거한다. libvips·sharp 취약점 및 메모리 사용량을 lockfile·정기 업데이트 대상으로 관리한다.', '파일명은 서버 asset ID·job ID·순번에서 생성한다. 사용자 filename, ../, URL 인코딩 구분자, 절대경로, NUL을 경로 결합에 사용하지 않는다.', 'resolve한 실제 경로가 지정 루트 안에 있는지 확인하고 symlink를 따라 루트 밖을 읽거나 쓰지 않도록 한다. temp 파일의 owner·mode와 정리 경로도 제한한다.', '결과는 실제 이미지 디코딩·허용 크기·해시 검증 후 제공한다. 파일 로드 실패·워터마크 실패를 GPU 원본 직접 반환으로 우회하지 않는다.'])
h2('15.9 SSRF·워크플로우·내부 API')
body('사용자는 원격 이미지 URL, ComfyUI URL, 노드 URL, model path 또는 workflow object를 제출할 수 없다. 외부 통신 대상은 서버의 고정 설정과 검증된 노드 목록에서만 선택한다. 사용자 제공 URL을 fetch하여 참조 이미지를 대신 다운로드하지 않는다.')
body('GPU 노드 설정 변경 권한은 운영자에게 한정한다. URL scheme·host·port·내부 주소 범위를 검증하고 자격증명·fragment·임의 redirect를 거절한다. 클라우드 metadata 주소·loopback의 민감 포트·외부 임의 host로 변경할 수 없도록 노드 등록 allowlist를 적용한다. DNS 해석 주소 변경을 포함한 SSRF 시험을 수행한다.')
body('Web이 구성하는 ComfyUI 그래프는 허용 노드·파일·연결만 사용한다. 임의 Python 실행·쉘·파일 읽기 노드나 custom node 설치를 사용자 요청에서 허용하지 않는다. 새 모델·custom node 도입은 코드 출처·해시·라이선스·의존성을 검토한 뒤 GPU 환경 snapshot 또는 복구 가능한 기록을 확보한다.')
body('LB·검열·복구·경보 webhook은 서로 다른 최소 32바이트 난수 토큰을 사용한다. 토큰 누락 시 무인증 공개로 시작하지 않도록 목표 명세를 적용한다. 비교는 timing-safe 방식을 사용하고 헤더·request body 전체를 로그에 출력하지 않는다. 인터넷 경로의 평문 HTTP는 금지하고 내부 통신은 승인된 사설망·Tailscale 범위와 ACL로 제한한다.')
h2('15.10 크레딧·멤버십 공격 방어')
body('견적 total·adminExempt·priority·PRO 기간은 서버에서 다시 계산한다. 조작 ID와 요청 해시의 결합, 고유 인덱스, 지갑 CAS, 원장 복구를 모두 적용한다. 같은 ID를 다른 사용자·입력·조작에 재사용하면 409이며, 관리자 갱신 재시도에 다른 효력 시각을 적용하지 않는다.')
body('클라이언트가 이미지 로딩 실패를 주장해도 직접 환불하지 않는다. 서버는 소유자·원장 상태·원래 제공 흐름·결과 접근권·실제 실패 근거를 검증한다. stale 멤버십 명령이 최근 회수 이후 권한을 다시 열지 못하도록 조작의 선행 관계·효력 시각을 확인한다. 보상은 새 명시 원장으로 기록하고 과거 금액을 직접 덮어쓰지 않는다.')
h2('15.11 비밀정보·환경·로그·회전')
body('비밀정보는 보호된 환경 파일·키 파일에 저장하고 원칙적으로 owner 서비스 계정 또는 root 읽기 0600, 디렉터리 0700을 적용한다. PUBLIC 접두어 변수, 브라우저 bundle, Git·PDF·Notion·스크린샷·명령행 인수·환경 dump에 비밀값을 포함하지 않는다. .env.example에는 이름·용도만 두며 실제 값은 없다.')
steps(['토큰·키 목록에 소유 서비스·발급일·회전 방법·의존 서비스만 기록한다. 값 자체는 목록에 저장하지 않는다.', '유출 시 신규 접수·민감 조작을 제한하고 유출 범위와 해당 인증값을 식별한다. 서비스 권한별로 새로운 값을 안전한 경로에서 발급한다.', '검열·LB·워커·webhook의 발신·수신 양쪽을 일관되게 갱신하고 정상·잘못된 토큰 시험을 수행한다.', 'JWT private key 회전 또는 sessionVersion 증가의 기존 로그인 영향과 재로그인 안내를 검토한다. SMTP 앱 비밀번호도 별도 회수·재발급한다.', '과거 Git 이력·배포 백업·문서에 남은 비밀정보는 제거 절차를 검토하되, 파일을 지웠다는 이유로 기존 자격증명이 안전하다고 판단하지 않는다. 회전을 우선한다.'])
h2('15.12 서버·네트워크·백업 보호')
body('SSH는 운영 접속 경로·호스트 키를 검증하고 장기적으로 전용 키·최소 권한 계정을 사용한다. root 비밀번호를 문서에 넣거나 공용 팀 계정으로 상시 공유하지 않는다. DB는 내부 인터페이스와 필요한 Web 소스만 허용하며 exporter는 업무 DB 계정이 아닌 전용 모니터링 권한을 사용한다.')
body('systemd는 NoNewPrivileges, PrivateTmp, ProtectSystem 등 격리를 적용하되 Web 원본·LB DB·업로드 등 실제 쓰기 경로만 ReadWritePaths로 허용한다. 서비스가 정상 기동했다는 이유로 루트·코드·모델 전체 쓰기를 허용하지 않는다. 실행 계정이 JWT key·백업 복호화키·다른 서비스 토큰을 불필요하게 읽지 못하도록 한다.')
body('DB 백업은 암호화하고 키와 백업을 같은 공개 위치에 저장하지 않는다. 원본·LB SQLite·Mongo 시점의 관계를 기록한다. SQLite WAL 파일의 단순 복사 대신 일관된 backup API 또는 쓰기 정지 후 snapshot을 사용한다. 복원 시험은 격리 환경에서 수행하며 운영 DB를 시험 목적으로 복원하지 않는다.')
h2('15.13 보안 완료 조건')
body('인증 없이 API 호출, 만료·변조 JWT, 관리자·PRO 역할 위조, 다른 사용자의 requestId·jobId·wallet 조회, CSRF·Origin 누락, NoSQL 객체 입력, XSS, 초과·손상·경로 탈출 업로드, 임의 URL·workflow 제출, 내부 토큰 누락, rate limit, 복구 코드 재사용·동시 소비, 가격 위조·중복 반환을 부정 시험으로 수행한다. 실패해야 할 요청이 2xx로 업무 변경을 수행하면 배포를 중단한다.')

chapter(16, '실행 설정·디렉터리·통신 명세')
h2('16.1 환경 구성 원칙')
body('아래 값은 재구현용 기본 설계이며 실제 주소·실행 계정·기존 서비스 이름은 배포 시 확인한다. Web 공개 origin, 내부 DB/LB/검열 주소, 모델 저장 경로, 원본·브로커 경로 및 SMTP 정보가 최소 환경 입력이다. 비밀값은 운영자가 보호된 경로에서 발급·주입하며 AI가 임의로 공유 비밀번호를 생성해 문서에 남기지 않는다.')
table(['서비스','설정 변수','값·검증 및 실패 처리'],[
 ['Web','PUBLIC_ORIGIN','HTTPS 절대 origin. Origin/CSRF 허용 기준. 누락 시 변경 API 활성화 금지'],
 ['Web','MONGODB_URI, JWT_PUBLIC_KEY 및 private key 경로','내부 DB URI·ES256 키. 실제 내용 문서·로그 금지'],
 ['Web→LB','LB_URL, LB_SHARED_TOKEN','승인 내부 origin / 별도 32바이트 이상 토큰. 공백·비어 있음 거절'],
 ['Web→검열','MODERATION_URL, MODERATION_SHARED_TOKEN','승인 내부 서비스 / LB와 다른 토큰'],
 ['Web','FLUX2_PROFILE','기본 turbo. 요청별 base-dev 권한 검사와 구분'],
 ['원본','ORIGINAL_STORAGE_PATH, MAX_BYTES, RESERVE_BYTES','/var/lib/fluction/originals / 4 GiB / 3 GiB. 실제 구현 변수 접두어 확인'],
 ['복구','GENERATION_RECOVERY_TOKEN, BASE_URL','전용 32바이트 이상 토큰 / http://127.0.0.1:3000 기본'],
 ['복구','INTERVAL_MS, HTTP_TIMEOUT_MS, BATCH_SIZE','30000 / 15000 / 25 기본. 실제 변수에는 GENERATION_RECOVERY_ 접두어'],
 ['검열','MODERATION_MODEL_PATH, MODEL_NAME','보호된 모델 경로 / Qwen/Qwen3Guard-Gen-0.6B. 실제 변수는 MODERATION_MODEL_NAME'],
 ['검열','MODERATION_CPU_THREADS, PARALLEL_REQUESTS','호스트 여유·벤치마크로 확정. 실제 변수는 MODERATION_PARALLEL_REQUESTS'],
 ['검열','HF_HUB_OFFLINE, TRANSFORMERS_OFFLINE','모델 준비 후 운영 시 1. 시작 중 임의 외부 다운로드 금지'],
 ['LB','BROKER_PATH, ASSET_DIR, GPU 설정 경로','DB·업로드·노드 구성 위치. 사용자가 변경 불가'],
 ['계정 복구','ACCOUNT_RECOVERY_PEPPER, SMTP 설정','전용 난수 및 메일 발송 자격증명. 운영 발송 가능성 확인'],
 ['경보','MONITORING_WEBHOOK_TOKEN','전용 webhook 토큰. JWT·LB·검열 토큰 재사용 금지'],
], [1,2.4,4])
note('축약 변수 MAX_BYTES와 RESERVE_BYTES의 정확한 이름은 ORIGINAL_STORAGE_MAX_BYTES, ORIGINAL_STORAGE_RESERVE_BYTES이다. 코드 예시는 문서 가독성을 위한 축약이 아니라 실제 변수명을 사용한다.')
h2('16.2 디렉터리 배치')
table(['영역','목표 경로','권한·보관'],[
 ['공개 소스','web-server / lb / moderation-service / gpu-server / monitoring','Git 관리. .env·키·생성 파일 제외'],
 ['환경·비밀','/etc/fluction/*.env 및 개별 key 파일','보호 계정만 읽기. 배포 overlay 대상 제외'],
 ['Web 릴리즈','/opt/fluction/releases/<release-id>/web-server','불변 빌드. 배포 전후 해시 기록'],
 ['원본','/var/lib/fluction/originals','Web·워커만 쓰기. 릴리즈 삭제와 무관'],
 ['LB 원장·업로드','/var/lib/fluction-lb/broker.db, uploads','LB 전용 소유. backup 및 만료 정리'],
 ['검열 환경','/data/fluction-moderation, /data/models/Qwen3Guard-Gen-0.6B','전용 venv·모델 읽기 및 캐시 제한'],
 ['GPU 모델·입력','/data/ComfyUI/models, /data/ComfyUI/input/fluction','모델 읽기 위주. 입력은 별도 만료'],
 ['로그·백업','journald 및 승인된 암호화 backup 경로','용량 상한·보존·복호화 권한 분리'],
], [1.2,3.3,2.8])
h2('16.3 통신·포트·노출 설계')
table(['발신→수신','포트·프로토콜','허용 경계'],[
 ['브라우저→Web reverse proxy','443 / HTTPS','공개 서비스 경로만. 로그인·변경 제한'],['proxy→Next.js','3000 / loopback HTTP','다른 호스트 직접 공개 금지'],
 ['Web→MongoDB','27017 / 내부 연결','전용 앱 계정·필요 DB 권한. 원격 임의 IP 차단'],['Web→LB','8000 / 승인 내부 HTTP','Web 소스 및 공유 토큰'],
 ['Web→검열','환경으로 정한 내부 포트','Web·monitoring 소스 한정. 포트 확정 후 ACL 반영'],['LB→ComfyUI','8188 / 8189 / 내부 HTTP','LB 소스만. 일반 사용자 직접 요청 차단'],
 ['워커→Web 내부 API','3000 / loopback','전용 토큰 및 중복 호출 제한'],['monitoring→exporter','9100·9216·9400 등','수집 host만. 업무 원문 노출 금지'],
 ['운영자→SSH','22 / 승인 경유·Tailscale','호스트 키 확인·전용 키·최소 권한'],['Grafana·Prometheus UI','loopback 및 SSH 터널','인터넷 공개 금지. 관리자 승인 접근'],
], [2.1,2,3.2])
body('포트 번호만 열지 말고 발신 호스트·서비스 계정·인증값을 함께 제한한다. OpenStack 보안그룹, 호스트 firewall, Tailscale ACL은 각각 다른 계층이며 모두 필요한 경계에서 대조한다. Tailscale 프로필 전환은 연결 목적과 서비스 영향이 확인된 경우에만 수행한다.')
h2('16.4 설치·버전 관리')
body('Web은 Next.js 15·React 19·TypeScript·Tailwind 4·Mongoose·jose·bcryptjs·sharp·Three.js를 사용한다. package-lock으로 설치를 재현하고 버전 갱신은 별도 시험 후 수행한다. 검열 requirements의 FastAPI·Transformers·uvicorn과 LB requirements는 분리하며, GPU PyTorch/CUDA 조합은 RTX 5090 지원 및 ComfyUI 실행을 실제 host에서 확인한 뒤 기록한다.')
body('모델 설치는 승인된 계정으로 공식 자료를 확인하고 파일을 임시 경로에 받아 해시·이름·포맷을 검증한 뒤 게시한다. 검열 모델은 AutoTokenizer·AutoModelForCausalLM의 신뢰 코드 실행 범위를 제한하고 불필요한 trust_remote_code를 사용하지 않는다. ComfyUI custom node를 설치할 때 임의 shell 실행 스크립트를 그대로 실행하지 않는다.')

chapter(17, '빌드·배포·운영 전환 절차')
h2('17.1 배포 전 필수 게이트')
table(['게이트','통과 조건','중단 조건'],[
 ['G1. 명세','역할·정책·API·보안 변경 확정','상충 정책·미정 필수 인터페이스'],['G2. 품질','타입·정적 검사·단위·통합·보안 시험 성공','권한 우회·중복 차감·위조 입력 수용'],
 ['G3. 복구','Mongo·LB·원본 backup 식별·무결성 확인','검증되지 않은 backup·복구 절차 없음'],['G4. 상태','운영 파일 해시·작업 상태·용량 확인','변경 충돌·drain 미완료·디스크 부족'],
 ['G5. 설정','비밀·접근·경로·인덱스 준비','비밀 파일 덮어쓰기·고유 인덱스 미준비'],['G6. 전환','배포·서비스 재시작 권한 및 rollback 준비','미승인 DB 변경·복구 불가능한 삭제'],
], [1.4,3,3])
h2('17.2 검증용 명령과 격리 원칙')
story.append(para('Web 격리 릴리즈 디렉터리\nnpm ci\nnpm exec -- tsc --noEmit\nnpm exec -- eslint app lib components scripts\nnpm exec -- tsx --test lib/credits-core-domain.test.ts\nnpm exec -- tsx --test scripts/test-flux2-profiles.ts\nnpm run build\n\nLB·검열 전용 venv\npython -m unittest discover -s lb -p "test_*.py"\npython -m unittest discover -s moderation-service -p "test_*.py"', 'code'))
body('명령은 의존성이 준비된 격리 환경의 예시이다. 각 시험의 DB guard·mock 설정·PYTHONPATH를 확인하고 실제 repository의 실행 계약에 맞추어 수행한다. standalone Mongo 시험은 명시적인 시험 DB 이름만 허용하며 production URI를 환경에 넣고 실행하지 않는다. 운영 빌드 디렉터리를 build 대상으로 재사용하지 않는다.')
h2('17.3 전환 수행 순서')
steps(['현재 Web BUILD_ID·commit·파일 해시·systemd 설정·LB active 작업·DB 인덱스·디스크를 기록한다. 비밀 파일 내용은 기록하지 않는다.', '기존 앱을 별도 release 디렉터리에 복제하고 승인된 변경 manifest만 overlay한다. rsync --delete·전체 저장소 덮어쓰기·untracked 삭제를 사용하지 않는다.', '보호 환경을 기존 값과 분리 보존하며 신규 필수값은 보호된 설정으로 추가한다. 새 빌드·시험은 release에서 수행한다.', '신규 생성 접수만 제한하고 queued·running 작업을 배출한다. 존재하지 않는 drain API를 호출하지 않고 proxy 접수 제한과 상태 확인으로 처리한다.', 'Mongo·SQLite·원본의 일관된 backup 또는 snapshot 식별자를 기록한다. 이후 DB·파일 변경은 필요한 경우에만 수행하고 마이그레이션은 plan→검증→명시 apply로 분리한다.', '서버에서 새 release로 서비스 경로를 전환하고 Web·워커·LB를 의존 순서에 맞게 재시작한다. GPU 환경은 필요할 때 슬롯 하나씩 변경한다.', '로그인·견적·검열·생성·다운로드·기록·반환·원본·경보의 승인된 smoke 시험을 수행한다. 실제 사용자 지갑을 가상 시험 계정처럼 사용하지 않는다.', '기능·지표·인덱스·복구 상태를 확인한 뒤 신규 접수를 재개하고 배포 완료 기록·알려진 한계·이전 릴리즈 보관을 남긴다.'])
h2('17.4 rollback 및 데이터 원장 보호')
body('코드 rollback은 지갑·원장·파일을 삭제하거나 횟수 한도 경로를 다시 켜는 작업과 구분한다. 신규 변경을 차단하고 현재 미완료 원장·작업·접근권을 보존한 뒤 버전 호환을 조사한다. 크레딧 예약을 남긴 상태에서 과거 코드로 전환하면 중복 비용 또는 영구 예약이 생길 수 있으므로 먼저 drain·복구 경계를 확인한다.')
body('DB backup 복원은 최후 수단이며 중단 시점 이후 외부 GPU 작업·지갑 변경·원본 게시와 재조정해야 한다. Mongo만 과거 시점으로 복원하면 이미 수락된 생성과 크레딧이 달라질 수 있다. 과거 원장 편집·사용자 잔액 reset·원본 전체 삭제를 rollback로 사용하지 않는다.')
h2('17.5 릴리즈 및 제출 저장소')
body('GitHub에는 코드·lockfile·공개 구성 예시·워크플로우·시험·문서를 포함하고 .env·키·인증서·DB dump·업로드·원본·메일 인증값을 제외한다. 커밋 전 staged 변경과 비밀정보 검사를 수행한다. 릴리즈 태그·commit·배포 BUILD_ID·시험 결과와 생성 모델·LoRA 해시를 하나의 배포 식별 기록으로 연결한다.')
body('GitHub 소스 이력은 DB·원본 이미지 backup이 아니다. 오래된 서버 배포 사본을 정리하기 전에는 소스가 저장소에 있다는 사실뿐 아니라 비밀 파일·런타임 데이터·복구에 필요한 파일의 보존 위치를 확인한다. 삭제 대상은 정확한 경로·용도·보존 여부를 조사하고 회수 가능한 방법을 우선한다.')

chapter(18, '모니터링·로그·운영 경보')
h2('18.1 수집 및 배치')
body('Prometheus·Alertmanager·Grafana는 독립 모니터링 역할로 배치하고 기존 Web·GPU 업무와 수집 부하를 분리한다. 참고 설계는 2 vCPU·RAM 4 GiB·루트 50 GiB이며, 실제 OpenStack 가용 자원·Cinder 접근을 확인한 후 적용한다. Prometheus 보존은 30일 또는 20 GiB 중 먼저 도달하는 조건을 참고값으로 사용한다.')
body('node_exporter는 서버 자원, mongodb_exporter는 DB, DCGM exporter는 GPU, LB /metrics는 작업 수·상태·큐·슬롯을 제공한다. 수집 간격은 node 15초, LB·GPU 10초, MongoDB 30초를 초기 정책으로 두고 수집 실패·시계 차이·권한 오류를 확인한다. 모니터링 서버 자신도 수집한다.')
h2('18.2 필수 메트릭')
table(['범주','필수 지표','진단 용도'],[
 ['Web','응답·오류·세션·견적·복구 처리 및 저장 실패','입력·권한 오류와 의존 서비스 장애 분리'],['검열','실행·대기·거절·timeout·분류 및 응답시간','CPU 병목·정책 판정·큐 포화'],
 ['LB','queued·running·done·failed·slot health·최장 대기·DB+WAL 크기','GPU 병목·영속 큐·재시작 불확실 작업'],['GPU','온도·VRAM·utilization·XID·ComfyUI health','하드웨어·모델·프로세스 문제 구분'],
 ['Mongo·크레딧','연결·백업 시각·CAS 충돌·복구 표식·uncertain','중복·미완료·backup 실패 탐지'],['원본','사용 bytes·예약 여유·저장·삭제 실패·고아 수','디스크 부족·만료 정리 장애'],
], [1.3,3.4,2.7])
body('메트릭 label에 userId·requestId·프롬프트·이메일을 넣지 않는다. 높은 cardinality와 개인정보 노출을 방지하고 요청 추적은 제한된 내부 운영 기록의 식별자를 사용한다. 서비스 로그는 journald 용량 제한으로 관리하며 Prometheus에 원문 로그를 넣지 않는다.')
h2('18.3 경보 정책')
table(['영역','경고','심각'],[
 ['수집 대상 응답','별도 확인','2분 이상 응답 없음'],['디스크·메모리 여유','15% 미만 10분','8% 미만 5분'],
 ['비GPU 서버 CPU','90% 초과 10분','98% 초과 10분'],['시스템 온도','80°C 초과 10분','90°C 초과 2분'],
 ['GPU 온도·XID','82°C 초과 5분','88°C 초과 2분 또는 최근 XID'],['생성 큐','10건 초과 5분','50건 초과 2분'],
 ['최장 대기','2분 초과','10분 초과'],['LB DB+WAL','512 MiB 초과 15분','1 GiB 초과 10분'],
 ['Mongo backup','보관 개수 불일치','30시간 미성공'],['원본·원장','여유 공간·미완료 증가','저장 중단·정합성 검증 실패'],
], [1.5,2.6,2.6])
body('GPU 서버 CPU는 별도 계산 작업으로 포화될 수 있으므로 단순 CPU 100%를 서비스 장애로 단정하지 않는다. 시스템 온도·메모리·검열 지연·GPU health를 함께 확인한다. 경보 수치를 낮추기 위해 정상 계산 작업을 임의 종료하거나 프로세스 우선순위를 변경하지 않는다.')
h2('18.4 경보 전달·해결')
body('firing·resolved는 인증 webhook으로 관리자 화면에 전달한다. critical 반복은 30분, warning은 4시간을 참고값으로 사용하고 같은 원인의 critical이 있으면 warning을 억제한다. 해결된 경보는 30일 TTL로 정리한다. 알림 발송 성공과 실제 원인 해결을 구분하여 조치자·원인·검증·해결 시각을 기록한다.')
body('Grafana·Prometheus UI는 loopback·SSH 터널을 기본으로 한다. Web 관리자 세션으로 Grafana 접근을 연동할 경우 Viewer 권한과 provisioning 배포를 유지한다. URL을 알고 있거나 로컬 저장소 배지를 바꾸었다는 이유로 대시보드 관리 권한을 부여하지 않는다.')

chapter(19, '시험 명세 및 합격 판정')
h2('19.1 시험 환경·기록·독립성')
body('시험 계정은 일반 A·일반 B·활성 PRO·만료 PRO·관리자를 격리 DB에 생성한다. 생성기·LB·검열 mock과 실제 GPU 시험을 구분한다. 각 시험 전후 지갑·원장·요청·파일 수를 기록하고 초기화 범위를 해당 시험 자원으로 제한한다. 개인정보나 운영 비밀값은 fixture에 사용하지 않는다.')
body('시험 기록은 ID, 요구사항, 담당·검토자, 사전 조건, 입력·절차, 예상 HTTP·상태·데이터 변화, 실제 결과, 증빙 및 합격/실패/미실시를 포함한다. 다음 표의 예상 결과는 목표 계약이다. 기존 endpoint의 응답 코드가 다르면 코드·문서·UI를 함께 정리하고 단순히 시험 기대값을 느슨하게 바꾸지 않는다.')
h2('19.2 회원·세션·계정 복구')
table(['시험','입력·절차','예상 결과 및 불변식'],[
 ['AUTH-01','영문숫자 4~20자 ID, 유효 이메일·비밀번호·현재 약관으로 가입','201 / hash 저장 / role=user / 승인 시각은 서버값'],
 ['AUTH-02','이메일 누락·형식 오류·중복 이메일 가입','400 또는 중복 409 / User·지갑 생성 없음'],
 ['AUTH-03','username에 객체·배열·Mongo 연산자 제출','400 / 쿼리 주입·계정 조회·발급 없음'],
 ['AUTH-04','틀린 ID와 틀린 비밀번호를 각각 로그인','동일 401 안내 / 계정 존재 판별 정보 최소화'],
 ['AUTH-05','정상 로그인 후 쿠키 검사','Secure·HttpOnly·SameSite=Lax·24시간 / hash 반환 없음'],
 ['AUTH-06','만료·변조·다른 alg/issuer/audience token','401 / 자원 변경·견적·GPU 접수 없음'],
 ['AUTH-07','비밀번호 변경·복구 뒤 이전 token 재사용','sessionVersion 불일치 401 / 새 세션만 유효'],
 ['AUTH-08','없는 이메일과 존재하는 이메일 복구 요청','같은 응답 구조 / 코드·존재 정보·메일 비밀 미노출'],
 ['AUTH-09','10분 만료·다른 이메일·목적·requestId 코드','거절 / password·sessionVersion 변경 없음'],
 ['AUTH-10','같은 유효 코드를 동시에 2회 사용','성공 최대 1회 / 나머지 재사용 거절'],
 ['AUTH-11','발송 한도 및 잘못된 코드 5회 초과','429 또는 정해진 제한 오류 / 추가 메일·변경 없음'],
 ['AUTH-12','다른 계정의 email/password/delete 요청','401·404 / 대상 회원·파일·원장 변화 없음'],
], [1,3.2,3.3])
h2('19.3 생성·모델·첨부')
table(['시험','입력·절차','예상 결과 및 불변식'],[
 ['GEN-01','일반 계정 FAST 8·표준·짧은 프롬프트','접수→delivered / nominal·payable=100 / 유효 이미지'],
 ['GEN-02','일반·만료 PRO가 ADVANCED 요청','403 / 검열·예약·GPU 접수 없음'],
 ['GEN-03','활성 PRO ADVANCED 10·28·29·40','150·150·160·270 C / 허용된 스텝만 실행'],
 ['GEN-04','FAST 7·9, ADVANCED 9·41·소수·NaN','400 또는 프로필 409 / 차감 없음'],
 ['GEN-05','5비율×3해상도 프리셋','정해진 width·height / 임의 픽셀 입력 무시 아닌 거절'],
 ['GEN-06','같은 requestId·같은 입력 재시도','같은 resolvedSeed·job·결과·차감 / 새 GPU 작업 없음'],
 ['GEN-07','같은 requestId에서 prompt·seed·참조 변경','409 / 기존 요청·원장 보존'],
 ['GEN-08','15 MiB 경계·16 MP 초과·손상·SVG·애니메이션','경계 허용·초과/위험 거절 / asset·예약 없음'],
 ['GEN-09','회전 EXIF 포함 이미지 편집','방향 정규화·EXIF 제거 / 지정 슬롯 업로드 / +30 C'],
 ['GEN-10','GPU done이나 손상·빈 결과·워터마크 실패','delivered 금지 / 기술적 반환 또는 안전한 복구'],
 ['GEN-11','img2img 파일 선택·드래그·클립보드 및 첨부 삭제','동일 단일 첨부 상태 / 삭제 후 텍스트 생성·편집 추가 비용 없음'],
 ['GEN-12','같은 원본에서 배경·색상·표현 방식 수정','변경 지시 반영과 보존 대상 특징을 구분 평가 / 결과 비교 기록'],
 ['GEN-13','같은 참조·지시·Seed로 FAST·ADVANCED 비교','참조 조건 실행 / 설정·품질·소요시간 기록 / 권한 정책 일치'],
 ['GEN-14','참조 업로드·GPU 실행·결과 저장 중 장애','임시 파일 정리 또는 복구 추적 / 중복 차감 없음 / 확정 실패 전액 반환'],
], [1,3.2,3.3])
h2('19.4 검열·Qwen 큐')
table(['시험','입력·절차','예상 결과 및 불변식'],[
 ['MOD-01','sexual 14점 / 15점 경계','14는 Qwen / 15는 즉시 차단 / 차단 차감 0'],
 ['MOD-02','violence·minors·총점 높음, sexual 낮음','단어만으로 즉시 차단하지 않고 Qwen 문맥 검토'],
 ['MOD-03','단어 점수 0 일반 요청','Qwen 호출 발생 / 옛 review threshold 우회 금지'],
 ['MOD-04','Safe·Controversial·Unsafe 응답 mock','허용·허용·차단 / Unsafe 예약 없음'],
 ['MOD-05','검열 비활성·timeout·잘못된 label·토큰 오류','503 일시 거절 / GPU 접수·비용 예약 없음'],
 ['MOD-06','검토 큐 capacity 초과·대기 만료','제한 오류 / 실제 추론 슬롯 수 상한 유지'],
 ['MOD-07','낮은 점수 대기 후 높은 점수 연속 유입','1초 aged 요청 우선 / 기아 방지'],
 ['MOD-08','HTTP 취소 중 CPU 추론 계속 실행','추론 종료 전 active 슬롯 반환 없음'],
 ['MOD-09','단어·분류·전체 토글 일괄 저장·revision 경쟁','검증 후 판본 갱신 / stale 편집 409 목표'],
 ['MOD-10','판정 로그·metrics·운영 경보 확인','원문·토큰·이메일 미포함 / 제한된 판정·해시'],
], [1,3.2,3.3])
h2('19.5 크레딧·PRO 정합성')
table(['시험','입력·절차','예상 결과 및 불변식'],[
 ['CR-01','일반 첫 접근과 동일 KST 일 반복','1,000 C 단 한 번 / 반복 누적 없음'],
 ['CR-02','일반 미접속 여러 날 뒤 접근','당일 1,000 C만 / 지난 지급분 누적 없음'],
 ['CR-03','ordinary 1,000 지급 뒤 PRO 활성화','ordinary 유지 + pro 50,000 + 당일 3,000'],
 ['CR-04','활성 PRO 미접속일·만료 경계 접근','활성 기간 일일만 적립 / 만료 후 3,000 중지'],
 ['CR-05','갱신·재가입 같은 operationId 반복','기간·50,000 지급 최대 1회'],
 ['CR-06','월말 활성화·윤년·KST 자정 조작','달력 월 clamp·고정 effectiveAt / 재시도 결과 동일'],
 ['CR-07','PRO 만료·회수 후 잔액·ADVANCED 조회','적립분 보존 / 고급 권한·일일 충전 종료'],
 ['CR-08','999·1,000·2,000·2,001 code points','긴 비용 0·20·20 / 초과 거절'],
 ['CR-09','350 C 설정과 관리자 동일 설정','일반 총 350 / admin 명목 350·실차감 0'],
 ['CR-10','잔액 부족 및 클라이언트 위조 견적','402·서버 재산정 / 예약·GPU 접수 없음'],
 ['CR-11','같은 ID 20회 동시 예약','예약 적용 1회 / 결과 동일 / 음수 잔액 없음'],
 ['CR-12','다른 ID로 가용 잔액보다 많은 동시 요청','성공분 총액≤가용 / 실패는 부족 / walletVersion 단조 증가'],
 ['CR-13','reserve CAS 직후 원장 완료 전 종료','lastMutation으로 복구 / 추가 차감 없음'],
 ['CR-14','reverse CAS 직후 종료·재실행','반환 1회 / reserve provenance 보존'],
 ['CR-15','100 C ordinary 예약→자정→실패 반환','compensation에 해당 100 전액 / 새 ordinary 영향 없음'],
 ['CR-16','failed·cancelled와 missing·bare done 각각 reconcile','확인 실패만 해제 / missing·done은 자동 반환·확정 금지'],
 ['CR-17','새 회수 뒤 과거 prepared 갱신 재시도','409 / PRO 재개·지급 없음'],
 ['CR-18','반환·release·commit 중복 및 관리자 실패','최종 상태 일회 / 면제에 보상 생성 없음'],
], [1,3.2,3.3])
h2('19.6 큐·서버·브라우저 복구')
table(['시험','입력·절차','예상 결과 및 불변식'],[
 ['REC-01','같은 LB key·같은/다른 fingerprint','기존 job 반환 / 다른 요청 충돌'],
 ['REC-02','슬롯 2개에 여러 요청·장애 슬롯','슬롯당 concurrency 준수 / 장애 신규 배정 없음'],
 ['REC-03','접수 응답 유실 및 submitting missing','uncertain 유지 / 자동 해제·새 생성 금지'],
 ['REC-04','안전한 dispatch fence 미제출 확정','근거 확인 후 해제 / 중복 POST 없음'],
 ['REC-05','POST 후 브라우저 종료·Web 요청 단절','서버 워커가 기존 작업 완료 / 같은 결과 복구'],
 ['REC-06','모바일 앱 전환·offline·새로고침·다른 계정','본인 상태만 복구 / 타계정 pending 재사용 없음'],
 ['REC-07','Web·LB 재시작 후 미완료 상태','원장·파일 보존 / GPU 재실행 위험 별도 기록'],
 ['REC-08','워커와 화면이 동일 done을 동시에 완료','원본·기록·크레딧·사용량 확정 한 번'],
 ['REC-09','순수 대기 59·60·61초 및 입력 부족','61초 안내 / 자체 생성 제외 / 불명 추정 고지'],
], [1,3.2,3.3])
h2('19.7 원본·권한·운영')
table(['시험','입력·절차','예상 결과 및 불변식'],[
 ['STORE-01','FREE·활성 PRO·admin 요청','보관 7·30·30일 최초 고정'],
 ['STORE-02','다른 계정 jobId·image 순번·임의 node·path','404/입력 거절 / 파일·내부 위치 미노출'],
 ['STORE-03','GPU 원본 삭제 뒤 Web 원본 다운로드','Web 저장 유효기간 안에서 정상 제공'],
 ['STORE-04','48시간 내 만료·이미 만료·TTL 지연','안내 강조 / API 만료 거부 / GPU 우회 없음'],
 ['STORE-05','저장 상한·시스템 여유 부족','차감 전 신규 중단 / 미만료 원본 임의 삭제 없음'],
 ['STORE-06','파일 게시·DB·확정 사이 중간 종료','복구 가능 / 부분 원본 공개·중복 저장·차감 없음'],
 ['STORE-07','잠금 남음·고아 temp·symlink 탈출','쓰기 중지·안전 격리 / 정상 작업 디렉터리 보존'],
 ['STORE-08','기록 삭제·탈퇴·만료 정리 실패','소유자 데이터 범위 처리 / 재시도·경보'],
 ['OPS-01','backup 무결성·격리 복원·SQLite WAL','복원 지표 일치 / 운영 DB 미변경'],
 ['OPS-02','firing→resolved·중복 경보·위조 webhook','인증 경보만 등록 / 반복·억제·해결 기록'],
], [1.2,3.1,3.3])
h2('19.8 강화 보안 및 UI 회귀')
table(['시험','입력·절차','예상 결과 및 불변식'],[
 ['SEC-01','외부 Origin·CSRF 누락/오류·credential CORS','403 / 변경 없음 / wildcard 미허용'],
 ['SEC-02','JWT none·다른 alg·role claim·삭제 계정','인증 또는 권한 거절 / UI middleware 우회 무효'],
 ['SEC-03','프롬프트·경보에 HTML·script·javascript 링크','텍스트로 표시 / 스크립트 실행 없음'],
 ['SEC-04','도메인 접미사 위조·metadata URL·redirect','SSRF 대상 접근·등록 거부'],
 ['SEC-05','임의 workflow·model file·custom 실행 노드','입력 거절 / 서버 allowlist 그래프만 실행'],
 ['SEC-06','필수 내부 토큰 누락 상태로 서비스 시작','시작 또는 기능 활성 거부 / 무인증 운영 금지'],
 ['SEC-07','저장소·bundle·PDF·로그 비밀 스캔','실키·token·메일 코드·앱 비밀번호 없음'],
 ['UI-01','모바일 생성 대기·스크롤·키보드·앱 복귀 녹화','심한 반복 플리커·넘침 없음 / 상태 유지'],
 ['UI-02','이미지 팝업·키보드·닫기·모바일 viewport','nav 위 배치 / 내부 스크롤 / focus 복귀'],
 ['UI-03','갤러리 1·6 경계 자동·수동 회전','6-1-2 및 5-6-1 연속 / 중앙 강조'],
 ['UI-04','메인 재방문·GPU context 실패·저성능 장치','즉시 표시·fallback / 실제 프레임 기반 품질 조절'],
 ['UI-05','견적 응답 역순·PRO 만료·멤버십 변경','낡은 비용 폐기 / 서버 거절·권한 안내'],
], [1,3.2,3.3])
h2('19.9 품질·속도 벤치마크 보고 형식')
body('검열은 10건 고정 표본을 사용하고 각 건의 예상 label·실제 label·최종 허용·대기·추론·전체 시간을 기록한다. 이미지 생성은 텍스트 생성 6건과 주요 기능 img2img 4건을 기준으로 한다. 텍스트는 한국어·영문과 우주·인물·동물·사물을 포함하고, img2img는 배경·색상·표현 방식 변경 및 특징 보존을 비교한다. 대규모 통계 대신 현재 장비에서의 재현 가능한 비교를 목표로 한다.')
body('조건표에는 모델·LoRA 해시, GPU·드라이버·PyTorch·ComfyUI 판본, warm/cold, 해상도·Steps·Seed·참조 유무를 기록한다. 계측은 검열 대기·추론, GPU 큐, 모델 로딩, 샘플링, VAE·파일 저장, Web 검증·전달로 분리한다. 큐 대기를 포함한 전체 시간과 GPU 자체 생성 시간을 같은 값으로 비교하지 않는다.')
body('평균·중앙값·최대·p95·실패 건수를 기록하며 결과 이미지의 프롬프트 반영·구조 오류·텍스트 가독성·원본 보존을 평가한다. 점수 기준과 평가자를 명시한다. 실측 전 숫자는 목표 또는 공란으로 두고 생성시간·정확도·통과 건수를 임의 작성하지 않는다.')

chapter(20, '추진계획·산출물 및 변경 관리')
h2('20.1 추진계획 요약')
body('착수 기준일은 2026년 9월 9일경이며, 문서 기준일인 10월 2일은 4주차로 구분한다. 개발·통합·내부 검증은 10주로 계획하고, 남는 11~14주차는 외부인 테스트 기간으로 배정한다. 일정은 아래 요약표에서만 관리하며 기간 배치는 실제 완료 실적을 의미하지 않는다.')
table(['기간','주요 작업','주관·협업','목표 산출물'],[
 ['1~3주차\n9.9.~9.29.','기초 기능·요구사항·역할·환경 및 API 설계','하진 총괄 / 전원','기초 점검·구성도·정책·계약'],
 ['4주차(현재)\n9.30.~10.6.','설계 검토·시제품 구성·img2img 연동 준비','연웅 AI / 영현 화면 / 하진 검열·큐 / 수홍 운영','참조 이미지 처리·연동 명세'],
 ['5~6주차\n10.7.~10.20.','주요 기능 img2img 개발·화면·회원·검열·생성 큐 통합','연웅 img2img / 영현 화면·회원 / 하진 검열·큐 / 수홍 결과 복구','이미지 기반 생성 시제품·통합 시험'],
 ['7~8주차\n10.21.~11.3.','크레딧·PRO·기록·원본·복구·백업·모니터링 연계','연웅 데이터 / 수홍 운영 / 영현 안내 / 하진 검토','원장·보관·복구·경보 검증'],
 ['9~10주차\n11.4.~11.17.','내부 기능·보안·품질·모바일·장애 시험 및 테스트 배포','수홍 시험 / 영역별 수정 / 하진 보안·통합','내부 검증 결과·외부 테스트용 릴리즈'],
 ['11~14주차\n11.18.~12.15.','외부인 테스트·오류 수정·재검증·결과 정리','수홍 피드백 관리 / 영현 사용성 / 연웅 품질 / 하진 검토','사용자 피드백·결함 조치·최종 보고'],
], [1.45,3.05,2.6,2.2])
note('외부인 테스트는 내부 보안·원장·복구 검증을 통과한 릴리즈에서 수행한다. 필수 검증을 생략하여 외부 공개 시점만 맞추지 않는다.')
body('외부 테스트는 일반 사용자 관점에서 가입·텍스트 생성·img2img 첨부와 수정 지시·모바일 복귀·크레딧 표시·기록·다운로드를 확인한다. 참여자는 일반 시험 계정을 사용하고 필요한 PRO 시험 권한은 관리자가 제한적으로 부여한다. 내부 관리 기능·서비스 인증값·DB·GPU 직접 접근은 제공하지 않으며 실제 결제는 준비 중 상태를 유지한다.')
body('기기·브라우저·재현 절차·요청 식별자·예상 동작·실제 동작과 동의받은 결과 예시를 수집한다. img2img는 보존 특징과 수정 지시 반영을 함께 평가한다. 개인정보·인증값은 제보에서 제외하고, 결함을 담당자에게 배정한 뒤 수정·재시험·종결 결과를 기록한다. 기간 종료 시 피드백과 조치 내역을 최종 보고서에 반영한다.')
h2('20.2 선행 관계 및 통합 지점')
table(['후속 작업','필수 선행','통합 담당'],[
 ['생성 화면→API','입력 DTO·프로필·견적·오류 계약','영현 + 하진'],['GPU 실행→완료','워크플로우·슬롯·job ID 및 상태 계약','연웅 + 하진'],
 ['크레딧→생성 접수','지갑·원장·예약 ID·LB 멱등 계약','연웅 + 하진'],['복구→비용 확정','상태 전이·실패 증거·파일 제공 확인','수홍 + 연웅'],
 ['원본→다운로드','저장·manifest·소유권·워터마크·만료','수홍 + 영현'],['운영 전환','보안·시험·backup·drain·rollback','하진 + 수홍 / 전원 검증'],
], [2,3,2])
h2('20.3 필수 산출물')
body('각 기능 담당자는 구현 소스 외에 입력·출력 명세, 상태·오류 조건, 설정 이름, 시험 및 장애 대응을 제출한다. 전체 산출물은 요구사항·역할표, 구성도, API 계약, 데이터·인덱스, 텍스트·img2img 생성 워크플로우와 FAST·ADVANCED 설정, 검열 정책·큐, 크레딧·복구·원본 명세, 보안·시험 기록, 배포·운영·backup 기록, 최종 시연·결과 보고서로 구성한다.')
body('실제 결과 보고서에는 본 계획서의 예정 역할을 완료 실적으로 그대로 복사하지 않는다. commit·이슈·검토·시험·배포·작성 이력을 근거로 실제 담당과 변경 내용을 적는다. 공동 검토와 구현은 역할을 구분하여 기록한다.')
h2('20.4 위험 및 우선 대응')
table(['위험','영향','대응'],[
 ['GPU 처리량 한계','대기 증가·고급 생성 지연','슬롯 1·프로필·ETA·유한 접수·실측. 하드웨어 증설은 별도'],
 ['단일 Web·DB·LB','장애 시 서비스 중단','영속 원장·워커·검증 backup·수동 복구. HA라고 주장 금지'],
 ['원본 루트 디스크','용량·장치 고장','상한·여유 보호·만료·별도 볼륨 검토·backup 범위 안내'],
 ['검열 오탐·미탐','정상 차단·위반 통과','분류별 규칙·전수 Qwen·표본·정책 변경 검토'],
 ['GPU 결과와 원장 불일치','잘못된 비용·중복 처리','제공 검증 후 확정·CAS·불확실 보존'],
 ['업로드·메일 남용','메모리·디스크·SMTP 고갈','bytes·pixels·rate·queue·TTL·경보'],
 ['담당 작업량 불균형','지연·검토 부족','범위·선행 분리·검토 지원·확장 보류'],
 ['상업 이용 라이선스','유료 운영 출시 제약','기반 모델·LoRA 사용 조건 확인. 실제 결제 gate'],
], [1.7,2,3.9])

chapter(21, '장애 대응 및 운영 인계')
h2('21.1 장애 분류와 공통 초동')
body('장애는 입력·권한, 검열, 접수·큐, GPU, 결과 저장·제공, 크레딧, DB, 인프라로 분류한다. 사용자 오류와 서비스 실패를 같은 생성 실패로 취급하지 않는다. 우선 신규 접수 제한의 필요성을 판단하고 이미 수락한 작업·원장·원본은 보존한다.')
steps(['발생 시각·서비스·릴리즈·경보·최초 영향과 최근 변경을 기록한다. 토큰·프롬프트·비밀번호를 조사 출력에 포함하지 않는다.', '새로운 손상 가능성이 있는 생성·멤버십·반환 조작을 제한하고 현재 queued·running·submitting·reserved를 기록한다.', '업무 프로세스·DB·디스크·GPU health·검열 readiness를 확인하고 원인 계층을 좁힌다.', '상태 근거가 부족하면 uncertain으로 유지한다. 로그가 없거나 timeout이 났다는 이유만으로 원장을 해제하지 않는다.', '조치 후 원인 관련 시험과 종단 간 기능을 확인한 뒤 접수를 재개하고 재발 방지·남은 한계를 기록한다.'])
package('21.2 검열 장애', '판정되지 않은 요청이 생성되거나 비용이 차감되는 것을 방지한다.', [
 'readiness·CPU·메모리·큐 길이·timeout·인증 실패를 확인한다. 모델 파일·가상환경·환경 변수와 최근 변경을 대조한다.',
 '검열이 불가능한 신규 요청은 503으로 거절한다. 일반 요청을 안전하다고 간주하는 fallback이나 관리자 편의로 전체 검열 자동 해제를 적용하지 않는다.',
 '큐 waiters와 실제 active 추론을 구분하고, 취소된 HTTP 요청의 추론이 살아 있는지 확인한다. 실제 추론을 확인하지 않고 슬롯 카운터를 초기화하지 않는다.',
 '모델 복구 후 10건 정책 시험·응답시간·차감 전 처리 순서를 확인하고 경보를 해제한다.'
 ], '장애 원인·구성 비교·검열 시험 기록.', '판정 불가 시 차감·GPU 접수 0이고 복구 후 Safe·Controversial·Unsafe 흐름이 일치하여야 한다.')
package('21.3 생성 오류 또는 제출 불확실', '실패·성공·불확실한 작업의 비용 처리를 구분한다.', [
 'requestId→GenerationRequest→CreditOperation→LB key·jobId→GPU 결과 순으로 조사한다. 작업 소유자가 다른 자료를 연결하지 않는다.',
 'failed·cancelled·잘못된 산출물은 실제 근거를 저장하고 예약 해제 또는 확정 차감의 반환을 일회 처리한다.',
 'submitting·missing은 신규 ID 재접수·자동 환불 없이 유지한다. LB 기록·GPU prompt ID·결과·접근권을 조사하고 조치 근거를 확보한다.',
 '동일 원장이 reversing이면 저장된 target·allocation을 이어서 적용한다. 금액·효력 시각을 현재 조건으로 다시 계산하지 않는다.'
 ], '요청·원장·LB·GPU 연결 조사 및 비용 처리 근거.', '중복 생성·차감·반환이 발생하지 않고 불확실 상태가 명시적으로 남아 있어야 한다.')
package('21.4 원본 용량·잠금·다운로드 장애', '정상 원본 보관기간과 시스템 여유 공간을 보호한다.', [
 '상한·실제 disk free·inode·쓰기 권한·읽기 경로·매니페스트·만료를 확인한다. 신규 접수와 이미 생성 중인 저장의 영향을 구분한다.',
 '용량 부족이면 신규 요청을 차감 전 중지하고 만료 파일·정해진 백업·고아 temp만 조사한다. 미만료 원본·지갑·정상 작업 디렉터리는 삭제하지 않는다.',
 '남은 lock은 서비스 실행 상태와 작성 프로세스를 확인한 뒤 정지·격리 절차로 처리한다. 자동 잠금 탈취로 동시 게시를 허용하지 않는다.',
 '다운로드는 소유자·접근권·파일·hash·워터마크를 점검한다. API 실패를 직접 GPU URL 제공으로 해결하지 않는다.'
 ], '용량·잠금·접근 조사, 정리·확장 또는 복구 기록.', '미만료 결과의 소유자 제공이 복구되고 정합성·여유 보호 시험을 통과하여야 한다.')
package('21.5 DB·지갑 정합성 장애', '잔액과 원장 증거를 보존하면서 복구한다.', [
 '신규 비용·멤버십 변경을 제한하고 해당 wallet version·lastMutation·operation phase와 전후 스냅샷을 보존한다.',
 '고유 인덱스·DB 연결·CAS 충돌·권한·최근 schema 변경을 확인한다. 인덱스를 삭제해 중복 오류를 숨기지 않는다.',
 '중간 변경은 저장된 operation plan과 version으로 복구한다. 원장 없이 지갑 금액을 직접 수정하거나 reserve provenance를 지우지 않는다.',
 '복원 필요 시 백업 이후 LB·원본·지급·반환 조작을 조사하고 승인된 중단·복원·재조정 절차를 수행한다. 별도 조정은 새 operation으로 기록한다.'
 ], '정합성 비교·복구 표식 처리·backup 및 재조정 기록.', '잔액 비음수·고유 operation·job 연결·정확한 지급/차감/반환을 재검증하여야 한다.')
package('21.6 백업·복구 훈련', 'backup 존재와 실제 복구 가능성을 구분한다.', [
 'backup ID·작성 시각·파일 크기·암호화·복호화 권한 및 Mongo·LB·원본 범위를 기록한다.',
 'DB archive의 전체 암호화·압축 stream 무결성을 확인하고 실제 도구의 dry-run 또는 격리 복원으로 내용 구조를 검증한다.',
 'SQLite backup은 WAL 포함 일관성을 확인하고 읽기 전용 integrity_check와 jobs 상태·키·결과를 비교한다.',
 '원본은 파일 수·크기·manifest·hash·owner·expiresAt을 비교하고 격리 Web에서 허용·거부 다운로드를 시험한다.',
 '복원 소요시간·복원 가능한 최종 시점·손실 범위를 기록한다. 목표 RTO/RPO는 실제 훈련 뒤 정하며 HA로 표현하지 않는다.'
 ], 'backup 목록·무결성·격리 복원 결과 및 실제 복구 시간.', '운영 데이터 변경 없이 격리 복원과 핵심 조회·원장·결과 시험이 재현되어야 한다.')
h2('21.7 운영 인계 항목')
body('인계 문서에는 서비스·실행 계정·안전한 경로·설정 이름·재시작 순서·health/readiness·토큰 회전·backup·원본 보관·불확실 작업 조사·경보·릴리즈·담당 연락 및 알려진 제한을 포함한다. 실제 비밀번호를 문서에 붙이지 않으며 필요한 운영자에게 보호된 경로의 접근 권한을 별도로 부여한다.')

chapter(22, '확장 설계 및 출시 전 확인')
h2('22.1 GPU 서버·슬롯 추가')
steps(['기존 서버 이미지 복제와 신규 설치 중 운영 방식을 선택한다. 복제할 경우 machine-id·SSH host key·Tailscale identity·호스트명·IP·인증값을 새 장비 기준으로 재생성하여 동일 신원이 공존하지 않도록 한다.', 'GPU 드라이버·ComfyUI·Python/CUDA·모델·LoRA 해시·동일 workflow를 검증한다. 기존 서버에 있는 인증 토큰·개인 파일·작업 결과를 그대로 복제하지 않는다.', '슬롯별 CUDA_VISIBLE_DEVICES·포트·서비스 이름·모델 경로와 disk cleanup을 설정하고 슬롯당 동시성 1에서 smoke 시험한다.', 'LB nodes에 고유 id·검증된 내부 URL·enabled=false·max_concurrency·labels를 등록한다. 기존 노드를 제거하지 않고 신규 health 및 단건 생성 후 활성화한다.', 'node·DCGM monitoring target을 추가하고 Prometheus 설정·규칙 검사 후 reload한다. queue·ETA·고장 복구와 원장 일관성을 시험한다.'])
h2('22.2 GPU 등록 GUI 목표')
body('노드 관리 GUI는 관리자 전용 등록 초안→URL·ID·권한 검증→health·모델 capability 확인→disabled 등록→시험→활성화의 단계로 설계한다. 설정 파일을 직접 편집하는 편의를 제공하되 arbitrary URL·서비스 명령·SSH 비밀번호 입력창으로 만들지 않는다. 변경 revision·actor·시각·이전 설정을 기록하고 실패 시 기존 유효 설정을 유지한다.')
body('현재 필수 구현에서는 설정 파일 관리와 health·reload 계약만 요구한다. GUI는 향후 개선안이며 현재 이미 등록 화면을 제공한다고 기록하지 않는다. GPU 두 장 추가가 네 장의 총 슬롯으로 이어질 수 있으나 실제 동시 처리량은 해상도·메모리·모델·CPU·I/O 시험으로 확인한다.')
h2('22.3 실제 결제·유료 출시 선행 조건')
body('실제 결제는 준비 중 상태를 유지한다. 도입 시 서버 주문의 amount·currency·상품·회원·상태를 고정하고 PG callback의 서명·주문·금액·상태를 검증한다. 동일 callback은 유료 지급 한 번만 수행하며 사용자 성공 화면의 query나 클라이언트 flags로 결제 완료를 인정하지 않는다.')
body('유료 잔액은 현재 ordinary·pro·compensation과 의미를 분리한다. 구매 크레딧의 유효기간·취소·부분 사용·PRO 갱신·환불·이월·세금·영수증과 개인정보 처리 내용을 제품·법무 검토 후 확정한다. 현재 표시 가격과 무료 운영의 기술적 반환 정책을 현금 환불 정책으로 그대로 적용하지 않는다.')
body('공식 FLUX.2-dev와 Turbo LoRA 자료에는 Non-Commercial 라이선스가 표시되어 있다. 모델을 서비스에 사용하는 조건과 생성 결과물의 이용 조건은 서로 다르므로, 유료 PRO·크레딧 결제를 실제로 열기 전에 모델·LoRA·text encoder의 사용 허가·계약을 확인하여야 한다. 본 문서는 상업적 운영이 이미 허용되었다는 법적 판단을 제시하지 않는다.')
note('공식 확인 자료: https://huggingface.co/black-forest-labs/FLUX.2-dev 및 https://huggingface.co/fal/FLUX.2-dev-Turbo (확인일 2026. 10. 2.). fal 자료의 8스텝 설명은 모델 기능 참고이며 특정 장비에서의 속도·품질 보장값으로 사용하지 않는다.')
h2('22.4 고가용성·저장소·향후 검열')
body('현재 물리 장비와 단일 compute·GPU host 구성은 노드 장애에 견디는 고가용성을 보장하지 않는다. replica set·다중 LB·GPU 분산·외부 원본 복제를 도입할 때 원장 일관성·슬롯 공유·운영 복잡도를 별도 설계한다. 현재는 영속 상태·복구 워커·backup·수동 복구를 신뢰성 개선으로 설명한다.')
body('원본 저장은 Cinder 볼륨 또는 객체 저장소로 분리할 수 있다. 접근 경로·Web 파일 소유권·만료·hash·backup·복구 비용을 확인한 뒤 확장한다. 프롬프트 검열의 미탐과 참조 이미지 안전성 문제는 향후 이미지 자체 검열 모델로 보완할 수 있으나 현재 기능과 별도 범위로 관리한다.')

chapter(23, 'AI 재구현용 모듈·함수 및 처리 계약')
h2('23.1 적용 방법과 구현 순서')
body('AI 구현자는 본 장과 요구사항·정책·보안·시험 장을 함께 입력으로 사용한다. 현재 운영 환경을 임의로 변경하지 않고 격리된 신규 작업 공간에서 구현한다. 아래 함수명과 모듈 경계는 구현용 목표 계약이며 같은 책임을 가진 구조로 변경할 수 있으나 정책·상태·불변식은 변경하지 않는다.')
steps(['먼저 공개 DTO·enum·가격·시간·해시 등 순수 도메인 모듈을 작성하고 단위 시험을 통과한다.', '인증·DTO 검증·CSRF·재인증·접근 제어의 공통 계층과 schema·고유 인덱스를 구성한다.', '지갑 CAS·원장 복구·PRO 및 예약 API를 standalone 시험 DB에서 구현한다.', 'mock 검열·LB를 이용해 생성 준비·예약·제출·조회·완료·반환을 작성한다.', 'ComfyUI 생성·편집 그래프와 Qwen·SQLite 큐를 연결하고 실제 GPU·CPU 시험을 제한적으로 수행한다.', '원본 저장·복구 워커·사용자 화면·회원·기록·상품·관리자·모니터링을 연결한다.', '보안 부정 시험과 중간 종료 시험을 완료하고 별도 승인된 배포 창에서만 운영 환경에 전환한다.'])
h2('23.2 권장 파일 책임')
table(['파일·모듈','책임','담당'],[
 ['lib/contracts, validate, crypto/*','DTO·시간·해시·JWT·사용자 권한·CSRF','영현 구현 / 하진 보안'],
 ['lib/generation-profile, workflow','프로필·프리셋·생성·편집 그래프','연웅'],['lib/moderation, moderation-service/*','단어 정책·모델·검토 큐·판정·이벤트','하진'],
 ['lib/credits, credits-engine, models/Credit*','견적·지갑·원장·CAS·PRO·반환','연웅'],['app/api/generate, lib/dispatch','요청 준비·예약·LB 제출·조회 계약','하진 통합 / 영현·연웅 연계'],
 ['lb/main.py, broker.py, queue_estimate.py','작업 영속화·슬롯·health·ETA','하진'],['lib/original-*, generation-recovery-*','파일·기록·결과 검증·워커·상태 복구','수홍 / 연웅 원장 협업'],
 ['app/*, components/*','화면·회원·첨부·복귀·팝업·갤러리','영현'],['monitoring, system-configs, docs','운영·backup·경보·배포·인계','수홍 / 하진 검토'],
], [2.8,3.4,1.9])
h2('23.3 함수 입력·출력 계약')
table(['함수','입력→출력','핵심 조건'],[
 ['validateGenerationInput','unknown JSON/form → ParsedRequest','DTO allowlist·UUID·문자수·Seed·enum·첨부 한도'],
 ['resolveEntitlement','userId, now → {isAdmin, proActive}','DB role·wallet 기간 확인. client role 금지'],
 ['quoteGenerationCredits','ValidatedSettings → CreditQuote','순수 정수 계산. DB·GPU·검열 I/O 없음'],
 ['prepareGeneration','userId, parsed, reference → StoredRequest','requestHash·Seed·retention 고정. conflict 탐지'],
 ['moderateText','text, policy, context → Decision','sexual 15 / 전수 Qwen / unavailable 거절'],
 ['reserveGenerationCredits','userId, operationId, quote → Reservation','고유 원장·CAS·부족·중복·재복구'],
 ['dispatchGeneration','StoredRequest, workflow, assets → jobId/pending','fence·LB 멱등키·submitting 불확실 처리'],
 ['verifyAndPersistDelivery','userId, request, result → Delivery','디코딩·hash·원본·접근권·기록 후 검증 시각'],
 ['commit/release/refundReservation','operationId, evidence → state','허용 상태·근거·일회성. 과거 스냅샷 보존'],
 ['recoverGenerationRequest','requestId, userId → summary','상태·원장·LB·파일 대조. missing 반환 금지'],
 ['change/revokeMembership','target, actor, action, opId, now → account','서버 시간·stale 조작·고유 지급·권한'],
 ['readOriginal / cleanExpired','owner+job+index / now → bytes / summary','경로·만료·소유자 / 파일과 DB 정리 분리'],
], [2.3,3,3.2])
h2('23.4 생성 요청 핵심 알고리즘')
story.append(para('GENERATE(user, body, file):\n  require authenticated user and valid Origin/CSRF\n  parsed = validateGenerationInput(body, file)\n  entitlement = resolveEntitlement(user.id, now)\n  selected = validate profile + steps + entitlement\n  reference = normalize image if present\n  stored = prepare immutable request snapshot\n  if stored hash differs: return 409\n  if delivered: replay owner-scoped original result\n  if terminal: return 409 REQUEST_CLOSED\n  if submitting/accepted/verifying: return pending status\n  decision = moderateText(parsed.prompt)\n  if unavailable: return 503, no reserve or LB POST\n  if blocked: return policy error, no reserve or LB POST\n  check storage capacity and concurrency admission\n  quote = server quote(snapshot)\n  reservation = reserve credits with operationId\n  fence exactly one dispatch transition\n  submit LB with owner-bound key + fingerprint\n  if accepted: attach jobId and return 202\n  if ambiguous: retain submitting and return 202 recovery\n  if confirmed pre-submit rejection: release once\n  completion runs independently in recovery worker', 'code'))
body('prepare 단계가 검열 전에 수행되어도 최종 차감·접수는 검열 뒤에 수행한다. 검열 실패로 남은 prepared 요청은 정해진 종결·정리 정책으로 처리하며 예약이 없는 요청을 환불 대상으로 만들지 않는다. 동시성 슬롯이 예약 이후에 검사되는 참고 구현은 실패 시 반환을 보장하여야 하며, 새 구현에서는 비용 예약 전 사전 제한과 예약 이후 원자적 확보를 함께 수행한다.')
h2('23.5 결과 완료 핵심 알고리즘')
story.append(para('FINISH(request, job evidence):\n  if job missing or submission ambiguous: preserve pending\n  if confirmed failed/cancelled: reverse reservation once\n  if done: validate bounded result descriptors\n  fetch only configured LB/GPU result locations\n  decode images, validate size and hashes\n  persist original files by atomic publication\n  register owner-scoped access and history\n  mark deliveryVerifiedAt using conditional update\n  commit reservation and mark delivered once\n  finalize statistics once by usageFinalizedAt fence\n  erase temporary recovery prompt where required\n  return safe Web image URLs + account view\n  if interrupted: repeat same phase from stored evidence', 'code'))
body('결과 bytes를 읽었다는 사실만으로 commit하지 않는다. 만료된 접근권·파일 게시 실패·DB 기록 실패 등의 중간 상태는 저장된 단계와 근거로 복구한다. 일반 오류 catch에서 무조건 release를 호출하는 패턴은 금지한다. 출력 자원이 만들어진 뒤 실패한 경우와 외부 제출 전 실패를 구분한다.')
h2('23.6 SQLite 최소 스키마 및 설정')
story.append(para('jobs(\n id TEXT PRIMARY KEY,\n prompt_json TEXT NOT NULL, asset_ids_json TEXT NOT NULL,\n priority INTEGER NOT NULL DEFAULT 0,\n state TEXT CHECK state IN [queued,running,done,failed,cancelled],\n assigned_node TEXT NULL, attempts INTEGER NOT NULL DEFAULT 0,\n result_json TEXT NULL, error TEXT NULL,\n created_at REAL NOT NULL, updated_at REAL NOT NULL,\n request_key TEXT UNIQUE NULL, request_fingerprint TEXT NULL\n)\nindexes: (state, priority DESC, created_at ASC), (state, updated_at)\nPRAGMA journal_mode=WAL; busy_timeout=5000;\natomic claim: transaction + conditional state=queued UPDATE', 'code'))
note('위 코드는 스키마의 자료형·제약 계약을 표현한 의사 구문이며 그대로 실행하는 SQL은 아니다. CREATE TABLE·CHECK·고유 partial 처리·마이그레이션을 해당 SQLite 버전에서 검증 가능한 실제 SQL로 작성한다. 성공/실패 결과의 기본 보존 24시간과 Web 원본 7/30일은 별도 수명이다.')
h2('23.7 신규 보안 API의 구체 계약')
body('목표 강화용 GET /api/auth/csrf는 requireUser 후 csrfToken·expiresAt을 no-store로 반환한다. 토큰은 최소 32바이트 난수 nonce, userId, sessionVersion, 현재 session의 SHA-256, 만료 10분을 canonical payload로 결합하고 전용 CSRF_SIGNING_SECRET의 HMAC-SHA256으로 서명한다. base64url(payload).base64url(signature) 형식을 사용한다. X-CSRF-Token을 검증할 때 signature·소유자·version·session hash·expiresAt·Origin을 모두 확인한다. 토큰은 메모리에만 보관하고 로그아웃·계정 변경 후 폐기한다.')
body('목표 강화용 POST /api/auth/reauth는 currentPassword·유효 CSRF·현재 session을 요구한다. 성공하면 별도 REAUTH_SIGNING_SECRET으로 userId·sessionVersion·session hash·scope=sensitive·expiresAt(10분)을 서명한 reauthToken을 반환한다. 민감 변경 API는 X-Reauth-Token과 CSRF를 함께 확인한다. 재인증은 최근 로그인 여부를 브라우저 timestamp로 판단하지 않는다. 로그인·복구·변경 모두 같은 비밀번호 정책과 rate limit을 적용한다.')
body('서명 토큰의 payload는 비밀이 아니므로 비밀번호·이메일·코드·키를 포함하지 않는다. HMAC 키는 최소 32바이트 난수이고 CSRF·재인증·메일 pepper·내부 토큰과 별도 발급한다. 세션 token을 바꾸면 기존 CSRF·재인증 토큰을 재발급한다. 이 두 endpoint는 기존 기능의 완료 주장과 분리된 신규 보안 구현 계약이다.')
h2('23.8 사용자·관리자 변경 DTO 보완')
table(['방법·경로','입력','조건·출력'],[
 ['PATCH /api/user/email','email + X-Reauth-Token + X-CSRF-Token','정규화·중복 검사 / 200 message·email'],
 ['PATCH /api/user/password','currentPassword, newPassword, newPasswordConfirm','현재 hash·동일 새 비밀번호 금지·version 증가·신규 session'],
 ['POST /api/user/delete','password + 재인증·CSRF','본인·현재 password / 관련 원본·접근권 처리·session 제거'],
 ['POST /api/admin/users/{id}/membership','action=activate/renew/rejoin/revoke, operationId UUID v4, reason 최대 200자','DB admin·재인증·CSRF / 관리자 대상 PRO 조작 409 / 멱등 결과'],
 ['GET /api/history','offset 비음수 안전 정수·상한 3000','본인 기록 최신순 / 30개 page / hasMore'],
 ['DELETE /api/history','ids 문자열 배열·제한 batch','모든 ID 검증·본인 조건·원본 및 접근권 정리'],
], [2.4,2.9,3.5])
h2('23.9 자료형·상태 오류의 결정 규칙')
body('unknown JSON은 zod 또는 동등한 런타임 schema로 검증한다. TypeScript type assertion만으로 검증을 대신하지 않는다. 생성 요청 unknown 필드는 400, 가격·권한·workflow 필드는 보안 감사 후 400으로 처리한다. multipart 숫자 문자열만 명시적으로 정수 변환하며 scientific notation·소수·overflow·빈 profile을 허용하지 않는다.')
body('이미지 조회 순번은 0 이상 실제 이미지 개수 미만 정수이다. 배열·중복 query·경로 인코딩을 모호하게 해석하지 않는다. 관리자 ID는 ObjectId 형식, operationId는 UUID v4, state·action은 enum을 검사한다. 실패 응답은 DB stack trace·키·내부 경로를 포함하지 않는다.')
body('공개 등록 username은 영문·숫자 4~20자, email은 trim·소문자 정규화 후 유효 형식·최대 100자, 신규 비밀번호는 요구 문자 및 최소 8자·bcrypt 72 UTF-8 byte 목표 한도를 적용한다. 약관·개인정보 동의는 true와 서버 현재 판본을 모두 요구하고 timestamp는 서버에서 기록한다. legacy email null 계정은 조회 호환과 이메일 보완 흐름을 유지한다.')

chapter(24, '문서 검증·참고자료 및 최종 확인')
h2('24.1 구현 완료 판정')
body('완료는 각 요구사항의 구현 파일·동작·시험 결과가 추적되고 보안·정합성·복구 게이트가 통과된 상태로 정의한다. AI가 코드를 작성하거나 빌드가 성공했다는 이유만으로 권한·파일·원장·GPU 연동 완료를 선언하지 않는다. mock 시험과 실제 장비 시험은 구분하며 실제 성능 숫자는 계측 증빙이 있어야 한다.')
table(['필수 확인','증빙','미충족 시 처리'],[
 ['역할·정책·계약','본 문서와 확정 이슈·API schema','해당 작업 착수 또는 통합 보류'],['코드·보안','타입·정적·부정 입력·권한·CSRF 시험','배포 중단·원인 수정'],
 ['크레딧·복구','CAS crash·동시성·반환·불확실 시험','신규 차감 제한·원장 보존'],['생성·검열','GPU 결과·10건 분류·조건별 벤치마크','품질·성능 주장 제한'],
 ['원본·backup','소유자·만료·용량·격리 복원·hash','보관·복구 완료 인정 금지'],['운영','release·BUILD_ID·health·경보·rollback·인계','접수 재개 보류'],
], [1.5,3.1,2.9])
h2('24.2 저장소 근거')
table(['자료','활용 내용'],[
 ['github.com/veritas1209/Fluction / 초기 734e0e2','기초 기능 기준 및 파일 구성'],['참고 릴리즈 dcb57de / 2026-09-22','목표 설계 확인용 저장소 판본. 현재 운영 상태 증명 아님'],
 ['CREDIT_OPERATIONS.md, lib/credits*.ts, models/Credit*.ts','가격·PRO·CAS·원장·반환 및 출시 범위'],
 ['lib/generation-profile.ts, lib/workflow.ts','프로필·Steps·해상도·생성·편집 그래프'],['lib/moderation.ts, moderation-service/*','분류 점수·전수 Qwen·검토 큐·CPU 서비스'],
 ['lb/main.py, broker.py, queue_estimate.py','내부 API·SQLite·멱등 접수·상태·ETA'],['docs/reliability-20260910.md, generation-recovery-worker.md','원본·모바일 복귀·불확실 작업·완료 워커'],
 ['lib/account-recovery.ts, crypto/jwt.ts, user/auth API','회원 입력·메일 복구·세션 version·API 계약'],['OPERATIONS.md, monitoring/POLICY.md','서비스·배포·backup·경보·보존 정책'],
], [3,4])
h2('24.3 공식 모델 자료')
body('FLUX.2-dev 공식 모델: https://huggingface.co/black-forest-labs/FLUX.2-dev. 모델 및 조건 확인에 사용하며 제품 서비스의 사용 허가와 생성 결과물 이용 조건은 구분한다.')
body('Turbo LoRA 공식 자료: https://huggingface.co/fal/FLUX.2-dev-Turbo. 8스텝·ComfyUI weights·기반 모델 의존성 확인에 사용한다. Diffusers의 별도 sigmas·guidance 예제를 ComfyUI 그래프에 무조건 중복 적용하지 않는다.')
body('Qwen3Guard 공식 모델: https://huggingface.co/Qwen/Qwen3Guard-Gen-0.6B 및 https://github.com/QwenLM/Qwen3Guard. 모델·tokenizer·분류 체계 참고에 사용하며 Safe·Controversial·Unsafe 중 최종 서비스 허용 기준은 본 프로젝트의 정책으로 고정한다.')
note('외부 자료 확인일은 2026. 10. 2.이다. 모델 파일·라이선스·프레임워크 호환성 변경은 설치 시점에 다시 확인한다. 외부 홍보상의 속도 배수·품질 평가는 본 장비의 실측 결과로 기재하지 않는다.')

target = OUT / 'FLUCTION_상세_구축개발_구현명세서_초안.pdf'
doc = Report(str(target), pagesize=A4, leftMargin=20*mm, rightMargin=20*mm,
             topMargin=22*mm, bottomMargin=22*mm, title='FLUCTION 상세 구축·개발 및 구현 명세서(안)',
             author='FLUCTION 프로젝트팀', pageCompression=1)
doc.multiBuild(story, onFirstPage=footer, onLaterPages=footer)
reader = PdfReader(str(target))
print('PDF:', target)
print('Pages:', len(reader.pages))
print('Characters:', sum(len(p.extract_text()) for p in reader.pages))
