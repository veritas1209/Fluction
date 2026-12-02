from pathlib import Path
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

ROOT = Path(__file__).resolve().parent
OUT = ROOT / 'output' / 'pdf'
OUT.mkdir(parents=True, exist_ok=True)
pdfmetrics.registerFont(TTFont('Malgun', r'C:\Windows\Fonts\malgun.ttf'))
pdfmetrics.registerFont(TTFont('MalgunBold', r'C:\Windows\Fonts\malgunbd.ttf'))
pdfmetrics.registerFontFamily('Malgun', normal='Malgun', bold='MalgunBold')
INK = colors.HexColor('#202020')
LINE = colors.HexColor('#858585')
GRAY = colors.HexColor('#eeeeee')
W = A4[0] - 40 * mm

styles = {
    'title': ParagraphStyle('title', fontName='MalgunBold', fontSize=18, leading=27, alignment=TA_CENTER, textColor=INK),
    'sub': ParagraphStyle('sub', fontName='Malgun', fontSize=10, leading=16, alignment=TA_CENTER, textColor=INK),
    'head': ParagraphStyle('head', fontName='MalgunBold', fontSize=11.5, leading=18, spaceBefore=12, spaceAfter=6, textColor=INK),
    'body': ParagraphStyle('body', fontName='Malgun', fontSize=9.7, leading=15.5, wordWrap='CJK', spaceAfter=4, textColor=INK),
    'cell': ParagraphStyle('cell', fontName='Malgun', fontSize=9.3, leading=14, wordWrap='CJK', textColor=INK),
    'center': ParagraphStyle('center', fontName='Malgun', fontSize=9.3, leading=14, wordWrap='CJK', alignment=TA_CENTER, textColor=INK),
    'th': ParagraphStyle('th', fontName='MalgunBold', fontSize=9.5, leading=15, wordWrap='CJK', alignment=TA_CENTER, textColor=INK),
    'note': ParagraphStyle('note', fontName='Malgun', fontSize=8.6, leading=13.5, wordWrap='CJK', textColor=colors.HexColor('#555555'), spaceBefore=6),
}

def p(text, style='body'):
    return Paragraph(text, styles[style])

def table(rows, widths, header=True, centered=()):
    cells = []
    for ri, row in enumerate(rows):
        cells.append([p(t, 'th' if header and ri == 0 else ('center' if ci in centered else 'cell')) for ci, t in enumerate(row)])
    t = Table(cells, colWidths=widths, hAlign='LEFT', repeatRows=1 if header else 0)
    ts = [('GRID', (0, 0), (-1, -1), 0.45, LINE), ('VALIGN', (0, 0), (-1, -1), 'TOP'),
          ('LEFTPADDING', (0, 0), (-1, -1), 8), ('RIGHTPADDING', (0, 0), (-1, -1), 8),
          ('TOPPADDING', (0, 0), (-1, -1), 6), ('BOTTOMPADDING', (0, 0), (-1, -1), 6)]
    if header:
        ts += [('BACKGROUND', (0, 0), (-1, 0), GRAY), ('VALIGN', (0, 0), (-1, 0), 'MIDDLE')]
    else:
        ts += [('BACKGROUND', (0, 0), (0, -1), GRAY), ('BACKGROUND', (2, 0), (2, -1), GRAY)]
    t.setStyle(TableStyle(ts))
    return t

def footer(c, doc):
    c.saveState()
    c.setStrokeColor(colors.HexColor('#bbbbbb'))
    c.setLineWidth(0.4)
    c.line(20 * mm, 16 * mm, A4[0] - 20 * mm, 16 * mm)
    c.setFont('Malgun', 8)
    c.setFillColor(colors.HexColor('#666666'))
    c.drawString(20 * mm, 11 * mm, 'FLUCTION | 역할 분담 및 개발 일정 계획(안)')
    c.drawRightString(A4[0] - 20 * mm, 11 * mm, f'{doc.page} / 2')
    c.restoreState()

story = [p('팀원 역할 분담 및 개발 일정 계획(안)', 'title'), Spacer(1, 3 * mm),
         p('프라이빗 클라우드 기반 AI 이미지 생성 서비스 FLUCTION', 'sub'), Spacer(1, 8 * mm)]
story.append(table([
    ['교과목', '프라이빗 클라우드 구축 운영', '참여 인원', '4명'],
    ['개발 기간', '착수 후 8주(가안)', '문서 구분', '후속 개발계획 초안'],
], [23 * mm, 78 * mm, 25 * mm, W - 126 * mm], header=False, centered=(0, 2, 3)))
story.append(p('1. 추진 목적 및 계획 수립 기준', 'head'))
story.append(p('기존 프라이빗 클라우드의 기초 이미지 생성 기능을 바탕으로, 로컬 AI 기반 프롬프트 검열과 사용자 편의 기능을 보완하고 운영 안정성을 높인다. 팀원별 담당 영역을 구분하되, 연동 및 최종 검증은 공동으로 수행한다.'))
story.append(p('계획 수립 기준은 초기 저장소 사양 및 기본 UI 개편 단계이다. 본 문서는 해당 단계에서의 후속 개발계획이며, 담당 업무와 일정은 팀 협의 후 확정한다.', 'note'))
story.append(table([
    ['구분', '착수 기준 및 후속 개발 범위'],
    ['기초 기능', '이미지 생성, 회원 기능, 생성 기록 등 기본 기능과 UI 시안을 개발 출발점으로 활용한다.'],
    ['우선 보완', '검열 체계의 신뢰성 확보, 생성 품질 및 처리시간 개선, 대기·오류 처리와 모바일 사용성 보완을 추진한다.'],
    ['운영 보완', '사용량 관리, 원본 이미지 보관, 작업 복구, 백업 및 모니터링을 단계적으로 검증한다.'],
], [25 * mm, W - 25 * mm], centered=(0,)))
story.append(p('2. 팀원별 역할 분담', 'head'))
story.append(table([
    ['팀원', '담당 분야', '세부 담당 업무', '주요 산출물'],
    ['김하진', '총괄 및<br/>시스템 통합', '요구사항·일정 관리, OpenStack 배포 환경 점검, 웹·AI·DB 연동 및 요청 처리 흐름 설계, 통합 배포', '요구사항 정의서<br/>구성도·연동 명세<br/>통합 배포 기록'],
    ['임수홍', 'AI 생성 및<br/>검열 기능', 'ComfyUI 생성 흐름 개선, 로컬 AI 검열 모델 구성과 판정 정책 수립, 생성 품질·처리시간 비교 시험', '생성 워크플로우<br/>검열 서비스<br/>벤치마크 결과표'],
    ['김영현', '웹 기능 및<br/>사용자 화면', '생성·회원·기록 화면, 이미지 첨부·편집 UI 및 API 연동, 크레딧 안내, 모바일 대기·복귀 화면 보완', '화면 설계 및 구현<br/>웹 API 연동<br/>사용자 시나리오'],
    ['이연웅', '데이터 운영 및<br/>품질 검증', '기록·크레딧 저장 및 API 구현, 원본 보관·백업·복구, 로그·모니터링, 통합 시험과 운영 문서 정리', '데이터·API 명세<br/>저장·복구 점검표<br/>시험 결과·운영 매뉴얼'],
], [18 * mm, 31 * mm, 79 * mm, W - 128 * mm], centered=(0, 1)))
story.append(p('※ 각 담당자는 해당 영역의 구현·시험·문서화를 주관하며, 다른 팀원 1명 이상이 검토한다. 웹 화면은 김영현, 데이터 API는 이연웅, AI 서비스는 임수홍이 담당하고 김하진이 연동을 조정한다.', 'note'))

story += [PageBreak(), p('3. 주차별 개발 일정', 'head'),
          p('착수 후 8주를 가정한다. 1~2주차 분석·설계 후 담당별 구현을 병행한다. API 명세 확정 후 기능을 연동하고, 생성·검열 통합을 확인한 뒤 사용자 기능과 운영 안정화로 확장한다.')]
story.append(table([
    ['기간', '주요 추진 내용', '주관 담당', '완료 기준 및 산출물'],
    ['1주차', '초기 코드·서버 환경 분석, 요구사항 및 우선순위 정리, 역할 확정', '김하진<br/>전원 참여', '기초 기능 점검표<br/>요구사항·역할 확정안'],
    ['2주차', '서버·DB·API 연동 설계, 화면 설계, 로컬 검열 모델 사전 검토', '김하진·임수홍<br/>김영현·이연웅', '구성도·API 명세<br/>화면 설계·검열 기준'],
    ['3주차', '생성 워크플로우 개선, 검열 서비스 구성, 생성 요청·판정 흐름 구현', '임수홍·김하진', '생성·검열 1차 시제품<br/>프롬프트 10건 시험'],
    ['4주차', '검열 연동, 생성 대기·오류 안내, 모바일 UI 보완, 기본 통합 시험', '김영현·임수홍<br/>김하진', '통합 시제품<br/>차단·허용 및 오류 시험'],
    ['5주차', '이미지 첨부·편집, 생성 기록, 크레딧 저장·산정 및 화면 안내 구현', '김영현·이연웅<br/>임수홍', '사용자 기능 시험<br/>비용 산정·반환 검증'],
    ['6주차', '원본 보관, 작업 상태 복구, 백업·로그·모니터링 보완', '이연웅·김하진<br/>김영현', '보관·복구 기능<br/>백업·복원 점검 결과'],
    ['7주차', '동시 요청, 생성 품질·속도, 모바일 복귀, 보안 및 장애 시나리오 시험', '이연웅<br/>전원 참여', '통합 시험 결과서<br/>결함 목록 및 수정 기록'],
    ['8주차', '최종 수정, 운영 환경 반영, 사용자 검증, 보고서·발표 및 시연 준비', '김하진<br/>전원 참여', '최종 배포본<br/>운영 매뉴얼·결과 보고서'],
], [18 * mm, 77 * mm, 33 * mm, W - 128 * mm], centered=(0, 2)))
story.append(p('4. 협업 및 단계별 점검', 'head'))
story.append(p('가. 주 1회 완료 항목·결함·다음 작업을 공유한다. GitHub 이슈와 변경 이력에 담당자·검토자·시험 결과를 남기고, 비밀번호·인증키는 저장소에서 제외한다.'))
story.append(p('나. 2주차 설계 승인, 4주차 생성·검열 통합 확인, 7주차 주요 결함 조치, 8주차 최종 배포를 단계별 완료 기준으로 삼는다. 서버 변경 전 백업 및 변경 후 기능 점검을 실시한다.'))
story.append(p('다. GPU 증설과 실제 결제 연동은 본 일정의 필수 범위에서 제외한다. 기존 장비 안에서 품질·속도 개선을 우선하며, 크레딧은 산정·차감·기술적 실패 시 반환을 중심으로 검증한다.'))
story.append(p('5. 최종 산출물 및 검증 기준', 'head'))
story.append(p('통합 서비스, 소스·설정 이력, 벤치마크 결과, 백업·복구 기록, 운영 매뉴얼과 결과 보고서를 제출한다. 검열은 정상·위반·경계 사례를 포함한 프롬프트 10건의 판정과 응답시간을 기록하고, 생성 품질·소요시간은 동일 조건에서 비교한다. 기술적 실패·중복 요청의 크레딧 처리, 모바일 복귀 후 상태 복구, 원본 조회·보관 만료, 백업 복원을 필수 시험 항목으로 한다.'))
story.append(p('※ 실제 착수일·제출일과 팀원별 역량을 확인한 뒤 주차를 달력 일정으로 전환한다. 장비 제약이나 통합 시험 결과에 따라 세부 작업 순서는 조정할 수 있다.', 'note'))

target = OUT / 'FLUCTION_역할분담_개발일정_초안.pdf'
doc = SimpleDocTemplate(str(target), pagesize=A4, rightMargin=20 * mm, leftMargin=20 * mm,
    topMargin=18 * mm, bottomMargin=22 * mm, title='FLUCTION 팀원 역할 분담 및 개발 일정 계획(안)',
    author='FLUCTION', pageCompression=1)
doc.build(story, onFirstPage=footer, onLaterPages=footer)
print(target)
