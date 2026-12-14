"""Blank 월별 수급자 현황 form as HWPX (한글 2014+), for when the system cannot be used.

Same layout as the printed 월별 sheet from the 수급자 현황 screen (monthPaperMarkup in
src/lib/recipient-year-status.ts): A4 가로, 기관명 머리, 제목, 기준 표, 한 달 수급자 표(인정번호·감경구분·
서비스 구분·계약 기간·매칭 ○/△·라운딩), 맺음말, 발신 명의와 직인 자리. 요양보호사 이름은 적지 않는다.

    uv run --python 3.12 --with python-hwpx python scripts/generate-recipient-month-status-hwpx.py

Writes public/templates/recipient-month-status-form.hwpx and checks it with the library's validator.
"""
from pathlib import Path

from hwpx import HwpxDocument

OUT = Path(__file__).resolve().parent.parent / 'public' / 'templates' / 'recipient-month-status-form.hwpx'
CENTER = '미소 노인재가복지센터'
FONT = '맑은 고딕'
ACCENT, ACCENT_SOFT, TEXT, LINE, MUTED = '#6F5A9F', '#F3EDF9', '#45394E', '#D8C8E8', '#78717F'
MM = 283.465  # HWPUNIT per mm
BODY_WIDTH = round((297 - 24) * MM)
ROWS = 12

doc = HwpxDocument.new()
doc.page.set_size(width=round(210 * MM), height=round(297 * MM), orientation='LANDSCAPE')  # HWPX keeps A4's portrait size and turns it
doc.page.set_margins(left=round(12 * MM), right=round(12 * MM), top=round(10 * MM), bottom=round(8 * MM), header=0, footer=round(4 * MM))


def line(text='', *, size=10, bold=False, color='#111111', align='CENTER', after=0.0):
    para = doc.add_paragraph('', inherit_style=False)
    if text:
        para.add_run(text, bold=bold, size=size, color=color, font=FONT)
    para.alignment = align
    para.spacing_after_pt = after
    return para


def put(table, row, col, text, *, bold=False, size=9, align='CENTER', color='#111111'):
    cell = table.cell(row, col)
    para = cell.paragraphs[0]
    para.clear_text()
    if text:
        para.add_run(text, bold=bold, size=size, color=color, font=FONT)
    para.alignment = align
    cell.vertical_alignment = 'CENTER'


line(CENTER, size=15, bold=True, color=TEXT)
line('주소:                                                         전화:', size=8, color=MUTED, after=1)
rule = doc.add_table(1, 1, width=BODY_WIDTH, treat_as_char=True)
rule.set_borders(line_type='NONE')
rule.set_borders(sides=['bottom'], line_type='DOUBLE_SLIM', border_width_mm=0.7, color=ACCENT)
rule.set_row_height(0, round(1 * MM))

line('        년        월 수급자 현황', size=18, bold=True, color=TEXT, after=6)

basis = doc.add_table(3, 4, width=BODY_WIDTH, treat_as_char=True)
basis.set_column_widths([11, 45, 11, 33])
basis.set_borders(color=LINE, border_width_mm=0.12)
for row in range(3):
    basis.set_row_height(row, round(6.3 * MM))
for row, col, label in [(0, 0, '기준 월'), (0, 2, '수급자'), (1, 0, '대상'), (1, 2, '라운딩'), (2, 0, '표시')]:
    put(basis, row, col, label, bold=True, color=TEXT, align='LEFT')
    basis.set_cell_shading(row, col, ACCENT_SOFT)
basis.merge_cells(2, 1, 2, 3)
put(basis, 0, 1, '        년        월', align='LEFT')
put(basis, 0, 3, '명 (매칭        · 미매칭        )', align='RIGHT')
put(basis, 1, 1, '서비스 관리에서 ‘이 달의 수급자’로 선정된 수급자', align='LEFT')
put(basis, 1, 3, '방문완료          /          명', align='RIGHT')
put(basis, 2, 1, '매칭 ○ 요양보호사 연결 · △ 미연결(요양보호사 이름은 적지 않음) · 계약 기간은 이용계약 시작~만료', align='LEFT')

headers = ['연번', '성명', '생년월일', '등급', '인정번호', '감경구분', '서비스 구분', '계약 기간', '매칭', '라운딩', '방문일', '담당자']
cols = len(headers)
grid = doc.add_table(ROWS + 2, cols, width=BODY_WIDTH, treat_as_char=False, page_split='CELL')
grid.set_column_widths([3.5, 7.5, 8, 5.5, 10, 7, 5.5, 13, 5, 7, 7, 7])
grid.set_borders(color='#6B6274', border_width_mm=0.12)
grid.set_header_rows(1)
for col, label in enumerate(headers):
    put(grid, 0, col, label, bold=True, color=TEXT, size=8.5)
    grid.set_cell_shading(0, col, ACCENT_SOFT)
grid.set_row_height(0, round(7 * MM))
for row in range(1, ROWS + 1):
    grid.set_row_height(row, round(6.3 * MM))
    put(grid, row, 0, str(row))
total = ROWS + 1
grid.set_row_height(total, round(6.3 * MM))
grid.merge_cells(total, 0, total, 7)
put(grid, total, 0, '계          명', bold=True, color=TEXT)
grid.merge_cells(total, 9, total, 11)
put(grid, total, 8, '   /', bold=True, color=TEXT)
put(grid, total, 9, '방문완료          명', bold=True, color=TEXT)
for col in (0, 8, 9):
    grid.set_cell_shading(total, col, ACCENT_SOFT)

line('※ 라운딩: 미계획 · 일정조율 · 서류작업 · 방문완료 중 하나를 적는다. 요양보호사 이름은 적지 않는다.', size=7.5, color=MUTED, align='LEFT')
line('위와 같이        년        월 수급자 현황을 제출합니다.', size=11, after=4)
line('            년        월        일', size=11, after=6)
line(f'{CENTER}장                    (직인)', size=14, bold=True, color=TEXT)

OUT.parent.mkdir(parents=True, exist_ok=True)
report = doc.validate()
issues = [issue for issue in getattr(report, 'issues', []) if getattr(issue, 'severity', 'error') == 'error']
if issues:
    raise SystemExit(f'HWPX validation failed: {issues}')
saved = doc.save(OUT)
OUT.chmod(0o644)  # the library writes 0600; the file is served as a public asset
print(OUT)
print('editor-open safety:', getattr(saved, 'editor_open_safety', None))
