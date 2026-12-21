"""Writes an OLE compound file (CFB v3), the container of HWP 5.0 documents.

olefile can only overwrite a stream with one of the same size, and a filled-in form changes the size of its
BodyText sections, so the whole container is written again: every stream of the source is kept, in the same
storages, with their CLSIDs and times.
"""
import struct

SECTOR, MINI, CUTOFF = 512, 64, 4096
FREE, END, FATSECT, NOSTREAM = 0xFFFFFFFF, 0xFFFFFFFE, 0xFFFFFFFD, 0xFFFFFFFF


class Entry:
    def __init__(self, name, kind, data=b'', clsid=b'\0' * 16, created=0, modified=0):
        self.name, self.kind, self.data = name, kind, data  # kind: 1 storage, 2 stream, 5 root
        self.clsid, self.created, self.modified = clsid, created, modified
        self.children = []
        self.index = None
        self.left = self.right = self.child = NOSTREAM
        self.start, self.size = END, 0


def _key(entry):
    return (len(entry.name), entry.name.upper())


def _tree(entries):
    """Balanced binary search tree over the siblings; returns the root's index."""
    if not entries:
        return NOSTREAM
    mid = len(entries) // 2
    node = entries[mid]
    node.left, node.right = _tree(entries[:mid]), _tree(entries[mid + 1:])
    return node.index


def from_olefile(ole):
    """The tree of an opened olefile.OleFileIO, with every stream's bytes."""
    root_de = ole.root
    root = Entry('Root Entry', 5, clsid=_clsid(root_de.clsid))
    storages = {(): root}
    for path in sorted(ole.listdir(streams=True, storages=True), key=len):
        de = ole.direntries[ole._find(path)]
        kind = 1 if de.entry_type == 1 else 2
        data = ole.openstream(path).read() if kind == 2 else b''
        entry = Entry(path[-1], kind, data, _clsid(de.clsid), de.createTime, de.modifyTime)
        storages[tuple(path[:-1])].children.append(entry)
        if kind == 1:
            storages[tuple(path)] = entry
    return root


def _clsid(text):
    if not text:
        return b'\0' * 16
    import uuid
    return uuid.UUID(text).bytes_le


def write(root, replace=None):
    """Bytes of the compound file. replace maps a path tuple like ('BodyText', 'Section0') to new bytes."""
    replace = replace or {}
    order = []

    def walk(entry, path):
        entry.index = len(order); order.append(entry)
        if entry.kind == 2 and path in replace:
            entry.data = replace[path]
        for child in entry.children:
            walk(child, path + (child.name,))
    walk(root, ())
    for entry in order:
        entry.child = _tree(sorted(entry.children, key=_key))

    # Small streams live in the mini stream, itself a regular stream owned by the root entry.
    mini = bytearray(); minifat = []
    for entry in order:
        if entry.kind != 2:
            continue
        entry.size = len(entry.data)
        if entry.size == 0:
            entry.start = END
        elif entry.size < CUTOFF:
            n = -(-entry.size // MINI); first = len(minifat)
            minifat += [first + i + 1 for i in range(n - 1)] + [END]
            entry.start = first
            mini += entry.data + b'\0' * (n * MINI - entry.size)
    chains = []  # (owner, bytes) laid out as regular sectors, in order

    dir_bytes_len = -(-len(order) // 4) * SECTOR
    big = [e for e in order if e.kind == 2 and e.size >= CUTOFF]
    minifat_bytes = b''.join(struct.pack('<I', x) for x in minifat)
    minifat_bytes += b'\xff' * ((-len(minifat_bytes)) % SECTOR)
    sizes = [('dir', dir_bytes_len), ('minifat', len(minifat_bytes)), ('mini', len(mini))] + [(e, e.size) for e in big]
    data_sectors = sum(-(-s // SECTOR) for _, s in sizes)
    nfat = 1
    while nfat * (SECTOR // 4) < data_sectors + nfat:
        nfat += 1
    if nfat > 109:
        raise ValueError('file too large for this writer (needs DIFAT sectors)')
    fat = [FATSECT] * nfat
    starts = {}
    for owner, size in sizes:
        n = -(-size // SECTOR)
        if n == 0:
            starts[id(owner) if not isinstance(owner, str) else owner] = END
            continue
        first = len(fat)
        fat += [first + i + 1 for i in range(n - 1)] + [END]
        starts[id(owner) if not isinstance(owner, str) else owner] = first
    fat += [FREE] * ((-len(fat)) % (SECTOR // 4))
    for e in big:
        e.start = starts[id(e)]
    root.start, root.size = (starts['mini'], len(mini)) if mini else (END, 0)

    def dirent(e):
        name = e.name.encode('utf-16le')
        if len(name) > 62:
            raise ValueError('name too long: ' + e.name)
        return (name + b'\0' * (64 - len(name)) + struct.pack('<HBB', len(name) + 2, e.kind, 1)
                + struct.pack('<III', e.left, e.right, e.child) + e.clsid + struct.pack('<I', 0)
                + struct.pack('<QQ', _filetime(e.created), _filetime(e.modified))
                + struct.pack('<IQ', e.start if e.kind != 1 else 0, e.size if e.kind != 1 else 0))
    empty = b'\0' * 64 + struct.pack('<HBB', 0, 0, 0) + struct.pack('<III', NOSTREAM, NOSTREAM, NOSTREAM) + b'\0' * 36
    dir_bytes = b''.join(dirent(e) for e in order)
    dir_bytes += empty * ((dir_bytes_len - len(dir_bytes)) // 128)

    difat = list(range(nfat)) + [FREE] * (109 - nfat)
    header = (bytes.fromhex('D0CF11E0A1B11AE1') + b'\0' * 16 + struct.pack('<HHHHH', 0x3E, 3, 0xFFFE, 9, 6) + b'\0' * 6
              + struct.pack('<IIIIIIIII', 0, nfat, starts['dir'], 0, CUTOFF,
                            starts['minifat'] if minifat else END, len(minifat_bytes) // SECTOR, END, 0)
              + b''.join(struct.pack('<I', x) for x in difat))
    pad = lambda b: b + b'\0' * ((-len(b)) % SECTOR)
    body = b''.join(struct.pack('<I', x) for x in fat)
    body += pad(dir_bytes) + (minifat_bytes if minifat else b'') + pad(bytes(mini)) + b''.join(pad(e.data) for e in big)
    return header + body


def _filetime(value):
    if not value:
        return 0
    if isinstance(value, int):
        return value
    import datetime
    epoch = datetime.datetime(1601, 1, 1)
    return int((value - epoch).total_seconds() * 10_000_000)
