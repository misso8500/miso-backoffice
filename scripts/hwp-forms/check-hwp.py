"""Structural check of every BodyText section: paragraph headers agree with their text, char-shape and
line-segment records, and every cell list has the paragraphs it declares. Prints problems; exit 1 on any."""
import os, struct, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import olefile
from hwprec import parse, decompress

def check(path):
    ole = olefile.OleFileIO(path)
    flags = struct.unpack('<I', ole.openstream('FileHeader').read()[36:40])[0]
    problems = 0
    for entry in ole.listdir():
        if entry[0] != 'BodyText':
            continue
        recs = parse(decompress(ole.openstream(entry).read(), flags & 1))
        for n, r in enumerate(recs):
            if r.tag == 66:
                nchars = struct.unpack_from('<I', r.data, 0)[0] & 0x7fffffff
                ncs, nrt, nls = struct.unpack_from('<HHH', r.data, 12)
                kids = {}
                k = n + 1
                while k < len(recs) and recs[k].level == r.level + 1 and recs[k].tag in (67, 68, 69, 70):
                    kids[recs[k].tag] = recs[k]; k += 1
                text = len(kids[67].data) // 2 if 67 in kids else 1
                if text != nchars: print(entry, n, 'nchars', nchars, 'text', text); problems += 1
                if 68 in kids and len(kids[68].data) != 8 * ncs: print(entry, n, 'charshape count'); problems += 1
                if 69 in kids and len(kids[69].data) != 36 * nls: print(entry, n, 'lineseg count', nls, len(kids[69].data)); problems += 1
            if r.tag == 72:
                want = struct.unpack_from('<H', r.data, 0)[0]
                got, k = 0, n + 1
                while k < len(recs) and recs[k].level >= r.level and recs[k].tag != 72:
                    if recs[k].tag == 66 and recs[k].level == r.level: got += 1
                    k += 1
                    if k < len(recs) and recs[k].level < r.level: break
                if got != want: print(entry, n, 'list paragraphs', want, got); problems += 1
        print(f'{path} {"/".join(entry)}: {len(recs)} records')
    return problems

bad = sum(check(p) for p in sys.argv[1:])
print('problems:', bad)
sys.exit(1 if bad else 0)
