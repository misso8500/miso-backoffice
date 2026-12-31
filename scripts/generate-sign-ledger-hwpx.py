"""확인대장(수급자·보호자 서명) HWPX (한글 2014+), A4 세로.

Same layout as the printed sheet from the 확인대장 screen (src/lib/sign-ledger.ts ledgerPaperMarkup), which
follows the 수급자 현황 sheet: 기관명 머리, 보라 이중선, 제목, 기준 표(확인 내용·확인 기간·담당자),
서명 표(연번·일자·항목·수급자·확인자·관계·서명), 맺음말, 날짜, 센터장(직인).
Two files:
  public/templates/sign-ledger-form.hwpx  빈 서식 (손으로 쓰기, 18줄)
  public/templates/sign-ledger-fill.hwpx  채우기용 (자리표시 {{...}}, 18줄). The browser (src/lib/sign-ledger-hwpx.ts)
                                          replaces the marks and repeats the last body row for more than 18 lines.

    uv run --python 3.12 --with python-hwpx python scripts/generate-sign-ledger-hwpx.py

Checks each file with the library's validator.
"""
from pathlib import Path

from hwpx import HwpxDocument

TEMPLATES = Path(__file__).resolve().parent.parent / 'public' / 'templates'
CENTER = '미소 노인재가복지센터'
FONT = '맑은 고딕'
ACCENT, ACCENT_SOFT, TEXT, LINE, MUTED = '#6F5A9F', '#F3EDF9', '#45394E', '#D8C8E8', '#78717F'
MM = 283.465  # HWPUNIT per mm
BODY_WIDTH = round((210 - 24) * MM)
ROWS = 18
HEADERS = ['연번', '일자', '항목', '수급자', '확인자', '관계', '서명']
FIELDS = ['DATE', 'ITEM', 'RECIPIENT', 'SIGNER', 'RELATION']


def build(fill):
    out = TEMPLATES / ('sign-ledger-fill.hwpx' if fill else 'sign-ledger-form.hwpx')
    mark = (lambda name: '{{' + name + '}}') if fill else (lambda name: '')
    doc = HwpxDocument.new()
    doc.page.set_size(width=round(210 * MM), height=round(297 * MM))
    doc.page.set_margins(left=round(12 * MM), right=round(12 * MM), top=round(12 * MM), bottom=round(10 * MM), header=0, footer=round(4 * MM))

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

    line(mark('CENTER') if fill else CENTER, size=15, bold=True, color=TEXT)
    line(mark('ADDRESS') if fill else '주소:                                                  전화:', size=8, color=MUTED, after=1)
    rule = doc.add_table(1, 1, width=BODY_WIDTH, treat_as_char=True)
    rule.set_borders(line_type='NONE')
    rule.set_borders(sides=['bottom'], line_type='DOUBLE_SLIM', border_width_mm=0.7, color=ACCENT)
    rule.set_row_height(0, round(1 * MM))

    line(mark('TITLE') if fill else '확  인  대  장', size=17, bold=True, color=TEXT, after=6)

    basis = doc.add_table(2, 4, width=BODY_WIDTH, treat_as_char=True)
    basis.set_column_widths([15, 40, 13, 32])
    basis.set_borders(color=LINE, border_width_mm=0.12)
    basis.set_row_height(0, round(12 * MM))
    basis.set_row_height(1, round(6.5 * MM))
    for row, col, label in [(0, 0, '확인 내용'), (1, 0, '확인 기간'), (1, 2, '담당자')]:
        put(basis, row, col, label, bold=True, color=TEXT, align='LEFT')
        basis.set_cell_shading(row, col, ACCENT_SOFT)
    basis.merge_cells(0, 1, 0, 3)
    put(basis, 0, 1, mark('CONTENT'), align='LEFT')
    put(basis, 1, 1, mark('PERIOD') if fill else '        .      .      . ~        .      .      .', align='LEFT')
    put(basis, 1, 3, mark('MANAGER'), align='LEFT')

    grid = doc.add_table(ROWS + 1, len(HEADERS), width=BODY_WIDTH, treat_as_char=False, page_split='CELL')
    grid.set_column_widths([6, 10, 22, 13, 13, 9, 27])
    grid.set_borders(color='#6B6274', border_width_mm=0.12)
    grid.set_header_rows(1)
    for col, label in enumerate(HEADERS):
        put(grid, 0, col, label, bold=True, color=TEXT, size=9)
        grid.set_cell_shading(0, col, ACCENT_SOFT)
    grid.set_row_height(0, round(7 * MM))
    for row in range(1, ROWS + 1):
        grid.set_row_height(row, round(9 * MM))
        n = f'{row:02d}'
        put(grid, row, 0, mark(f'R{n}_NO') if fill else str(row))
        for col, field in enumerate(FIELDS, start=1):
            put(grid, row, col, mark(f'R{n}_{field}'), bold=field == 'RECIPIENT')

    line('', after=2)
    line(mark('CLOSING') if fill else '위 내용을 확인하였습니다.', size=11, after=4)
    line(mark('ISSUED') if fill else '            년        월        일', size=11, after=6)
    line((mark('SENDER') if fill else f'{CENTER}장') + '                    (직인)', size=14, bold=True, color=TEXT)

    out.parent.mkdir(parents=True, exist_ok=True)
    report = doc.validate()
    issues = [issue for issue in getattr(report, 'issues', []) if getattr(issue, 'severity', 'error') == 'error']
    if issues:
        raise SystemExit(f'HWPX validation failed: {issues}')
    doc.save(out)
    out.chmod(0o644)  # the library writes 0600; the file is served as a public asset
    print(out)


build(False)
build(True)
