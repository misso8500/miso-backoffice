"""Fills the 가정방문형 업무수행 일지 HWP form once per recipient visit, one file per month, keeping its layout.

The form is four sections (pages). Each visit gets its own copy of all four, written as further BodyText
sections of the same document, and only these cells of the 기본정보 table get text: 수급자 성명, 방문일시
(date and, when the chat gave it, start time) and 방문자 성명. Everything the visit itself has to judge
(욕구조사, 심신상태, 급여제공 확인, 상담) is left for the visitor to write.

  python -I scripts/hwp-forms/fill-visit-journal.py --form tmp/업무수행일지 양식.hwp --visits tmp/forms/visits.json \
      --visitor 황영상 --out-dir tmp/forms/업무수행일지
"""
import argparse, json, os, struct, sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import olefile
import cfb
from hwprec import parse, dump, decompress, compress, para_text, set_cell

# (row, col) of the 기본정보 table, the second table of the first section.
NAME, DATE, START, VISITOR = (1, 5), (5, 1), (5, 11), (9, 1)


def table_ranges(recs):
    tops = [n for n, r in enumerate(recs) if r.tag == 71 and r.level == 1]
    ends = tops[1:] + [len(recs)]
    return [(s, e) for s, e in zip(tops, ends) if bytes(recs[s].data[:4]) == b' lbt']


def fill_first_section(recs, visit, visitor):
    tables = table_ranges(recs)
    s, e = tables[1]
    block = recs[s:e]
    if not any(r.tag == 67 and para_text(r).startswith('1. 기본정보') for r in block):
        raise SystemExit('업무수행일지 양식의 기본정보 표를 찾지 못했습니다.')
    y, m, d = visit['date'].split('-')
    block = set_cell(block, *NAME, visit['name'])
    block = set_cell(block, *DATE, f'{y}. {m}. {d}.')
    block = set_cell(block, *START, visit.get('start', ''))
    block = set_cell(block, *VISITOR, visitor)
    return recs[:s] + block + recs[e:]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--form', required=True)
    ap.add_argument('--visits', required=True)
    ap.add_argument('--visitor', required=True)
    ap.add_argument('--out-dir', required=True)
    a = ap.parse_args()

    ole = olefile.OleFileIO(a.form)
    flags = struct.unpack('<I', ole.openstream('FileHeader').read()[36:40])[0]
    if flags & 0x2:
        raise SystemExit('암호가 걸린 문서는 채울 수 없습니다.')
    compressed = bool(flags & 1)
    section_names = sorted((p for p in ole.listdir() if p[0] == 'BodyText'), key=lambda p: int(p[1][7:]))
    sections = [parse(decompress(ole.openstream(p).read(), compressed)) for p in section_names]
    docinfo = parse(decompress(ole.openstream('DocInfo').read(), compressed))
    if docinfo[0].tag != 16 or struct.unpack_from('<H', docinfo[0].data, 0)[0] != len(sections):
        raise SystemExit('문서 속성의 구역 수가 BodyText와 다릅니다.')

    visits = json.load(open(a.visits, encoding='utf-8'))['visits']
    by_month = defaultdict(list)
    for v in visits:
        by_month[v['date'][:7]].append(v)
    os.makedirs(a.out_dir, exist_ok=True)
    for month, items in sorted(by_month.items()):
        root = cfb.from_olefile(ole)
        body = next(e for e in root.children if e.name == 'BodyText')
        template = {e.name: e for e in body.children}
        body.children = []
        for k, visit in enumerate(items):
            for i, recs in enumerate(sections):
                recs = fill_first_section(recs, visit, a.visitor) if i == 0 else recs
                src = template[f'Section{i}']
                body.children.append(cfb.Entry(f'Section{k * len(sections) + i}', 2, compress(dump(recs), compressed),
                                               src.clsid, src.created, src.modified))
        struct.pack_into('<H', docinfo[0].data, 0, len(items) * len(sections))
        replace = {('DocInfo',): compress(dump(docinfo), compressed)}
        out = os.path.join(a.out_dir, f'업무수행일지_{a.visitor}_{month}.hwp')
        open(out, 'wb').write(cfb.write(root, replace))
        print(f'{month}: 방문 {len(items)}건 → {out}')


if __name__ == '__main__':
    main()
