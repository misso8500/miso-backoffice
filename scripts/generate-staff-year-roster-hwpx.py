"""Blank 연도별 근무자 명단 form as HWPX (한글 2014+), for when the system cannot be used.

Same layout as the printed sheet from the 연도별 근무자 명단 screen (src/lib/staff-year-roster.ts):
기관명 머리, 제목, 기준 표, 명단, 맺음말, 발신 명의와 직인 자리. Also lists the fill-in rules
(포함 기준, 정렬, 직종 변경) so a hand-filled form matches the system's.

    uv run --python 3.12 --with python-hwpx python scripts/generate-staff-year-roster-hwpx.py
    (or: pip install python-hwpx; Python 3.10+)

Writes public/templates/staff-year-roster-form.hwpx and checks it with the library's validator.
"""
from pathlib import Path

from hwpx import HwpxDocument

OUT = Path(__file__).resolve().parent.parent / 'public' / 'templates' / 'staff-year-roster-form.hwpx'
CENTER = '미소 노인재가복지센터'
FONT = '맑은 고딕'
# Same colors as the printed sheet (src/styles.css :root).
ACCENT, ACCENT_SOFT, TEXT, LINE, MUTED = '#6F5A9F', '#F3EDF9', '#45394E', '#D8C8E8', '#78717F'
MM = 283.465  # HWPUNIT per mm
BODY_WIDTH = round((210 - 28) * MM)
ROWS = 14

doc = HwpxDocument.new()
doc.page.set_size(width=round(210 * MM), height=round(297 * MM))
doc.page.set_margins(left=round(14 * MM), right=round(14 * MM), top=round(14 * MM), bottom=round(12 * MM), header=0, footer=round(6 * MM))


def line(text='', *, size=10, bold=False, color='#111111', align='CENTER', after=0.0):
    para = doc.add_paragraph('', inherit_style=False)
    if text:
        para.add_run(text, bold=bold, size=size, color=color, font=FONT)
    para.alignment = align
    para.spacing_after_pt = after
    return para


def put(table, row, col, text, *, bold=False, size=9.5, align='CENTER', color='#111111'):
    cell = table.cell(row, col)
    para = cell.paragraphs[0]
    para.clear_text()
    if text:
        para.add_run(text, bold=bold, size=size, color=color, font=FONT)
    para.alignment = align
    cell.vertical_alignment = 'CENTER'


# 기관명 머리와 보라색 이중선(1칸 표의 아래 테두리).
line(CENTER, size=16, bold=True, color=TEXT)
line('주소:                                                         전화:', size=8.5, color=MUTED, after=2)
rule = doc.add_table(1, 1, width=BODY_WIDTH, treat_as_char=True)
rule.set_borders(line_type='NONE')
rule.set_borders(sides=['bottom'], line_type='DOUBLE_SLIM', border_width_mm=0.7, color=ACCENT)
rule.set_row_height(0, round(1 * MM))

line('', after=2)
line('        년도 근무자 명단', size=20, bold=True, color=TEXT, after=8)

# 기준 표.
basis = doc.add_table(3, 4, width=BODY_WIDTH, treat_as_char=True)
basis.set_column_widths([16, 46, 14, 24])
basis.set_borders(color=LINE, border_width_mm=0.12)
for row in range(3):
    basis.set_row_height(row, round(7.5 * MM))
basis.merge_cells(1, 1, 1, 3)
basis.merge_cells(2, 1, 2, 3)
for row, label in enumerate(['기준 기간', '포함 기준', '직종별 인원']):
    put(basis, row, 0, label, bold=True, color=TEXT, align='LEFT')
    basis.set_cell_shading(row, 0, ACCENT_SOFT)
put(basis, 0, 1, '         .  1.  1.  ~          . 12. 31.', align='LEFT')
put(basis, 0, 2, '총 인원', bold=True, color=TEXT, align='LEFT')
basis.set_cell_shading(0, 2, ACCENT_SOFT)
put(basis, 0, 3, '명', align='RIGHT')
put(basis, 1, 1, '기준 기간 중 하루 이상 재직한 직원(입사일·퇴사일 기준)', align='LEFT')
put(basis, 2, 1, '시설장     명, 사회복지사     명, 사무원     명, 요양보호사     명, 그 밖의 직종     명', align='LEFT')

line('', after=4)

# 명단: 머리줄 + 빈 줄 + 계.
headers = ['연번', '성명', '생년월일', '직종', '입사일', '퇴사일', '그해 근무 기간', '개월', '비고']
roster = doc.add_table(ROWS + 2, len(headers), width=BODY_WIDTH, treat_as_char=False, page_split='CELL')
roster.set_column_widths([6, 11, 12, 12, 12, 12, 13, 7, 15])
roster.set_borders(color='#6B6274', border_width_mm=0.12)
roster.set_borders('A1:I1', sides=['bottom'], inner=False, color=ACCENT, border_width_mm=0.4)
roster.set_header_rows(1)
for col, label in enumerate(headers):
    put(roster, 0, col, label, bold=True, color=TEXT)
    roster.set_cell_shading(0, col, ACCENT_SOFT)
roster.set_row_height(0, round(8 * MM))
for row in range(1, ROWS + 1):
    roster.set_row_height(row, round(8 * MM))
    put(roster, row, 0, str(row))
total = ROWS + 1
roster.set_row_height(total, round(8 * MM))
roster.merge_cells(total, 0, total, 6)
put(roster, total, 0, '계', bold=True, color=TEXT)
put(roster, total, 7, '명', bold=True, color=TEXT, align='RIGHT')
for col in (0, 7, 8):
    roster.set_cell_shading(total, col, ACCENT_SOFT)

# 기재 요령: 시스템과 같은 규칙.
line('', after=2)
for text in [
    '※ 정렬: 시설장 → 사회복지사 → 사무원 → 요양보호사 → 그 밖의 직종. 같은 직종 안에서는 입사일이 빠른 순.',
    '※ 직종은 그해 마지막 직종. 해 중간에 바뀌면 한 줄로 쓰고 비고에 "07.01 사무원→사회복지사"처럼 적는다.',
    '※ 퇴사일이 없으면 "재직 중". 그해 근무 기간은 입사일과 1.1. 중 늦은 날 ~ 퇴사일과 12.31. 중 이른 날.',
]:
    line(text, size=8, color=MUTED, align='LEFT')

line('', after=2)
line('위와 같이        년도 근무자 명단을 제출합니다.', size=12, after=10)
line("            년        월        일", size=12, after=14)
line(f'{CENTER}장                    (직인)', size=15, bold=True, color=TEXT)

OUT.parent.mkdir(parents=True, exist_ok=True)
report = doc.validate()
issues = [issue for issue in getattr(report, 'issues', []) if getattr(issue, 'severity', 'error') == 'error']
if issues:
    raise SystemExit(f'HWPX validation failed: {issues}')
saved = doc.save(OUT)
OUT.chmod(0o644)  # the library writes 0600; the file is served as a public asset
print(OUT)
print('editor-open safety:', getattr(saved, 'editor_open_safety', None))
