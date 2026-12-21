"""Fills the hand-made 출근부 HWP form with 롱텀케어 attendance, one page per month, keeping its layout.

The form holds one month as two tables (title, then the day grid) inside the section's first paragraph, one
month after another. The first month's pair is the pattern: it is copied once per month and only cell text
changes, so borders, widths, fonts and paragraph shapes stay as they were drawn.

  python -I scripts/hwp-forms/fill-attendance.py --form tmp/출근부.hwp --attendance tmp/forms/attendance.json \
      --notes tmp/forms/notes.json --out tmp/forms/출근부.hwp [--social-from 2026-01]
"""
import argparse, calendar, copy, json, os, random, struct, sys
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import olefile
import cfb
from hwprec import Rec, parse, dump, decompress, compress, para_text

# Character shapes of the form (DocInfo CHAR_SHAPE ids), as the filled cells of the drawn months use them.
CS_DAY, CS_TIME, CS_NOTE = 14, 13, 15
LEFT = {'day': 0, 'start': 1, 'end': 3, 'hours': 4, 'sign': 5, 'note': 6}
RIGHT = {'day': 8, 'start': 9, 'end': 10, 'hours': 12, 'sign': 13, 'note': 14}


def blocks(recs):
    """Top-level controls of the first paragraph as (start, end) record ranges."""
    tops = [n for n, r in enumerate(recs) if r.tag == 71 and r.level == 1]
    ends = tops[1:] + [len(recs)]
    return [(s, e, bytes(recs[s].data[:4])[::-1].decode('latin1')) for s, e in zip(tops, ends)]


def cells(block):
    """(row, col) -> index of the cell's first PARA_HEADER in block."""
    out = {}
    for n, r in enumerate(block):
        if r.tag == 72:
            col, row = struct.unpack_from('<HH', r.data, 8)
            out[(row, col)] = n + 1
    return out


def set_paragraph(block, at, text, cs=None):
    """Replaces the text of the paragraph whose PARA_HEADER is block[at]; returns the new block."""
    head = block[at]
    assert head.tag == 66, 'not a paragraph header'
    end = at + 1
    while end < len(block) and block[end].level > head.level:
        end += 1
    parts = block[at + 1:end]
    if any(r.tag not in (67, 68, 69) for r in parts):
        raise ValueError('paragraph holds controls; refusing to rewrite it')
    shapes = next(r for r in parts if r.tag == 68)
    seg = next(r for r in parts if r.tag == 69)
    level = head.level + 1
    new_head = copy.deepcopy(head)
    flag = struct.unpack_from('<I', head.data, 0)[0] & 0x80000000
    struct.pack_into('<I', new_head.data, 0, flag | (len(text) + 1))
    struct.pack_into('<I', new_head.data, 4, 0)  # no controls in the text
    if cs is None:
        cs = struct.unpack_from('<I', shapes.data, 4)[0]
    struct.pack_into('<HHH', new_head.data, 12, 1, 0, 1)
    new = [new_head]
    if text:
        new.append(Rec(67, level, (text + '\r').encode('utf-16le')))
    new.append(Rec(68, level, struct.pack('<II', 0, cs)))
    new.append(Rec(69, level, bytes(seg.data[:36])))
    return block[:at] + new + block[end:]


def set_cell(block, row, col, text, cs=None):
    at = cells(block)[(row, col)]
    return set_paragraph(block, at, text, cs)


def set_title(block, title):
    """The title paragraph has two character runs: the heading, then a smaller trailing space."""
    at = next(n for n, r in enumerate(block) if r.tag == 66)
    head = block[at]
    text_rec, shapes = block[at + 1], block[at + 2]
    assert text_rec.tag == 67 and shapes.tag == 68
    runs = [struct.unpack_from('<II', shapes.data, 8 * i) for i in range(len(shapes.data) // 8)]
    text_rec.data = bytearray((title + '\r').encode('utf-16le'))
    flag = struct.unpack_from('<I', head.data, 0)[0] & 0x80000000
    struct.pack_into('<I', head.data, 0, flag | (len(title) + 1))
    if len(runs) == 2:
        shapes.data = bytearray(struct.pack('<IIII', 0, runs[0][1], len(title) - 1, runs[1][1]))
    return block


def hours_text(value):
    return ('%.1f' % value).rstrip('0').rstrip('.') if value else ''


def month_values(month, social_from, notes):
    y, m = map(int, month['month'].split('-'))
    last = calendar.monthrange(y, m)[1]
    days = {int(d['date'][-2:]): d for d in month['days']}
    work = [d for d in month['days'] if d['kind'] == 'work']
    leave = [d for d in month['days'] if d['kind'] == 'leave']
    usual = Counter((d['start'], d['end'], d['hours']) for d in work).most_common(1)
    start, end, hrs = usual[0][0] if usual else ('09:00', '18:00', 8)
    total = sum(d['hours'] for d in work)
    role = '사회복지사' if month['month'] >= social_from else '사무원'
    return {
        'title': f'{y}년  ({m})월  {role} 출근부 ',
        'period': f'{y}. {m:02d}. 01 - {y}. {m:02d}. {last:02d}',
        'daily': f'{start}～{end} ({hours_text(hrs)}시간)',
        'summary': f'출근 :   {len(work)}    일, 결근 :0 일,  유급휴일 : {sum(d["leaveDays"] for d in leave):g}  일      총  근무시간    ( {hours_text(total)}  시간 )',
        'last': last, 'days': days, 'notes': notes, 'work': len(work), 'total': total,
    }


def fill_month(pair, v):
    title, grid = pair
    title = set_title(title, v['title'])
    grid = set_cell(grid, 1, 2, v['period'])
    grid = set_cell(grid, 1, 11, v['daily'])
    grid = set_cell(grid, 2, 0, v['summary'])
    for slot in range(34):
        row, cols = (4 + slot, LEFT) if slot < 17 else (4 + slot - 17, RIGHT)
        day = slot + 1
        d = v['days'].get(day) if day <= v['last'] else None
        date = d['date'] if d else ''
        start = end = hrs = note = ''
        if d and d['kind'] == 'work':
            start, end, hrs = d['start'], d['end'], hours_text(d['hours'])
            note = v['notes'].get(date, '')
        elif d and d['kind'] == 'leave':
            note = '연차' if d['leaveDays'] == 1 else '반차'
        elif d and d['kind'] == 'other':
            note = d['note'][:10]
        if (row, cols['day']) not in cells(grid):
            continue  # the grid ends at day 31; slots past it do not exist
        grid = set_cell(grid, row, cols['day'], str(day) if day <= v['last'] else '', CS_DAY)
        grid = set_cell(grid, row, cols['start'], start, CS_TIME)
        grid = set_cell(grid, row, cols['end'], end, CS_TIME)
        grid = set_cell(grid, row, cols['hours'], hrs, CS_TIME)
        grid = set_cell(grid, row, cols['sign'], '', CS_TIME)
        grid = set_cell(grid, row, cols['note'], note, CS_NOTE)
    return title, grid


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--form', required=True)
    ap.add_argument('--attendance', required=True)
    ap.add_argument('--notes')
    ap.add_argument('--out', required=True)
    ap.add_argument('--social-from', default='2026-01')
    a = ap.parse_args()

    ole = olefile.OleFileIO(a.form)
    flags = struct.unpack('<I', ole.openstream('FileHeader').read()[36:40])[0]
    if flags & 0x2:
        raise SystemExit('암호가 걸린 문서는 채울 수 없습니다.')
    compressed = bool(flags & 1)
    recs = parse(decompress(ole.openstream('BodyText/Section0').read(), compressed))
    bl = blocks(recs)
    tables = [b for b in bl if b[2] == 'tbl ']
    if len(tables) < 2 or recs[0].tag != 66 or recs[1].tag != 67:
        raise SystemExit('출근부 양식 구조가 예상과 다릅니다.')
    lead_end = tables[0][0]
    tail_start = tables[-1][1]
    pattern = (recs[tables[0][0]:tables[0][1]], recs[tables[1][0]:tables[1][1]])

    att = json.load(open(a.attendance, encoding='utf-8'))
    notes = json.load(open(a.notes, encoding='utf-8')) if a.notes else {}
    months = [m for m in att['months'] if not m.get('missing')]
    body, report = [], []
    for month in months:
        v = month_values(month, a.social_from, notes)
        pair = fill_month(copy.deepcopy(pattern), v)
        for t in pair:
            struct.pack_into('<I', t[0].data, 36, random.getrandbits(31))  # each table its own instance id
            body += t
        report.append(f"{month['month']} 출근 {v['work']}일 근무 {hours_text(v['total'])}시간 (롱텀 주간 {month.get('sheetWorked')})")

    # The first paragraph: section and column definitions, then one inline table character per table.
    head, text, shapes, segs = recs[0], recs[1], recs[2], recs[3]
    raw = bytes(text.data)
    chars, i = [], 0
    while i < len(raw):
        ch = struct.unpack_from('<H', raw, i)[0]
        size = 2 if ch >= 32 or ch in (0, 10, 13) or 24 <= ch <= 31 else 16
        chars.append(raw[i:i + size]); i += size
    controls = [c for c in chars if len(c) == 16]
    lead_chars = [c for c in controls if c[2:6][::-1] != b'tbl ']
    tbl_char = next(c for c in controls if c[2:6][::-1] == b'tbl ')
    n_tables = 2 * len(months)
    text.data = bytearray(b''.join(lead_chars) + tbl_char * n_tables + '\r'.encode('utf-16le'))
    nchars = len(text.data) // 2
    flag = struct.unpack_from('<I', head.data, 0)[0] & 0x80000000
    struct.pack_into('<I', head.data, 0, flag | nchars)
    seg_title, seg_grid = bytes(segs.data[0:36]), bytes(segs.data[36:72])
    lead = 8 * len(lead_chars)
    new_segs = bytearray()
    for k in range(len(months)):
        for j, seg in enumerate((seg_title, seg_grid)):
            s = bytearray(seg)
            pos = 0 if (k == 0 and j == 0) else lead + 8 * (2 * k + j)
            struct.pack_into('<I', s, 0, pos)
            new_segs += s
    segs.data = new_segs
    struct.pack_into('<H', head.data, 16, n_tables)

    out_recs = recs[:lead_end] + body + recs[tail_start:]
    section = compress(dump(out_recs), compressed)
    root = cfb.from_olefile(ole)
    data = cfb.write(root, {('BodyText', 'Section0'): section})
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    open(a.out, 'wb').write(data)
    print('\n'.join(report))
    print(f'{len(months)}개월 → {a.out}')


if __name__ == '__main__':
    main()
