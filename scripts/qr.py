# Regenerates public/share-qr.png when the site address changes:
#   python3 scripts/qr.py "https://<site>/" public/share-qr.png   (needs Pillow + opencv to verify)
# Minimal QR encoder: byte mode, version 3, ECC level M (1 block: 44 data + 26 EC codewords)
import sys
VER, ECL_BITS = 3, 0  # ECC M format bits = 00
DATA_CW, EC_CW = 44, 26
SIZE = 17 + 4*VER

def rs_gen(deg):
    # generator polynomial coefficients (GF256, poly 0x11D), highest first excluding leading 1
    res = [0]*(deg-1) + [1]
    root = 1
    for _ in range(deg):
        for j in range(deg):
            res[j] = mul(res[j], root)
            if j+1 < deg: res[j] ^= res[j+1]
        root = mul(root, 2)
    return res
def mul(x, y):
    z = 0
    for i in range(7, -1, -1):
        z = (z << 1) ^ ((z >> 7) * 0x11D)
        z ^= ((y >> i) & 1) * x
    return z & 0xFF
def rs_rem(data, gen):
    res = [0]*len(gen)
    for b in data:
        f = b ^ res.pop(0); res.append(0)
        for i, c in enumerate(gen): res[i] ^= mul(c, f)
    return res

def encode(text):
    data = text.encode()
    bits = []
    def put(v, n): bits.extend((v >> i) & 1 for i in range(n-1, -1, -1))
    put(0b0100, 4); put(len(data), 8)
    for b in data: put(b, 8)
    cap = DATA_CW*8
    put(0, min(4, cap-len(bits)))
    put(0, (8 - len(bits) % 8) % 8)
    pad = [0xEC, 0x11]; i = 0
    while len(bits) < cap: put(pad[i % 2], 8); i += 1
    cws = [int(''.join(map(str, bits[j:j+8])), 2) for j in range(0, cap, 8)]
    return cws + rs_rem(cws, rs_gen(EC_CW))

def build(cw, mask):
    M = [[None]*SIZE for _ in range(SIZE)]
    def finder(x, y):
        for dy in range(-4, 5):
            for dx in range(-4, 5):
                xx, yy = x+dx, y+dy
                if 0 <= xx < SIZE and 0 <= yy < SIZE:
                    d = max(abs(dx), abs(dy))
                    M[yy][xx] = d not in (2, 4)
    finder(3, 3); finder(SIZE-4, 3); finder(3, SIZE-4)
    for i in range(SIZE):
        if M[6][i] is None: M[6][i] = i % 2 == 0
        if M[i][6] is None: M[i][6] = i % 2 == 0
    ax = 22  # alignment center for v3
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            M[ax+dy][ax+dx] = max(abs(dx), abs(dy)) != 1
    # reserve format areas
    fmt_cells = [(8, i) for i in range(9) if i != 6] + [(i, 8) for i in range(8) if i != 6] \
              + [(8, SIZE-1-i) for i in range(8)] + [(SIZE-1-i, 8) for i in range(8)]
    for (x, y) in fmt_cells: M[y][x] = False if M[y][x] is None else M[y][x]
    M[SIZE-8][8] = True  # dark module
    func = [[M[y][x] is not None for x in range(SIZE)] for y in range(SIZE)]
    # place data
    bits = [(b >> (7-i)) & 1 for b in cw for i in range(8)]
    k = 0; right = SIZE-1
    while right >= 1:
        if right == 6: right = 5
        for vert in range(SIZE):
            for j in range(2):
                x = right - j
                upward = ((right + 1) & 2) == 0
                y = SIZE-1-vert if upward else vert
                if not func[y][x]:
                    v = bits[k] if k < len(bits) else 0; k += 1
                    M[y][x] = bool(v)
        right -= 2
    # mask
    fns = [lambda x,y:(x+y)%2==0, lambda x,y:y%2==0, lambda x,y:x%3==0, lambda x,y:(x+y)%3==0,
           lambda x,y:(x//3+y//2)%2==0, lambda x,y:x*y%2+x*y%3==0, lambda x,y:(x*y%2+x*y%3)%2==0, lambda x,y:((x+y)%2+x*y%3)%2==0]
    for y in range(SIZE):
        for x in range(SIZE):
            if not func[y][x] and fns[mask](x, y): M[y][x] = not M[y][x]
    # format bits
    data = ECL_BITS << 3 | mask
    rem = data
    for _ in range(10): rem = (rem << 1) ^ ((rem >> 9) * 0x537)
    f = (data << 10 | rem) ^ 0x5412
    b = lambda i: (f >> i) & 1 == 1
    for i in range(6): M[i][8] = b(i)
    M[7][8] = b(6); M[8][8] = b(7); M[8][7] = b(8)
    for i in range(9, 15): M[8][14-i] = b(i)
    for i in range(8): M[8][SIZE-1-i] = b(i)
    for i in range(8, 15): M[SIZE-15+i][8] = b(i)
    M[SIZE-8][8] = True
    return M

def save_png(M, path, scale=12, quiet=4, dark=(59,42,30), light=(255,253,249)):
    from PIL import Image
    n = SIZE + 2*quiet
    im = Image.new("RGB", (n*scale, n*scale), light)
    px = im.load()
    for y in range(SIZE):
        for x in range(SIZE):
            if M[y][x]:
                for dy in range(scale):
                    for dx in range(scale): px[(x+quiet)*scale+dx, (y+quiet)*scale+dy] = dark
    im.save(path)

if __name__ == "__main__":
    text, out = sys.argv[1], sys.argv[2]
    cw = encode(text)
    import cv2
    for mask in range(8):
        M = build(cw, mask); save_png(M, out)
        val, *_ = cv2.QRCodeDetector().detectAndDecode(cv2.imread(out))
        print("mask", mask, "decoded:", repr(val))
        if val == text: break
