# golfer.bin: 'GOLF' u32 version u32 headerLen, JSON header, then little-endian arrays (each 4-byte aligned) listed in header.arrays
import json, struct, numpy as np
def write(path, header, arrays):
    blobs, meta, off = [], [], 0
    for name, a in arrays:
        a = np.ascontiguousarray(a); b = a.tobytes(); pad = (-len(b)) % 4
        meta.append(dict(name=name, type=str(a.dtype), shape=list(a.shape), offset=off, bytes=len(b))); blobs.append(b + b'\0' * pad); off += len(b) + pad
    header = dict(header, arrays=meta); hj = json.dumps(header, separators=(',', ':')).encode(); hj += b' ' * ((-len(hj)) % 4)
    with open(path, 'wb') as f: f.write(b'GOLF' + struct.pack('<II', 1, len(hj)) + hj + b''.join(blobs))
    return 12 + len(hj) + off
