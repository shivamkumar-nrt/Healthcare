"""A faithful port of the parts of pdfkit 0.17 (standard Helvetica fonts) that the NestJS
documents use, so the PDFs can be reproduced content-stream for content-stream.

What is exact, not approximated: the AFM advances *and kerning pairs* (drawn as TJ adjustments),
the per-font line height (Helvetica 1.156, Helvetica-Bold 1.19), UAX #14 line breaking exactly as
`linebreak` 1.1 does it (hyphens, slashes, newlines), pdfkit's LineWrapper (greedy fill, long-word
splitting, right / centre alignment, automatic page breaks), and its graphics operators. The
font data lives in `pharmacy_afm` (generated from the pdfkit and linebreak packages).

Coordinates are top-left origin, in points, exactly as in pdfkit.
"""

import math
import re
import struct
import zlib

from app.core import pharmacy_afm as afm

A4 = (595.28, 841.89)
_FONTS = {
    "Helvetica": (afm.REGULAR_WIDTHS, afm.REGULAR_KERN, afm.REGULAR_LINE, "F1"),
    "Helvetica-Bold": (afm.BOLD_WIDTHS, afm.BOLD_KERN, afm.BOLD_LINE, "F2"),
}
_ASCENDER = afm.REGULAR_ASCENDER / 1000  # 718 for both faces

# --- number formatting ------------------------------------------------------------------------


def _js(n: float) -> str:
    """JavaScript's Number -> string for the values pdfkit writes."""
    if n == int(n) and abs(n) < 1e21:
        return str(int(n))
    return repr(float(n))


def num(n: float) -> str:
    """pdfkit's number(): rounded to six decimals, written like JavaScript would."""
    return _js(math.floor(n * 1e6 + 0.5) / 1e6)


def pdf_number(n: float) -> float:
    return math.floor(n * 1e6 + 0.5) / 1e6


def _parse_hex(colour: str) -> tuple[float, float, float]:
    h = colour.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))  # type: ignore[return-value]


def _colour_ops(colour: str, stroke: bool) -> str:
    r, g, b = _parse_hex(colour)
    space, op = ("/DeviceRGB CS", "SCN") if stroke else ("/DeviceRGB cs", "scn")
    return f"{space}\n{_js(r)} {_js(g)} {_js(b)} {op}"


# --- fonts -------------------------------------------------------------------------------------

_WIN_ANSI = {}
for _byte in range(128, 256):
    try:
        _WIN_ANSI[ord(bytes([_byte]).decode("cp1252"))] = _byte
    except UnicodeDecodeError:
        pass


def _encode_char(code: int) -> str:
    """pdfkit's WIN_ANSI_MAP[char] || char, written as hex."""
    return format(_WIN_ANSI.get(code, code), "x")


class _Face:
    def __init__(self, name: str):
        self.name = name
        self.widths, self.kern, self.line, self.resource = _FONTS[name]

    def advances(self, text: str) -> list[float]:
        codes = [ord(c) for c in text]
        out = []
        for i, c in enumerate(codes):
            width = self.widths.get(c, 0)
            kern = self.kern.get((c, codes[i + 1]), 0) if i + 1 < len(codes) else 0
            out.append(width + kern)
        return out

    def width_of(self, text: str, size: float) -> float:
        total = 0
        for advance in self.advances(text):
            total += advance
        return total * (size / 1000)


_FACES = {name: _Face(name) for name in _FONTS}

# --- UAX #14 line breaking (linebreak 1.1.0) ----------------------------------------------------

_AL, _SP, _BK, _CR, _LF, _NL, _CM, _ZWJ, _WJ, _NS = 12, 41, 34, 36, 37, 38, 21, 31, 22, 5
_HL, _RI, _HY, _BA = 13, 28, 16, 17
_STARTS = [start for start, _ in afm.BREAK_CLASS_RANGES]
_CLASSES = [cls for _, cls in afm.BREAK_CLASS_RANGES]


def _char_class(code: int) -> int:
    if code >= 0x3000:
        cls = _AL
    else:
        lo, hi = 0, len(_STARTS) - 1
        while lo < hi:
            mid = (lo + hi + 1) // 2
            if _STARTS[mid] <= code:
                lo = mid
            else:
                hi = mid - 1
        cls = _CLASSES[lo]
    if cls in (33, 39, 40, 42):
        return _AL
    if cls == 35:
        return _NS
    return cls


def _map_first(cls: int) -> int:
    if cls in (_LF, _NL):
        return _BK
    if cls == _SP:
        return _WJ
    return cls


def break_positions(string: str):
    """Yields (position, required) like LineBreaker.nextBreak()."""
    pos = last_pos = 0
    cur = nxt = None
    lb8a, lb21a, lb30a = False, False, 0
    n = len(string)

    def next_class():
        nonlocal pos
        cls = _char_class(ord(string[pos]))
        pos += 1
        return cls

    if n == 0:
        return
    first = next_class()
    cur, nxt = _map_first(first), first
    lb8a = first == _ZWJ
    while pos < n:
        last_pos = pos
        last_class = nxt
        nxt = next_class()
        if cur == _BK or (cur == _CR and nxt != _LF):
            cur = _map_first(nxt)
            yield last_pos, True
            continue
        should = None
        if nxt == _SP:
            should = False
        elif nxt in (_BK, _LF, _NL):
            cur, should = _BK, False
        elif nxt == _CR:
            cur, should = _CR, False
        if should is None:
            rule = afm.BREAK_PAIRS[cur][nxt]
            should = False
            if rule == 0:
                should = True
            elif rule == 1:
                should = last_class == _SP
            elif rule == 2:
                should = last_class == _SP
                if not should:
                    lb8a = nxt == _ZWJ
                    continue
            elif rule == 3 and last_class != _SP:
                lb8a = nxt == _ZWJ
                continue
            if lb8a:
                should = False
            if lb21a and cur in (_HY, _BA):
                should = False
                lb21a = False
            else:
                lb21a = cur == _HL
            if cur == _RI:
                lb30a += 1
                if lb30a == 2 and nxt == _RI:
                    should = True
                    lb30a = 0
            else:
                lb30a = 0
            cur = nxt
        lb8a = nxt == _ZWJ
        if should:
            yield last_pos, False
    if last_pos < n:
        yield n, False


# --- images ------------------------------------------------------------------------------------


class _Image:
    def __init__(self, width, height, kind, data, smask=None, colorspace="DeviceRGB"):
        self.width, self.height, self.kind = width, height, kind
        self.data, self.smask, self.colorspace = data, smask, colorspace


def decode_image(data: bytes) -> _Image:
    """PNG (8-bit, non-interlaced) or JPEG; anything else raises ValueError."""
    if data[:2] == b"\xff\xd8":
        pos = 2
        while pos < len(data):
            if data[pos] != 0xFF:
                pos += 1
                continue
            marker = data[pos + 1]
            if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                height, width = struct.unpack(">HH", data[pos + 5:pos + 9])
                space = {1: "DeviceGray", 3: "DeviceRGB", 4: "DeviceCMYK"}[data[pos + 9]]
                return _Image(width, height, "jpeg", data, colorspace=space)
            pos += 2 + struct.unpack(">H", data[pos + 2:pos + 4])[0]
        raise ValueError("bad jpeg")
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("unsupported image")
    pos, idat, palette, trns = 8, b"", b"", b""
    width = height = depth = ctype = interlace = 0
    while pos < len(data):
        length, kind = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + length]
        if kind == b"IHDR":
            width, height, depth, ctype, _, _, interlace = struct.unpack(">IIBBBBB", body)
        elif kind == b"PLTE":
            palette = body
        elif kind == b"tRNS":
            trns = body
        elif kind == b"IDAT":
            idat += body
        pos += 12 + length
    if depth != 8 or interlace or ctype not in (0, 2, 3, 4, 6):
        raise ValueError("unsupported png")
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[ctype]
    raw, stride = zlib.decompress(idat), width * channels
    rows, previous = [], bytearray(stride)
    for y in range(height):
        base = y * (stride + 1)
        filt, line = raw[base], bytearray(raw[base + 1:base + 1 + stride])
        for i in range(stride):
            a = line[i - channels] if i >= channels else 0
            b, c = previous[i], (previous[i - channels] if i >= channels else 0)
            if filt == 1:
                line[i] = (line[i] + a) & 255
            elif filt == 2:
                line[i] = (line[i] + b) & 255
            elif filt == 3:
                line[i] = (line[i] + (a + b) // 2) & 255
            elif filt == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(bytes(line))
        previous = line
    pixels = b"".join(rows)
    if ctype == 0:
        return _Image(width, height, "raw", zlib.compress(pixels), colorspace="DeviceGray")
    if ctype == 2:
        return _Image(width, height, "raw", zlib.compress(pixels))
    if ctype == 3:
        rgb, alpha = bytearray(), bytearray()
        for index in pixels:
            rgb += palette[index * 3:index * 3 + 3]
            alpha.append(trns[index] if index < len(trns) else 255)
        return _Image(width, height, "raw", zlib.compress(bytes(rgb)),
                      zlib.compress(bytes(alpha)) if trns else None)
    if ctype == 4:
        return _Image(width, height, "raw", zlib.compress(pixels[0::2]),
                      zlib.compress(pixels[1::2]), "DeviceGray")
    rgb = bytearray()
    for i in range(0, len(pixels), 4):
        rgb += pixels[i:i + 3]
    return _Image(width, height, "raw", zlib.compress(bytes(rgb)), zlib.compress(pixels[3::4]))


# --- the document ------------------------------------------------------------------------------


class _Page:
    def __init__(self, margins: dict):
        self.width, self.height = A4
        self.margins = dict(margins)
        self.ops: list[str] = [f"1 0 0 -1 0 {_js(A4[1])} cm"]
        self.fonts: set[str] = set()
        self.images: set[int] = set()

    def max_y(self) -> float:
        return self.height - self.margins["bottom"]


class PdfKit:
    """`new PDFDocument({size: 'A4', margin, bufferPages})`. Pages are always kept in memory."""

    def __init__(self, margin: float = 48):
        self._margins = {"top": margin, "left": margin, "bottom": margin, "right": margin}
        self.pages: list[_Page] = []
        self._images: list[_Image] = []
        self.page: _Page
        self.x = self.y = 0.0
        self._face = _FACES["Helvetica"]
        self._size = 12.0
        self._fill: str | None = None
        self.add_page()

    # -- pages
    def add_page(self) -> "PdfKit":
        self.page = _Page(self._margins)
        self.pages.append(self.page)
        self.x, self.y = float(self.page.margins["left"]), float(self.page.margins["top"])
        return self

    def buffered_page_range(self) -> tuple[int, int]:
        return 0, len(self.pages)

    def switch_to_page(self, index: int) -> "PdfKit":
        self.page = self.pages[index]
        return self

    # -- state
    def font(self, name: str) -> "PdfKit":
        self._face = _FACES[name]
        return self

    def font_size(self, size: float) -> "PdfKit":
        self._size = float(size)
        return self

    def current_line_height(self, include_gap: bool = True) -> float:
        return self._face.line * self._size if include_gap else (
            (self._face.line - 0.231 if self._face.name == "Helvetica" else self._face.line - 0.265)
            * self._size)

    def move_down(self, lines: float = 1) -> "PdfKit":
        self.y += self.current_line_height(True) * lines
        return self

    def _add(self, op: str) -> None:
        self.page.ops.append(op)

    def fill_color(self, colour: str) -> "PdfKit":
        self._fill = colour
        self._add(_colour_ops(colour, False))
        return self

    def stroke_color(self, colour: str) -> "PdfKit":
        self._add(_colour_ops(colour, True))
        return self

    def line_width(self, width: float) -> "PdfKit":
        self._add(f"{num(width)} w")
        return self

    # -- vector graphics
    def save(self) -> "PdfKit":
        self._add("q")
        return self

    def restore(self) -> "PdfKit":
        self._add("Q")
        return self

    def move_to(self, x: float, y: float) -> "PdfKit":
        self._add(f"{num(x)} {num(y)} m")
        return self

    def line_to(self, x: float, y: float) -> "PdfKit":
        self._add(f"{num(x)} {num(y)} l")
        return self

    def _bezier(self, a, b, c, d, e, f) -> None:
        self._add(" ".join(num(v) for v in (a, b, c, d, e, f)) + " c")

    def rect(self, x: float, y: float, w: float, h: float) -> "PdfKit":
        self._add(f"{num(x)} {num(y)} {num(w)} {num(h)} re")
        return self

    def rounded_rect(self, x: float, y: float, w: float, h: float, r: float) -> "PdfKit":
        kappa = 4.0 * ((math.sqrt(2) - 1.0) / 3.0)
        r = min(r, 0.5 * w, 0.5 * h)
        c = r * (1.0 - kappa)
        self.move_to(x + r, y)
        self.line_to(x + w - r, y)
        self._bezier(x + w - c, y, x + w, y + c, x + w, y + r)
        self.line_to(x + w, y + h - r)
        self._bezier(x + w, y + h - c, x + w - c, y + h, x + w - r, y + h)
        self.line_to(x + r, y + h)
        self._bezier(x + c, y + h, x, y + h - c, x, y + h - r)
        self.line_to(x, y + r)
        self._bezier(x, y + c, x + c, y, x + r, y)
        self._add("h")
        return self

    def fill(self, colour: str | None = None) -> "PdfKit":
        if colour:
            self.fill_color(colour)
        self._add("f")
        return self

    def stroke(self) -> "PdfKit":
        self._add("S")
        return self

    def image(self, data: bytes, x: float, y: float, fit: tuple[float, float]) -> "PdfKit":
        """Raises ValueError for an image that cannot be embedded."""
        picture = decode_image(data)
        self._images.append(picture)
        index = len(self._images)
        self.page.images.add(index)
        bw, bh = fit
        ratio_box, ratio_img = bw / bh, picture.width / picture.height
        if ratio_img > ratio_box:
            w, h = bw, bw / ratio_img
        else:
            h, w = bh, bh * ratio_img
        self._add(f"q\n{num(w)} 0 0 {num(-h)} {num(x)} {num(y + h)} cm\n/I{index} Do\nQ")
        if self.y == y:
            self.y += h
        return self

    # -- text
    def width_of_string(self, value: str) -> float:
        return self._face.width_of(str(value), self._size)

    def _init_options(self, x, y, options: dict) -> dict:
        opts = dict(options)
        if x is not None:
            self.x = float(x)
        if y is not None:
            self.y = float(y)
        if opts.get("line_break") is not False and opts.get("width") is None:
            opts["width"] = self.page.width - self.x - self.page.margins["right"]
        if opts.get("width") is not None:
            opts["width"] = max(opts["width"], 0)
        return opts

    def text(self, value, x=None, y=None, **options) -> "PdfKit":
        """doc.text(value, x, y, {width, align, line_break})."""
        return self._text(value, x, y, options, draw=True)

    def height_of_string(self, value, **options) -> float:
        x0, y0 = self.x, self.y
        opts = self._init_options(None, None, options)
        saved_page = self.page
        self._text_run(value, opts, draw=False, measure=True)
        self.page = saved_page
        height = self.y - y0
        self.x, self.y = x0, y0
        return height

    def _text(self, value, x, y, options, draw: bool) -> "PdfKit":
        opts = self._init_options(x, y, options)
        self._text_run(value, opts, draw=draw, measure=not draw)
        return self

    def _line(self, text: str, options: dict, draw: bool, wrapped: bool) -> None:
        if draw:
            self._fragment(text, self.x, self.y, options)
        if wrapped:
            self.y += self.current_line_height(True)
        else:
            self.x += self.width_of_string(text)

    def _text_run(self, value, options: dict, draw: bool, measure: bool) -> None:
        text = "" if value is None else str(value)
        if options.get("width"):
            self._wrap(text, options, draw, measure)
        else:
            for line in text.split("\n"):
                self._line(line, options, draw, False)

    # LineWrapper.wrap ------------------------------------------------------------------------
    def _wrap(self, text: str, options: dict, draw: bool, measure: bool) -> None:
        line_width = options["width"]
        start_x = self.x
        max_y = math.inf if measure else pdf_number(self.page.max_y())
        state = {"space_left": line_width, "max_y": max_y, "start_x": start_x}

        def word_width(word: str) -> float:
            return pdf_number(self.width_of_string(word))

        def next_section() -> None:
            self.add_page()
            state["max_y"] = self.page.max_y()
            self.x = state["start_x"]
            if self._fill:
                self.fill_color(self._fill)

        next_y = self.y + self.current_line_height(True)
        if self.y > state["max_y"] or next_y > state["max_y"]:
            next_section()
        st = {"buffer": "", "text_width": 0.0, "wc": 0}

        def emit_line() -> None:
            options["textWidth"] = st["text_width"]
            options["wordCount"] = st["wc"]
            options["lineWidth"] = line_width
            self._line(st["buffer"], options, draw, True)

        def can_fit(word: str, w: float) -> bool:
            if not word or word[-1] != "­":
                return w <= state["space_left"]
            return w + word_width("-") <= state["space_left"]

        def on_word(word: str, w: float, required: bool, last_required) -> bool | None:
            # `last_required` is None for the first word; else whether the last break was required
            if last_required is None or last_required:
                state["space_left"] = line_width
            if can_fit(word, w):
                st["buffer"] += word
                st["text_width"] += w
                st["wc"] += 1
            if required or not can_fit(word, w):
                lh = self.current_line_height(True)
                if required and w > state["space_left"]:
                    emit_line()
                    st["buffer"], st["text_width"], st["wc"] = word, w, 1
                if st["buffer"] and st["buffer"][-1] == "­":
                    st["buffer"] = st["buffer"][:-1] + "-"
                    state["space_left"] -= word_width("-")
                emit_line()
                if pdf_number(self.y + lh) > state["max_y"]:
                    next_section()
                if required:
                    state["space_left"] = line_width
                    st["buffer"], st["text_width"], st["wc"] = "", 0.0, 0
                    return None
                state["space_left"] = line_width - w
                st["buffer"], st["text_width"], st["wc"] = word, w, 1
                return None
            state["space_left"] -= w
            return None

        # eachWord
        last_pos = 0
        last_break = None  # (position, required)
        widths: dict[str, float] = {}
        stop = False
        for position, required in break_positions(text):
            word = text[last_pos:position]
            w = widths.get(word)
            if w is None:
                w = widths[word] = word_width(word)
            last_required = None if last_break is None else last_break[1]
            if w > line_width:
                lbk_required = last_required
                while word:
                    if w > state["space_left"]:
                        length = math.ceil(state["space_left"] / (w / len(word)))
                        w = word_width(word[:length])
                        might_grow = w <= state["space_left"] and length < len(word)
                    else:
                        length = len(word)
                        might_grow = False
                    must_shrink = w > state["space_left"] and length > 0
                    while must_shrink or might_grow:
                        if must_shrink:
                            length -= 1
                            w = word_width(word[:length])
                            must_shrink = w > state["space_left"] and length > 0
                        else:
                            length += 1
                            w = word_width(word[:length])
                            must_shrink = w > state["space_left"] and length > 0
                            might_grow = w <= state["space_left"] and length < len(word)
                    if length == 0 and state["space_left"] == line_width:
                        length = 1
                    chunk_required = required or length < len(word)
                    on_word(word[:length], w, chunk_required, lbk_required)
                    lbk_required = False
                    word = word[length:]
                    w = word_width(word)
            else:
                on_word(word, w, required, last_required)
            last_pos = position
            last_break = (position, required)
            if stop:
                break
        if st["wc"] > 0:
            emit_line()
        self.x = start_x

    # _fragment ---------------------------------------------------------------------------------
    def _fragment(self, text: str, x: float, y: float, options: dict) -> None:
        text = text.replace("\n", "")
        if len(text) == 0:
            return
        align = options.get("align") or "left"
        if options.get("width"):
            if align == "right":
                x += options["lineWidth"] - self.width_of_string(re.sub(r"\s+$", "", text))
            elif align == "center":
                x += options["lineWidth"] / 2 - options["textWidth"] / 2
        dy = _ASCENDER * self._size
        y = self.page.height - y - dy
        face = self._face
        self.page.fonts.add(face.name)
        self._add("q\n" + f"1 0 0 -1 0 {_js(self.page.height)} cm")
        ops = ["BT", f"1 0 0 1 {num(x)} {num(y)} Tm", f"/{face.resource} {num(self._size)} Tf"]
        advances = face.advances(text)
        encoded = [_encode_char(ord(c)) for c in text]
        widths = [face.widths.get(ord(c), 0) for c in text]
        commands, last = [], 0

        def segment(cur: int) -> None:
            nonlocal last
            if last < cur:
                hex_text = "".join(encoded[last:cur])
                commands.append(f"<{hex_text}> {num(-(advances[cur - 1] - widths[cur - 1]))}")
            last = cur

        for i in range(len(text)):
            if advances[i] - widths[i] != 0:
                segment(i + 1)
        segment(len(text))
        if commands:
            ops.append(f"[{' '.join(commands)}] TJ")
        ops.append("ET")
        self._add("\n".join(ops))
        self._add("Q")

    # -- output ------------------------------------------------------------------------------
    def to_bytes(self) -> bytes:
        objects: list[bytes] = [b"", b""]

        def add(body: bytes) -> int:
            objects.append(body)
            return len(objects)

        fonts = {name: add(b"<< /Type /Font /BaseFont /%s /Subtype /Type1 /Encoding /WinAnsiEncoding >>"
                           % name.encode()) for name in _FONTS}
        images: dict[int, int] = {}
        for index, picture in enumerate(self._images, 1):
            extra = b""
            if picture.smask:
                mask = add(b"<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace"
                           b" /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length %d >>"
                           b"\nstream\n%s\nendstream" % (picture.width, picture.height,
                                                        len(picture.smask), picture.smask))
                extra = b" /SMask %d 0 R" % mask
            images[index] = add(
                b"<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /%s"
                b" /BitsPerComponent 8 /Filter /%s%s /Length %d >>\nstream\n%s\nendstream"
                % (picture.width, picture.height, picture.colorspace.encode(),
                   b"DCTDecode" if picture.kind == "jpeg" else b"FlateDecode", extra,
                   len(picture.data), picture.data))
        kids = []
        for page in self.pages:
            stream = zlib.compress("\n".join(page.ops).encode("latin-1", "replace"))
            content = add(b"<< /Length %d /Filter /FlateDecode >>\nstream\n%s\nendstream"
                          % (len(stream), stream))
            font_res = b" ".join(b"/%s %d 0 R" % (_FONTS[n][3].encode(), fonts[n])
                                 for n in sorted(page.fonts, key=lambda n: _FONTS[n][3]))
            image_res = b" ".join(b"/I%d %d 0 R" % (i, images[i]) for i in sorted(page.images))
            resources = (b"<< /ProcSet [/PDF /Text /ImageB /ImageC /ImageI] /Font << %s >>"
                         b" /XObject << %s >> >>" % (font_res, image_res))
            kids.append(add(b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %s %s] /Contents %d 0 R"
                            b" /Resources %s >>" % (num(A4[0]).encode(), num(A4[1]).encode(),
                                                    content, resources)))
        objects[0] = b"<< /Type /Catalog /Pages 2 0 R >>"
        objects[1] = b"<< /Type /Pages /Count %d /Kids [%s] >>" % (
            len(kids), b" ".join(b"%d 0 R" % k for k in kids))
        out, offsets = bytearray(b"%PDF-1.3\n%\xff\xff\xff\xff\n"), []
        for index, body in enumerate(objects, 1):
            offsets.append(len(out))
            out += b"%d 0 obj\n%s\nendobj\n" % (index, body)
        start = len(out)
        out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
        out += b"".join(b"%010d 00000 n \n" % offset for offset in offsets)
        out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (
            len(objects) + 1, start)
        return bytes(out)
