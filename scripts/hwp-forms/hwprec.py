"""Minimal HWP 5.0 record reader/writer: enough to change text inside an existing form without touching its layout."""
import struct, zlib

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
