"""Blank 근무자 서류 확인 forms as HWPX (한글 2014+), for when the system cannot be used.

Same layout as the printed sheet from the 연도별 근무자 명단 screen's [명단 인쇄]
(src/lib/staff-year-roster.ts documentsPaperMarkup): 기관명 머리, 제목, 확인일·확인자,
8열 표(연번·성명·직종·재직여부·자격증·건강검진·범죄조회·근로계약서), 요약 줄, 기재 요령.
Two files, one per 용지 방향 chosen on the screen:
  public/templates/staff-year-documents-form.hwpx           A4 가로, 16줄
  public/templates/staff-year-documents-form-portrait.hwpx  A4 세로, 24줄 (same columns, narrower)
The older 평가 공문 form stays in scripts/generate-staff-year-roster-hwpx.py.

    uv run --python 3.12 --with python-hwpx python scripts/generate-staff-year-documents-hwpx.py
    (or: pip install python-hwpx; Python 3.10+)

Checks each file with the library's validator and a reopen.
"""
from pathlib import Path

from hwpx import HwpxDocument

TEMPLATES = Path(__file__).resolve().parent.parent / 'public' / 'templates'
CENTER = '미소 노인재가복지센터'
FONT = '맑은 고딕'
# Same colors as the printed sheet (src/styles.css :root).
ACCENT, ACCENT_SOFT, TEXT, MUTED = '#6F5A9F', '#F3EDF9', '#45394E', '#78717F'
MM = 283.465  # HWPUNIT per mm
HEADERS = ['연번', '성명', '직종', '재직여부', '자격증', '건강검진', '범죄조회', '근로계약서']
NOTES = [
    '※ 재직여부: 그해 12월 31일까지 근무하면 "재직중", 그해 입사해 그해 안에 근무가 끝났으면 "입사", 그 전에 입사해 해 중간에 끝났으면 "재직중". 해당하는 쪽에 동그라미.',
    '※ 직종: 요양보호사는 "요양보호사 1급"으로 쓴다. 정렬은 시설장 → 사회복지사 → 사무원 → 요양보호사 → 그 밖의 직종.',
    '※ 기준을 채우면 ✓, 모자라면 무엇이 빠졌는지 적는다(예: 1/3, 노인학대 없음). 자격증 1장 이상 · 건강검진 1~4장 · 범죄조회 범죄경력·장애인학대·노인학대 각 1장 · 근로계약서 3장.',
    '※ 드라이브: 직원 폴더/공통/(자격증), 직원 폴더/그해 연도/(건강검진·근로계약서·범죄조회). 건강검진·근로계약서·범죄조회는 그해 연도 폴더의 것만 인정한다.',
]


def build(portrait):
    out = TEMPLATES / ('staff-year-documents-form-portrait.hwpx' if portrait else 'staff-year-documents-form.hwpx')
    body_width = round(((210 if portrait else 297) - 28) * MM)
    rows = 24 if portrait else 16
    size = 8.5 if portrait else 9.5

    doc = HwpxDocument.new()
    if portrait:
        doc.page.set_size(width=round(210 * MM), height=round(297 * MM))
    else:  # HWPX keeps A4's portrait size and turns it (same as generate-recipient-year-status-hwpx.py)
        doc.page.set_size(width=round(210 * MM), height=round(297 * MM), orientation='LANDSCAPE')
    doc.page.set_margins(left=round(14 * MM), right=round(14 * MM), top=round(12 * MM), bottom=round(10 * MM), header=0, footer=round(5 * MM))

    def line(text='', *, size=10, bold=False, color='#111111', align='CENTER', after=0.0):
        para = doc.add_paragraph('', inherit_style=False)
        if text:
            para.add_run(text, bold=bold, size=size, color=color, font=FONT)
        para.alignment = align
        para.spacing_after_pt = after
        return para

    def put(table, row, col, text, *, bold=False, size=size, align='CENTER', color='#111111'):
        cell = table.cell(row, col)
        para = cell.paragraphs[0]
        para.clear_text()
        if text:
            para.add_run(text, bold=bold, size=size, color=color, font=FONT)
        para.alignment = align
        cell.vertical_alignment = 'CENTER'

    # 기관명 머리와 보라색 이중선(1칸 표의 아래 테두리).
    line(CENTER, size=14, bold=True, color=TEXT, after=1)
    rule = doc.add_table(1, 1, width=body_width, treat_as_char=True)
    rule.set_borders(line_type='NONE')
    rule.set_borders(sides=['bottom'], line_type='DOUBLE_SLIM', border_width_mm=0.7, color=ACCENT)
    rule.set_row_height(0, round(1 * MM))

    line('', after=1)
    line('        년 근무자 서류 확인', size=17 if portrait else 18, bold=True, color=TEXT, after=3)
    line('확인일        년      월      일   ·   확인자                    ', size=9, color=MUTED, align='RIGHT', after=3)

    # 서류 확인 표: 머리줄 + 빈 줄 + 요약.
    roster = doc.add_table(rows + 2, len(HEADERS), width=body_width, treat_as_char=False, page_split='CELL')
    roster.set_column_widths([6, 12, 15, 11, 11, 11, 19, 15] if portrait else [5, 12, 14, 10, 12, 12, 20, 15])
    roster.set_borders(color='#6B6274', border_width_mm=0.12)
    roster.set_borders('A1:H1', sides=['bottom'], inner=False, color=ACCENT, border_width_mm=0.4)
    roster.set_header_rows(1)
    for col, label in enumerate(HEADERS):
        put(roster, 0, col, label, bold=True, color=TEXT)
        roster.set_cell_shading(0, col, ACCENT_SOFT)
    roster.set_row_height(0, round(7.5 * MM))
    for row in range(1, rows + 1):
        roster.set_row_height(row, round(7 * MM))
        put(roster, row, 0, str(row))
        put(roster, row, 3, '재직중 · 입사', size=7.5 if portrait else 8, color=MUTED)
    summary = rows + 1
    roster.set_row_height(summary, round(7.5 * MM))
    roster.merge_cells(summary, 0, summary, 7)
    put(roster, summary, 0, '재직중        명   ·   입사        명   ·   서류 완비        /        명', bold=True, color=TEXT, align='LEFT')
    roster.set_cell_shading(summary, 0, ACCENT_SOFT)

    # 기재 요령: 시스템과 같은 규칙.
    line('', after=2)
    for text in NOTES:
        line(text, size=7 if portrait else 7.5, color=MUTED, align='LEFT')

    out.parent.mkdir(parents=True, exist_ok=True)
    report = doc.validate()
    issues = [issue for issue in getattr(report, 'issues', []) if getattr(issue, 'severity', 'error') == 'error']
    if issues:
        raise SystemExit(f'HWPX validation failed ({out.name}): {issues}')
    saved = doc.save(out)
    out.chmod(0o644)  # the library writes 0600; the file is served as a public asset
    print(out)
    print('editor-open safety:', getattr(saved, 'editor_open_safety', None))


for portrait in (False, True):
    build(portrait)
