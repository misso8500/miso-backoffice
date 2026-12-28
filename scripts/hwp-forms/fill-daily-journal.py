"""Fills the 업무일지 HWPX form, one page per work day and one file per month, keeping its layout.

The form is one table (결재란, 날짜, 오전·오후·기타 rows). Each day gets a copy of the table in its own paragraph
with a page break before it; only cell text changes: the date, the 결재란 job title (사무원 before --social-from,
사회복지사 from then) and the 오전·오후·기타 업무 내용, one item per line. Days come from journal-drafts.mjs.

  python -I scripts/hwp-forms/fill-daily-journal.py --form "tmp/업무일지(예시).hwpx" --drafts tmp/talk-work \
      --from 2024-10 --to 2026-11 --worker 황영상 --out-dir tmp/forms/업무일지 [--social-from 2026-01]
"""
import argparse, datetime, glob, json, os, random, re, sys, zipfile
from xml.sax.saxutils import escape

WEEKDAY = '월화수목금토일'


def cell_span(tbl, col, row):
    """(start, end) of the <hp:tc> at the address."""
    at = tbl.index(f'<hp:cellAddr colAddr="{col}" rowAddr="{row}"/>')
    return tbl.rindex('<hp:tc ', 0, at), tbl.index('</hp:tc>', at) + len('</hp:tc>')


def set_lines(tbl, col, row, lines):
    """Replaces the cell's paragraphs with one paragraph per line, in the style of its first (empty) paragraph."""
    s, e = cell_span(tbl, col, row)
    tc = tbl[s:e]
    a, b = tc.index('<hp:subList'), tc.index('</hp:subList>')
    sub_open = tc[a:tc.index('>', a) + 1]
    first = re.search(r'<hp:p [^>]*>.*?</hp:p>', tc[a:b], re.S).group(0)
    p_open = first[:first.index('>') + 1]
    run = re.search(r'<hp:run charPrIDRef="(\d+)"', first).group(1)
    seg = re.search(r'<hp:lineseg ([^>]*)/>', first).group(1)
    height = int(re.search(r'vertsize="(\d+)"', seg).group(1)) + int(re.search(r'spacing="(\d+)"', seg).group(1))
    paras = []
    for i, line in enumerate(lines or ['']):
        text = f'<hp:run charPrIDRef="{run}"><hp:t>{escape(line)}</hp:t></hp:run>' if line else f'<hp:run charPrIDRef="{run}"/>'
        line_seg = re.sub(r'vertpos="\d+"', f'vertpos="{i * height}"', seg)
        paras.append(f'{p_open}{text}<hp:linesegarray><hp:lineseg {line_seg}/></hp:linesegarray></hp:p>')
    new_tc = tc[:a] + sub_open + ''.join(paras) + tc[b:]
    return tbl[:s] + new_tc + tbl[e:]


def set_first_text(tbl, col, row, text):
    """Replaces the first text run of the cell, keeping the others (the date cell holds a trailing space run)."""
    s, e = cell_span(tbl, col, row)
    tc = tbl[s:e]
    tc = re.sub(r'<hp:t>[^<]*</hp:t>', f'<hp:t>{escape(text)}</hp:t>', tc, count=1)
    return tbl[:s] + tc + tbl[e:]


def day_table(tbl, day, role):
    y, m, d = map(int, day['date'].split('-'))
    weekday = WEEKDAY[datetime.date(y, m, d).weekday()]
    tbl = re.sub(r'<hp:tbl id="\d+"', f'<hp:tbl id="{random.randrange(10**9, 2 * 10**9)}"', tbl, count=1)
    tbl = set_first_text(tbl, 2, 0, role)
    tbl = set_first_text(tbl, 0, 2, f'{y} 년 {m}월 {d}일 ({weekday})')
    tbl = set_lines(tbl, 1, 4, day['morning'])
    tbl = set_lines(tbl, 1, 5, day['afternoon'])
    tbl = set_lines(tbl, 1, 6, day['other'])
    return tbl


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--form', required=True)
    ap.add_argument('--drafts', required=True)
    ap.add_argument('--from', dest='start', required=True)
    ap.add_argument('--to', dest='end', required=True)
    ap.add_argument('--worker', required=True)
    ap.add_argument('--out-dir', required=True)
    ap.add_argument('--social-from', default='2026-01')
    a = ap.parse_args()

    form = zipfile.ZipFile(a.form)
    # Read every part once: writestr() updates the ZipInfo it is given, so each output gets fresh copies.
    parts = [(info.filename, info.date_time, info.compress_type, info.external_attr, form.read(info.filename)) for info in form.infolist()]
    section = form.read('Contents/section0.xml').decode('utf-8')
    if section.count('<hp:tbl ') != 1 or '업무일지' not in section:
        raise SystemExit('업무일지 양식 구조가 예상과 다릅니다 (표 1개).')
    t0, t1 = section.index('<hp:tbl '), section.index('</hp:tbl>') + len('</hp:tbl>')
    head, tbl, tail = section[:t0], section[t0:t1], section[t1:]
    # tail: the rest of the table's paragraph, then </hs:sec>. A later day repeats that paragraph with a page break.
    para_end = tail[:tail.rindex('</hs:sec>')]
    first_p = re.search(r'<hp:p [^>]*>', head[head.index('<hs:sec'):]).group(0)
    next_open = re.sub(r'id="\d+"', 'id="0"', re.sub(r'pageBreak="\d"', 'pageBreak="1"', first_p)) + '<hp:run charPrIDRef="0">'
    if not head.endswith('<hp:run charPrIDRef="0">'):
        raise SystemExit('업무일지 양식의 표 문단이 예상과 다릅니다.')

    os.makedirs(a.out_dir, exist_ok=True)
    for path in sorted(glob.glob(os.path.join(a.drafts, 'journal-*.json'))):
        draft = json.load(open(path, encoding='utf-8'))
        month = draft['month']
        if not (a.start <= month <= a.end) or not draft['days']:
            continue
        role = '사회복지사' if month >= a.social_from else '사무원'
        pages = [day_table(tbl, day, role) for day in draft['days']]
        body = head + pages[0] + para_end + ''.join(next_open + p + para_end for p in pages[1:]) + '</hs:sec>'
        out = os.path.join(a.out_dir, f'업무일지_{a.worker}_{month}.hwpx')
        with zipfile.ZipFile(out, 'w') as z:
            for name, date_time, compress_type, attr, data in parts:  # same order; mimetype first and stored
                info = zipfile.ZipInfo(name, date_time)
                info.compress_type, info.external_attr = compress_type, attr
                z.writestr(info, body.encode('utf-8') if name == 'Contents/section0.xml' else data)
        print(f'{month}: {len(pages)}일 → {out}')


if __name__ == '__main__':
    main()
