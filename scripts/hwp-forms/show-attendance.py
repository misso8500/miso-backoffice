"""Prints each month of a filled 출근부 as text rows, to review the values without Hangul."""
import os, struct, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import olefile
from hwprec import parse, decompress, para_text

path, wanted = sys.argv[1], set(sys.argv[2:])
ole = olefile.OleFileIO(path)
flags = struct.unpack('<I', ole.openstream('FileHeader').read()[36:40])[0]
recs = parse(decompress(ole.openstream('BodyText/Section0').read(), flags & 1))
tops = [n for n, r in enumerate(recs) if r.tag == 71 and r.level == 1 and bytes(r.data[:4]) == b' lbt']
for k in range(0, len(tops), 2):
    s, e = tops[k], tops[k + 2] if k + 2 < len(tops) else len(recs)
    title = next(para_text(r) for r in recs[s:tops[k + 1]] if r.tag == 67)
    grid, cur = {}, None
    for n in range(tops[k + 1], e):
        r = recs[n]
        if r.tag == 72 and r.level == 2:
            col, row = struct.unpack_from('<HH', r.data, 8); cur = (row, col); grid[cur] = ''
        elif r.tag == 67:
            grid[cur] += para_text(r)
    ym = title.split('출근부')[0].strip()
    if wanted and not any(w in ym for w in wanted): continue
    print('==', ym, '|', grid[(1, 2)], '|', grid[(1, 11)], '|', grid[(2, 0)])
    for row in range(4, 21):
        L = [grid.get((row, c), '') for c in (0, 1, 3, 4, 6)]
        R = [grid.get((row, c), '') for c in (8, 9, 10, 12, 14)]
        print('  %-3s %-5s %-5s %-4s %-14s | %-3s %-5s %-5s %-4s %s' % tuple(L + R))
