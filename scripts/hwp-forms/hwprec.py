"""Minimal HWP 5.0 record reader/writer: enough to change text inside an existing form without touching its layout."""
import copy, struct, zlib

TAG = {66: 'PARA_HEADER', 67: 'PARA_TEXT', 68: 'PARA_CHAR_SHAPE', 69: 'PARA_LINE_SEG', 70: 'PARA_RANGE_TAG',
       71: 'CTRL_HEADER', 72: 'LIST_HEADER', 73: 'PAGE_DEF', 74: 'FOOTNOTE_SHAPE', 75: 'PAGE_BORDER_FILL',
       76: 'SHAPE_COMPONENT', 77: 'TABLE', 85: 'SHAPE_PICTURE'}


class Rec:
    __slots__ = ('tag', 'level', 'data')

    def __init__(self, tag, level, data):
        self.tag, self.level, self.data = tag, level, bytearray(data)

    def __repr__(self):
        return f'{"  " * self.level}{TAG.get(self.tag, self.tag)}({len(self.data)})'


def parse(data):
    recs, i = [], 0
    while i < len(data):
        h = struct.unpack_from('<I', data, i)[0]; i += 4
        tag, level, size = h & 0x3ff, (h >> 10) & 0x3ff, h >> 20
        if size == 0xfff:
            size = struct.unpack_from('<I', data, i)[0]; i += 4
        recs.append(Rec(tag, level, data[i:i + size])); i += size
    return recs


def dump(recs):
    out = bytearray()
    for r in recs:
        size = len(r.data)
        if size >= 0xfff:
            out += struct.pack('<II', r.tag | (r.level << 10) | (0xfff << 20), size)
        else:
            out += struct.pack('<I', r.tag | (r.level << 10) | (size << 20))
        out += r.data
    return bytes(out)


def decompress(data, compressed):
    return zlib.decompress(data, -15) if compressed else data


def compress(data, compressed):
    if not compressed:
        return data
    c = zlib.compressobj(9, zlib.DEFLATED, -15)
    return c.compress(data) + c.flush()


def para_text(rec):
    """Visible text of a PARA_TEXT record (control characters dropped)."""
    d, i, out = rec.data, 0, []
    while i < len(d):
        ch = struct.unpack_from('<H', d, i)[0]
        if ch < 32:
            if ch in (0, 10, 13, 24, 25, 26, 27, 28, 29, 30, 31):
                i += 2
            else:  # extended / inline controls take 8 wchars
                i += 16
            continue
        out.append(chr(ch)); i += 2
    return ''.join(out)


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
