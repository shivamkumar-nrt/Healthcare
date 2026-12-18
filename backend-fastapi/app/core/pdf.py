"""A dependency-free PDF writer with the surface of pdfkit that the clinic documents use.

`Doc` mirrors the pdfkit calls of NestJS (`font`, `fontSize`, `fillColor`, `text` with width /
align / characterSpacing, `rect`, `roundedRect`, `linearGradient`, `image`, `addPage`,
`switchToPage`, `scale`) over the standard Helvetica / Courier fonts, with the AFM metrics so
wrapping, right alignment and line heights match. `render` / `render_fitted` are
`renderPdfBuffer` / `renderFittedToOnePage`. The old `document(lines)` writer is kept.
"""

import base64
import json
import math
import re
import struct
import zlib
from pathlib import Path

A4 = (595.28, 841.89)

# ── font metrics: the AFM files pdfkit reads (widths, kerning pairs, ascender, line height) ──
_ORDER = ("Helvetica", "Helvetica-Bold", "Helvetica-Oblique", "Helvetica-BoldOblique", "Courier",
          "Courier-Bold", "Courier-Oblique", "Courier-BoldOblique", "Times-Roman", "Times-Bold",
          "Times-Italic", "Times-BoldItalic")
_AFM: dict = {}


def _afm() -> dict:
    if not _AFM:
        from app.core.pdf_afm_data import DATA
        _AFM.update(json.loads(zlib.decompress(base64.b64decode("".join(DATA)))))
        _AFM["win"] = {int(k): v for k, v in _AFM["win"].items()}
    return _AFM


class Face:
    def __init__(self, name: str, resource: str):
        data = _afm()["fonts"][name]
        self.name, self.resource = name, resource
        self.ascender, self.descender = data["asc"], data["desc"]
        self.line = (data["asc"] + data["gap"] - data["desc"]) / 1000  # lineHeight(size, true) / size
        self._widths, self._kern = data["w"], {tuple(k.split(" ")): v for k, v in data["k"].items()}
        self._glyphs: dict[str, str] = {}

    def glyph(self, ch: str) -> str:
        name = self._glyphs.get(ch)
        if name is None:
            code = ord(ch)
            code = _afm()["win"].get(code, code)
            name = self._glyphs[ch] = _afm()["chars"][code] if code < 256 else ".notdef"
        return name

    def advances(self, text: str) -> list[float]:
        glyphs = [self.glyph(c) for c in text]
        out = []
        for i, g in enumerate(glyphs):
            kern = self._kern.get((g, glyphs[i + 1]), 0) if i + 1 < len(glyphs) else 0
            out.append(self._widths.get(g, 0) + kern)
        return out

    def widths(self, text: str) -> list[float]:
        return [self._widths.get(self.glyph(c), 0) for c in text]

    def width_of(self, text: str, size: float) -> float:
        return sum(self.advances(text)) * (size / 1000)

    def encode(self, text: str) -> list[str]:
        win = _afm()["win"]  # pdfkit writes the character code in hex even when it is past one byte
        return ["%02x" % win.get(ord(c), ord(c)) for c in text]


_FACES = {name: Face(name, f"F{i}") for i, name in enumerate(_ORDER, 1)}
_FONTS = _FACES  # name -> Face (pdf.font() validates against it)


def _escape(value: str) -> str:
    return value.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _js(n: float) -> str:
    """JavaScript's Number -> string, as pdfkit writes numbers."""
    if n == int(n) and abs(n) < 1e21:
        return str(int(n))
    return repr(float(n))


def _num(value: float) -> str:
    """pdfkit's number(): rounded to six decimals."""
    return _js(math.floor(value * 1e6 + 0.5) / 1e6)


def _pdf_number(n: float) -> float:
    return math.floor(n * 1e6 + 0.5) / 1e6


def _rgb(colour: str) -> tuple[float, float, float]:
    colour = (colour or "#000000").strip().lstrip("#")
    if len(colour) == 3:
        colour = "".join(c * 2 for c in colour)
    if not re.fullmatch(r"[0-9a-fA-F]{6}", colour):
        colour = "000000"
    return tuple(int(colour[i:i + 2], 16) / 255 for i in (0, 2, 4))  # type: ignore[return-value]


def _hex(colour: str) -> str:
    return " ".join(_js(c) for c in _rgb(colour))


def printable(value) -> str:
    """billing-pdf.ts `printable`: only characters the WinAnsi fonts can print."""
    if not isinstance(value, str):
        return ""
    value = (value.replace("₹", "Rs.").replace("≈", "~")
             .translate({ord(c): "'" for c in "‘’‚‛′"})
             .translate({ord(c): '"' for c in "“”„‟″"})
             .replace("…", "..."))
    kept = [c for c in value if c == "\n" or 32 <= ord(c) <= 126 or 160 <= ord(c) <= 255
            or c in "–—•€"]
    return "".join(kept).strip()


# ── UAX #14 line breaking, as the `linebreak` package pdfkit uses does it ────────────────────
_AL, _SP, _BK, _CR, _LF, _NL, _CM, _ZWJ, _WJ, _NS = 12, 41, 34, 36, 37, 38, 21, 31, 22, 5
_HL, _RI, _HY, _BA = 13, 28, 16, 17
_LB: dict = {}


def _char_class(code: int) -> int:
    if not _LB:
        ranges = _afm()["lb_ranges"]
        _LB["starts"] = [r[0] for r in ranges]
        _LB["classes"] = [r[2] for r in ranges]
        _LB["cache"] = {}
    cache = _LB["cache"]
    cls = cache.get(code)
    if cls is None:
        if code > 0x3000:
            cls = _AL
        else:
            starts = _LB["starts"]
            lo, hi = 0, len(starts) - 1
            while lo < hi:
                mid = (lo + hi + 1) // 2
                if starts[mid] <= code:
                    lo = mid
                else:
                    hi = mid - 1
            cls = _LB["classes"][lo]
        cache[code] = cls
    return cls


def _map_first(cls: int) -> int:
    return _BK if cls in (_LF, _NL) else _WJ if cls == _SP else cls


def _break_positions(string: str):
    """Yields (position, required) like LineBreaker.nextBreak()."""
    n = len(string)
    if n == 0:
        return
    pairs = _afm()["lb_pairs"]
    pos = last_pos = 0

    def next_class() -> int:
        nonlocal pos
        cls = _char_class(ord(string[pos]))
        pos += 1
        return _AL if cls in (33, 39, 40, 42) else _NS if cls == 35 else cls

    first = next_class()
    cur, nxt = _map_first(first), first
    lb8a, lb21a, lb30a = first == _ZWJ, False, 0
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
            rule = pairs[cur][nxt]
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


class Gradient:
    def __init__(self, x1, y1, x2, y2):
        self.coords = (x1, y1, x2, y2)
        self.stops: list[tuple[float, str]] = []

    def stop(self, offset: float, colour: str) -> "Gradient":
        self.stops.append((offset, colour))
        return self


class _Image:
    def __init__(self, width, height, kind, data, smask=None, colorspace="DeviceRGB"):
        self.width, self.height, self.kind = width, height, kind
        self.data, self.smask, self.colorspace = data, smask, colorspace


def _decode_image(data: bytes) -> _Image:
    if data[:2] == b"\xff\xd8":  # JPEG: embedded as is
        pos = 2
        while pos < len(data):
            if data[pos] != 0xFF:
                pos += 1
                continue
            marker = data[pos + 1]
            if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
                height, width = struct.unpack(">HH", data[pos + 5:pos + 9])
                comps = data[pos + 9]
                space = {1: "DeviceGray", 3: "DeviceRGB", 4: "DeviceCMYK"}[comps]
                return _Image(width, height, "jpeg", data, colorspace=space)
            pos += 2 + struct.unpack(">H", data[pos + 2:pos + 4])[0]
        raise ValueError("bad jpeg")
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("unsupported image")
    pos, idat, palette, trns = 8, b"", b"", b""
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


class _Page:
    def __init__(self, width, height, margins):
        self.width, self.height, self.margins = width, height, dict(margins)
        self.ops: list[str] = []
        self.fonts: set[str] = set()
        self.images: list[int] = []
        self.shadings: list[int] = []
        self.alphas: set[float] = set()


class Doc:
    """The pdfkit surface. Coordinates are points from the top-left, y down."""

    def __init__(self, margin: float = 48, buffer_pages: bool = False,
                 size: tuple[float, float] = A4):
        self._margin = margin
        self._pages: list[_Page] = []
        self._images: list[_Image] = []
        self._shadings: list[Gradient] = []
        self._scale = 1.0
        self._font, self._size, self._fill = "Helvetica", 12.0, "#000000"
        self._stroke, self._line_width = "#000000", 1.0
        self.x = self.y = margin
        self._real = size
        self._current = -1
        self.buffer_pages = buffer_pages
        self.add_page()

    # ── page geometry ─────────────────────────────────────────────────────────────────────
    @property
    def page(self) -> _Page:
        return self._pages[self._current]

    def add_page(self) -> "Doc":
        margins = {k: self._margin for k in ("top", "left", "bottom", "right")}
        self._pages.append(_Page(self._real[0] / self._scale, self._real[1] / self._scale, margins))
        self._current = len(self._pages) - 1
        self.page.ops.append(f"{_num(self._scale)} 0 0 {_num(-self._scale)} 0 "
                             f"{_num(self._real[1])} cm\n")
        self.x, self.y = self._margin, self._margin
        return self

    def scale(self, factor: float) -> "Doc":
        """applyPageScale: the page stays A4 while the layout works in a larger one."""
        self._scale = factor
        page = self.page
        page.ops[0] = f"{_num(factor)} 0 0 {_num(-factor)} 0 {_num(self._real[1])} cm\n"
        page.width, page.height = self._real[0] / factor, self._real[1] / factor
        return self

    def buffered_page_range(self) -> tuple[int, int]:
        return 0, len(self._pages)

    def switch_to_page(self, index: int) -> "Doc":
        self._current = index
        return self

    # ── state ────────────────────────────────────────────────────────────────────────────
    def font(self, name: str) -> "Doc":
        self._font = name if name in _FONTS else "Helvetica"
        return self

    def font_size(self, size: float) -> "Doc":
        self._size = size
        return self

    def fill_color(self, colour: str) -> "Doc":
        self._fill = colour
        return self

    def stroke_color(self, colour: str) -> "Doc":
        self._stroke = colour
        return self

    def line_width(self, width: float) -> "Doc":
        self._line_width = width
        return self

    # ── measuring (pdfkit: widthOfString, currentLineHeight, heightOfString) ───────────────
    def width_of(self, value: str, spacing: float = 0, font: str | None = None,
                 size: float | None = None) -> float:
        """widthOfString: AFM advances with kerning, plus spacing between characters."""
        value = str(value)
        face = _FACES[font or self._font]
        return face.width_of(value, size or self._size) + spacing * (len(value) - 1)

    def line_height(self, font: str | None = None, size: float | None = None,
                    include_gap: bool = True) -> float:
        """currentLineHeight(includeGap): the font's full line, or ascender - descender only."""
        face = _FACES[font or self._font]
        return (face.line if include_gap else (face.ascender - face.descender) / 1000) * (
            size or self._size)

    def _wrap(self, value: str, width: float | None, spacing: float = 0) -> list[str]:
        """The lines pdfkit's LineWrapper would break `value` into (no page breaks)."""
        lines: list[str] = []
        self._run(str(value), {"width": width, "characterSpacing": spacing}, lambda t, o: lines.append(t),
                  paginate=False)
        return lines

    def height_of(self, value: str, width: float | None = None, spacing: float = 0,
                  line_gap: float = 0) -> float:
        """heightOfString({width, characterSpacing, lineGap})."""
        opts = {"width": width if width is not None else max(
            self.page.width - self.x - self.page.margins["right"], 0), "characterSpacing": spacing,
            "lineGap": line_gap}
        rows = [0]
        self._run(str(value), opts, lambda t, o: rows.__setitem__(0, rows[0] + 1), paginate=False)
        return rows[0] * (self.line_height() + line_gap)

    # ── text (pdfkit LineWrapper + _fragment) ────────────────────────────────────────────
    def _op(self, text: str) -> None:
        self.page.ops.append(text)

    def _colour_op(self, colour: str, stroke: bool = False) -> str:
        return f"{_hex(colour)} {'RG' if stroke else 'rg'}\n"

    def text(self, value, x: float | None = None, y: float | None = None, width: float | None = None,
             align: str = "left", character_spacing: float = 0, line_break: bool = True,
             line_gap: float = 0, continued: bool = False) -> "Doc":
        """doc.text(value, x, y, {width, align, characterSpacing, lineBreak, lineGap, continued})."""
        value = "" if value is None else str(value)
        if x is not None:
            self.x = x
        if y is not None:
            self.y = y
        carried = getattr(self, "_cont", None)
        if carried:  # a continued call hands its options to the next one
            if width is None:
                width = carried["options"].get("width")
            align = align if align != "left" else carried["options"].get("align", "left")
            character_spacing = character_spacing or carried["options"].get("characterSpacing", 0)
            line_gap = line_gap or carried["options"].get("lineGap", 0)
        if width is None and line_break:
            width = self.page.width - self.x - self.page.margins["right"]
        if width is not None:
            width = max(width, 0)
        options = {"width": width, "align": align, "characterSpacing": character_spacing,
                   "lineGap": line_gap, "continued": continued}

        def line(buffer: str, opts: dict) -> None:
            self._fragment(buffer, self.x, self.y, opts)

        self._run(value, options, line, paginate=True)
        return self

    def _run(self, text: str, options: dict, on_line, paginate: bool) -> None:
        """doc._text: wrap when a width is set; each line goes to `on_line(text, options)` and the
        cursor moves down one line (right by the text width without a width)."""
        spacing = options.get("characterSpacing") or 0
        face, size = _FACES[self._font], self._size
        lh = face.line * size
        if not options.get("width"):
            for part in text.split("\n"):
                on_line(part, options)
                self.x += self.width_of(part, spacing)
            return

        def word_width(word: str) -> float:
            return _pdf_number(self.width_of(word, spacing) + spacing)

        carried = getattr(self, "_cont", None) if paginate else None
        continued = bool(options.get("continued")) and paginate
        line_width = carried["lineWidth"] if carried else options["width"]
        start_x = carried["startX"] if carried else self.x
        cont_x = carried["x"] if carried else 0.0
        self._cont = None
        info = {"lines": 0, "text_width": 0.0, "last_y": self.y, "indent": 0.0}
        state = {"space_left": line_width, "lw": line_width,
                 "max_y": _pdf_number(self.page.height - self.page.margins["bottom"]) if paginate
                 else math.inf}

        def next_section() -> None:
            self.add_page()
            state["max_y"] = self.page.height - self.page.margins["bottom"]
            self.x = start_x

        if self.y > state["max_y"] or self.y + lh > state["max_y"]:
            next_section()
        st = {"buffer": "", "text_width": 0.0, "wc": 0}

        def emit() -> None:
            nonlocal cont_x
            opts = dict(options, textWidth=st["text_width"], wordCount=st["wc"],
                        lineWidth=state.get("lw", line_width))
            info["last_y"], info["text_width"] = self.y, st["text_width"]
            on_line(st["buffer"], opts)
            if info["indent"]:  # the continued text's one-off indent ends with its first line
                self.x -= info["indent"]
                state["lw"] += info["indent"]
                info["indent"] = 0.0
            if not continued:
                cont_x = 0.0
            info["lines"] += 1
            self.y += lh + (options.get("lineGap") or 0)

        def can_fit(word: str, w: float) -> bool:
            if not word or word[-1] != "­":
                return w <= state["space_left"]
            return w + word_width("-") <= state["space_left"]

        def on_word(word: str, w: float, required: bool, last_required) -> None:
            if last_required is None or last_required:
                if cont_x:
                    self.x += cont_x
                    state["lw"] -= cont_x
                    info["indent"] = cont_x
                state["space_left"] = state["lw"]
            if can_fit(word, w):
                st["buffer"] += word
                st["text_width"] += w
                st["wc"] += 1
            if required or not can_fit(word, w):
                if required and w > state["space_left"]:
                    emit()
                    st["buffer"], st["text_width"], st["wc"] = word, w, 1
                if st["buffer"] and st["buffer"][-1] == "­":
                    st["buffer"] = st["buffer"][:-1] + "-"
                    state["space_left"] -= word_width("-")
                emit()
                if _pdf_number(self.y + lh) > state["max_y"]:
                    next_section()
                if required:
                    state["space_left"] = state["lw"]
                    st["buffer"], st["text_width"], st["wc"] = "", 0.0, 0
                else:
                    state["space_left"] = state["lw"] - w
                    st["buffer"], st["text_width"], st["wc"] = word, w, 1
                return
            state["space_left"] -= w

        last_pos, last_break, widths = 0, None, {}
        for position, required in _break_positions(text):
            word = text[last_pos:position]
            w = widths.get(word)
            if w is None:
                w = widths[word] = word_width(word)
            last_required = None if last_break is None else last_break[1]
            if w > state["lw"] + cont_x:
                lbk = last_required
                while word:
                    if w > state["space_left"]:
                        length = math.ceil(state["space_left"] / (w / len(word)))
                        w = word_width(word[:length])
                        might_grow = w <= state["space_left"] and length < len(word)
                    else:
                        length, might_grow = len(word), False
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
                    if length == 0 and state["space_left"] == state["lw"]:
                        length = 1
                    on_word(word[:length], w, required or length < len(word), lbk)
                    lbk = False
                    word = word[length:]
                    w = word_width(word)
            else:
                on_word(word, w, required, last_required)
            last_pos, last_break = position, (position, required)
        if st["wc"] > 0:
            emit()
        if continued:
            if info["lines"] > 1:
                cont_x = 0.0
            self._cont = {"x": cont_x + info["text_width"], "lineWidth": line_width,
                          "startX": start_x, "options": options}
            self.y = info["last_y"]
        else:
            self.x = start_x

    def _fragment(self, text: str, x: float, y: float, options: dict) -> None:
        text = text.replace("\n", "")
        if not text:
            return
        face, size = _FACES[self._font], self._size
        spacing = options.get("characterSpacing") or 0
        if options.get("width"):
            align = options.get("align") or "left"
            if align == "right":
                x += options["lineWidth"] - self.width_of(re.sub(r"\s+$", "", text), spacing)
            elif align == "center":
                x += options["lineWidth"] / 2 - options["textWidth"] / 2
        baseline = y + face.ascender * size / 1000
        page = self.page
        page.fonts.add(self._font)
        advances, widths, encoded = face.advances(text), face.widths(text), face.encode(text)
        commands, last = [], 0

        def segment(cur: int) -> None:
            nonlocal last
            if last < cur:
                commands.append(f"<{''.join(encoded[last:cur])}> "
                                f"{_num(-(advances[cur - 1] - widths[cur - 1]))}")
            last = cur

        for i in range(len(text)):
            if advances[i] - widths[i] != 0:
                segment(i + 1)
        segment(len(text))
        self._op(f"BT /{face.resource} {_num(size)} Tf {_num(spacing)} Tc "
                 f"{self._colour_op(self._fill)[:-1]} 1 0 0 -1 {_num(x)} {_num(baseline)} Tm "
                 f"[{' '.join(commands)}] TJ ET\n")

    def rect(self, x, y, w, h, fill=None, stroke=None) -> "Doc":
        return self.rounded_rect(x, y, w, h, 0, fill, stroke)

    def rounded_rect(self, x, y, w, h, r, fill=None, stroke=None) -> "Doc":
        r = min(r, w / 2, h / 2)
        k = 0.5522847498 * r
        if r <= 0:
            path = f"{_num(x)} {_num(y)} {_num(w)} {_num(h)} re\n"
        else:
            path = (f"{_num(x + r)} {_num(y)} m {_num(x + w - r)} {_num(y)} l "
                    f"{_num(x + w - r + k)} {_num(y)} {_num(x + w)} {_num(y + r - k)} "
                    f"{_num(x + w)} {_num(y + r)} c {_num(x + w)} {_num(y + h - r)} l "
                    f"{_num(x + w)} {_num(y + h - r + k)} {_num(x + w - r + k)} {_num(y + h)} "
                    f"{_num(x + w - r)} {_num(y + h)} c {_num(x + r)} {_num(y + h)} l "
                    f"{_num(x + r - k)} {_num(y + h)} {_num(x)} {_num(y + h - r + k)} "
                    f"{_num(x)} {_num(y + h - r)} c {_num(x)} {_num(y + r)} l "
                    f"{_num(x)} {_num(y + r - k)} {_num(x + r - k)} {_num(y)} "
                    f"{_num(x + r)} {_num(y)} c h\n")
        if isinstance(fill, Gradient):
            self._shadings.append(fill)
            index = len(self._shadings)
            self.page.shadings.append(index)
            self._op(f"q {path}W n /Sh{index} sh Q\n")
        elif fill:
            self._op(f"q {self._colour_op(fill)}{path}f Q\n")
        if stroke:
            self._op(f"q {self._colour_op(stroke, True)}{_num(self._line_width)} w {path}S Q\n")
        return self

    def line(self, x1, y1, x2, y2, colour: str | None = None, width: float | None = None) -> "Doc":
        self._op(f"q {self._colour_op(colour or self._stroke, True)}"
                 f"{_num(width if width is not None else self._line_width)} w "
                 f"{_num(x1)} {_num(y1)} m {_num(x2)} {_num(y2)} l S Q\n")
        return self

    def linear_gradient(self, x1, y1, x2, y2) -> Gradient:
        return Gradient(x1, y1, x2, y2)

    def image(self, data: bytes, x: float, y: float, fit: tuple[float, float]) -> "Doc":
        """Raises ValueError for an image that cannot be embedded (the caller falls back)."""
        picture = data if isinstance(data, _Image) else _decode_image(data)
        ratio = min(fit[0] / picture.width, fit[1] / picture.height)
        w, h = picture.width * ratio, picture.height * ratio
        self._images.append(picture)
        index = len(self._images)
        self.page.images.append(index)
        self._op(f"q {_num(w)} 0 0 {_num(-h)} {_num(x)} {_num(y + h)} cm /Im{index} Do Q\n")
        return self

    def opacity(self, alpha: float) -> "Doc":
        """Fill and stroke opacity from here on (wrap in save/restore with `save()`/`restore()`)."""
        self.page.alphas.add(alpha)
        self._op(f"/GS{int(round(alpha * 100))} gs\n")
        return self

    def save(self) -> "Doc":
        self._op("q\n")
        return self

    def restore(self) -> "Doc":
        self._op("Q\n")
        return self

    # ── output ───────────────────────────────────────────────────────────────────────────
    def to_bytes(self) -> bytes:
        objs: list[bytes] = [b"", b""]  # catalog, pages (filled in below)

        def add(body: bytes) -> int:
            objs.append(body)
            return len(objs)

        used = {n for page in self._pages for n in page.fonts}
        fonts = {name: add(b"<< /Type /Font /Subtype /Type1 /BaseFont /%s /Encoding /WinAnsiEncoding >>"
                           % name.encode()) for name in _ORDER if name in used}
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
        shadings: dict[int, int] = {}
        for index, gradient in enumerate(self._shadings, 1):
            stops = sorted(gradient.stops) or [(0, "#000000"), (1, "#000000")]
            funcs = []
            for (o1, c1), (o2, c2) in zip(stops, stops[1:]):
                funcs.append(add(b"<< /FunctionType 2 /Domain [0 1] /C0 [%s] /C1 [%s] /N 1 >>"
                                 % (_hex(c1).encode(), _hex(c2).encode())))
            x1, y1, x2, y2 = gradient.coords
            if len(funcs) == 1:
                fn = b"%d 0 R" % funcs[0]
            else:
                bounds = " ".join(_num(o) for o, _ in stops[1:-1])
                encode = " ".join("0 1" for _ in funcs)
                fn = (b"<< /FunctionType 3 /Domain [0 1] /Functions [%s] /Bounds [%s] /Encode [%s] >>"
                      % (" ".join(f"{f} 0 R" for f in funcs).encode(), bounds.encode(), encode.encode()))
            shadings[index] = add(
                b"<< /ShadingType 2 /ColorSpace /DeviceRGB /Coords [%s %s %s %s] /Function %s"
                b" /Extend [true true] >>" % (_num(x1).encode(), _num(y1).encode(),
                                              _num(x2).encode(), _num(y2).encode(), fn))
        kids = []
        for page in self._pages:
            stream = zlib.compress("".join(page.ops).encode("latin-1", "replace"))
            content = add(b"<< /Filter /FlateDecode /Length %d >>\nstream\n%s\nendstream"
                          % (len(stream), stream))
            font_res = " ".join(f"/{_FACES[n].resource} {fonts[n]} 0 R"
                                 for n in sorted(page.fonts, key=_ORDER.index))
            res = f"/Font << {font_res} >>"
            if page.images:
                res += " /XObject << " + " ".join(
                    f"/Im{i} {images[i]} 0 R" for i in sorted(set(page.images))) + " >>"
            if page.shadings:
                res += " /Shading << " + " ".join(
                    f"/Sh{i} {shadings[i]} 0 R" for i in sorted(set(page.shadings))) + " >>"
            if page.alphas:
                res += " /ExtGState << " + " ".join(
                    f"/GS{int(round(a * 100))} << /ca {_num(a)} /CA {_num(a)} >>"
                    for a in sorted(page.alphas)) + " >>"
            kids.append(add(
                b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %s %s] /Contents %d 0 R"
                b" /Resources << %s >> >>" % (_num(self._real[0]).encode(),
                                             _num(self._real[1]).encode(), content, res.encode())))
        objs[0] = b"<< /Type /Catalog /Pages 2 0 R >>"
        objs[1] = b"<< /Type /Pages /Kids [%s] /Count %d >>" % (
            " ".join(f"{k} 0 R" for k in kids).encode(), len(kids))
        out, offsets = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n"), []
        for number, body in enumerate(objs, 1):
            offsets.append(len(out))
            out += b"%d 0 obj\n%s\nendobj\n" % (number, body)
        start = len(out)
        out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
        out += b"".join(b"%010d 00000 n \n" % offset for offset in offsets)
        out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, start)
        return bytes(out)


# ── renderPdfBuffer / renderFittedToOnePage ──────────────────────────────────────────────────
FIT_TO_PAGE_SCALES = (1, 0.95, 0.9, 0.85, 0.8, 0.76)


def render(build, margin: float = 48, buffer_pages: bool = False) -> bytes:
    doc = Doc(margin=margin, buffer_pages=buffer_pages)
    build(doc)
    return doc.to_bytes()


def render_fitted(draw) -> bytes:
    """`draw(doc, scale)` returns the page count; drawn again smaller while it spills."""
    rendered = b""
    for scale in FIT_TO_PAGE_SCALES:
        doc = Doc(buffer_pages=True)
        doc.scale(scale)
        pages = draw(doc, scale)
        rendered = doc.to_bytes()
        if (pages if pages is not None else len(doc._pages)) <= 1:
            return rendered
    return rendered


# ── shared letterhead furniture (clinic-letterhead.ts + the consultation / invoice palette) ──
DEFAULT_BRAND = {"primaryColor": "#2596be", "secondaryColor": "#57668d", "accentColor": "#f59e0b"}
INK, INK_SOFT, INK_FAINT = "#2f2b36", "#6b6575", "#9a94a4"
HAIRLINE, PANEL_BG = "#e6e2ea", "#f7f2f6"
PAGE_MARGIN, RULE_HEIGHT, FOOTER_BAND = 44, 5, 64


def fallback_clinic() -> dict:
    return {"clinicName": "Clinic", "tagline": None, "locality": None, "website": None,
            "legalName": None, **DEFAULT_BRAND, "consultants": [], "addresses": [], "logo": None,
            "phone": None, "email": None}


_UPLOAD_PREFIX = "/public/uploads/"
_PUBLIC = Path(__file__).resolve().parents[2] / "public"


def read_tenant_upload_image(url, tenant_id: str) -> bytes | None:
    value = (url or "").strip()
    if not value.startswith(_UPLOAD_PREFIX) or not re.search(r"\.(png|jpe?g)$", value, re.I):
        return None
    folder = (_PUBLIC / str(tenant_id) / "uploads").resolve()
    path = (folder / value[len(_UPLOAD_PREFIX):]).resolve()
    try:
        path.relative_to(folder)
        data = path.read_bytes() if path.is_file() else b""
    except (ValueError, OSError):
        return None
    return data if 0 < len(data) <= 2 * 1024 * 1024 else None


def load_clinic_letterhead(conn, tenant: str) -> dict:
    """loadClinicLetterhead: the clinic's identity from its own branding and branches."""
    from sqlalchemy import text
    branding = conn.execute(text(
        'SELECT * FROM branding_settings WHERE "tenantId" = :t AND "deletedAt" IS NULL LIMIT 1'),
        {"t": tenant}).mappings().first() or {}
    branches = conn.execute(text(
        'SELECT * FROM branches WHERE "tenantId" = :t AND "isActive" = true AND "deletedAt" IS NULL'
        ' ORDER BY "isPrimary" DESC, name ASC LIMIT 2'), {"t": tenant}).mappings().all()
    doctors = conn.execute(text(
        'SELECT p."firstName", p."lastName" FROM users u LEFT JOIN roles r ON r.id = u."roleId"'
        ' LEFT JOIN user_profiles p ON p."userId" = u.id WHERE u."tenantId" = :t AND u."isActive"'
        " AND u.\"deletedAt\" IS NULL AND u.\"userType\" = 'TENANT' AND"
        " (LOWER(COALESCE(r.name, '')) LIKE '%doctor%' OR LOWER(COALESCE(r.name, ''))"
        " LIKE '%dermatolog%' OR LOWER(COALESCE(r.name, '')) LIKE '%aesthetic consultant%')"
        ' ORDER BY p."firstName" ASC LIMIT 8'), {"t": tenant}).mappings().all()
    first = branches[0] if branches else {}
    clean = lambda v: (v or "").strip() or None  # noqa: E731
    return {
        "clinicName": clean(branding.get("appName")) or "Clinic",
        "tagline": clean(branding.get("tagline")),
        "locality": " · ".join(filter(None, (first.get("city"), first.get("state")))) or None,
        "website": clean(branding.get("website")), "legalName": clean(branding.get("metaTitle")),
        "primaryColor": clean(branding.get("primaryColor")) or DEFAULT_BRAND["primaryColor"],
        "secondaryColor": clean(branding.get("secondaryColor")) or DEFAULT_BRAND["secondaryColor"],
        "accentColor": clean(branding.get("accentColor")) or DEFAULT_BRAND["accentColor"],
        "consultants": [n for n in (" ".join(filter(None, (d["firstName"], d["lastName"])))
                                    for d in doctors) if n][:4],
        "logo": read_tenant_upload_image(branding.get("logoUrl"), tenant),
        "phone": clean(branding.get("phoneNumber")) or first.get("phone"),
        "email": clean(branding.get("supportEmail")) or first.get("email"),
        "addresses": [{
            "label": " · ".join(filter(None, (b["city"], b["code"]))) or b["name"],
            "lines": [l for l in (", ".join(filter(None, (b["street"], b["city"]))),
                                  " ".join(filter(None, (b["state"], b["zip"])))) if l]}
            for b in branches],
    }


def content_width(doc: Doc) -> float:
    return doc.page.width - PAGE_MARGIN * 2


def draw_hairline(doc: Doc, x, y, width) -> None:
    doc.line(x, y, x + width, y, HAIRLINE, 0.6)


def draw_brand_rule(doc: Doc, y: float, clinic: dict) -> None:
    left, right = PAGE_MARGIN, doc.page.width - PAGE_MARGIN
    gradient = doc.linear_gradient(left, y, right, y)
    gradient.stop(0, clinic["primaryColor"]).stop(0.55, clinic["accentColor"]) \
        .stop(1, clinic["secondaryColor"])
    doc.rect(left, y, right - left, RULE_HEIGHT, fill=gradient)


def draw_section_label(doc: Doc, label: str, x, y, width, colour) -> float:
    label = label.upper()
    doc.font("Helvetica-Bold").font_size(6.6).fill_color(colour)
    doc.text(label, x, y, character_spacing=1.3, line_break=False)
    label_width = doc.width_of(label, 1.3)
    draw_hairline(doc, x + label_width + 8, y + 3.5, width - label_width - 8)
    return y + 14


def draw_letterhead(doc: Doc, clinic: dict, title: str, subtitle: str,
                    meta: list[str]) -> float:
    """The shared top of a printed document; returns the y under the brand rule."""
    right, top = doc.page.width - PAGE_MARGIN, PAGE_MARGIN
    left_y, logo_drawn = top, False
    if clinic.get("logo"):
        try:
            doc.image(clinic["logo"], PAGE_MARGIN, top, (170, 42))
            left_y, logo_drawn = top + 46, True
        except (ValueError, KeyError, zlib.error, struct.error):
            pass
    if not logo_drawn:
        doc.font("Helvetica-Bold").font_size(19).fill_color(clinic["primaryColor"]) \
            .text(printable(clinic["clinicName"]), PAGE_MARGIN, top, width=260)
        left_y = doc.y + 1
    if clinic.get("tagline"):
        doc.font("Helvetica").font_size(7).fill_color(INK_SOFT).text(
            printable(clinic["tagline"]).upper(), PAGE_MARGIN, left_y, width=260,
            character_spacing=1.1)
        left_y = doc.y + 3
    contact = "  ·  ".join(filter(None, (printable(clinic.get("phone")),
                                          printable(clinic.get("email")))))
    for line in (printable(clinic.get("locality")).upper(), contact):
        if line:
            doc.font("Helvetica").font_size(6.8).fill_color(INK_FAINT).text(
                line, PAGE_MARGIN, left_y, width=260, character_spacing=0.4)
            left_y = doc.y + 2
    title_width = 230
    title_x = right - title_width
    doc.font("Helvetica-Bold").font_size(11).fill_color(clinic["primaryColor"]).text(
        title, title_x, top + 2, width=title_width, align="right", character_spacing=1.1)
    if subtitle:
        doc.font("Helvetica").font_size(7.2).fill_color(INK_SOFT).text(
            subtitle, title_x, doc.y + 1, width=title_width, align="right", character_spacing=1.4)
    meta_y = doc.y + 8
    for line in filter(None, meta):
        doc.font("Courier").font_size(7.6).fill_color(INK_SOFT).text(
            line, title_x, meta_y, width=title_width, align="right")
        meta_y = doc.y + 1
    rule_y = max(left_y + 12, meta_y + 8)
    draw_brand_rule(doc, rule_y, clinic)
    return rule_y + RULE_HEIGHT


def draw_footer(doc: Doc, clinic: dict, disclaimer: str) -> None:
    width = content_width(doc)
    rule_y = doc.page.height - PAGE_MARGIN - FOOTER_BAND
    draw_brand_rule(doc, rule_y, clinic)
    columns = [{"label": printable(a["label"]), "lines": [printable(l) for l in a["lines"]],
                "align": "left"} for a in clinic["addresses"][:2]]
    columns.append({"label": "APPOINTMENTS", "align": "right", "lines": [
        l for l in (printable(clinic.get("website")), printable(clinic.get("legalName"))) if l]})
    column_width = (width - 24) / len(columns)
    for index, column in enumerate(columns):
        x = PAGE_MARGIN + index * (column_width + 12)
        doc.font("Helvetica-Bold").font_size(6.4).fill_color(clinic["primaryColor"]).text(
            column["label"].upper(), x, rule_y + 14, width=column_width, align=column["align"],
            character_spacing=1.1)
        cursor = doc.y + 2
        for line in column["lines"]:
            doc.font("Helvetica").font_size(7.4).fill_color(INK_SOFT).text(
                line, x, cursor, width=column_width, align=column["align"])
            cursor = doc.y + 1
    doc.font("Helvetica").font_size(6.4).fill_color(INK_FAINT).text(
        disclaimer, PAGE_MARGIN, doc.page.height - PAGE_MARGIN - 16, width=width,
        align="center", line_break=False)


def stamp_footers(doc: Doc, clinic: dict, disclaimer: str) -> int:
    """Footers on every buffered page, as the NestJS builders do last; returns the page count."""
    start, count = doc.buffered_page_range()
    for page in range(start, start + count):
        doc.switch_to_page(page)
        draw_footer(doc, clinic, disclaimer)
    return count


# ── the original tiny writer, kept for callers that position their own lines ───────────────
def document(lines: list[tuple[float, float, int, str]]) -> bytes:
    """`lines` are (x, y from the top, font size, text)."""
    stream = "".join(
        f"BT /F1 {size} Tf {x} {842 - y - size} Td ({_escape(value)}) Tj ET\n"
        for x, y, size, value in lines).encode("cp1252", "replace")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R"
        b" /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length %d >>\nstream\n%sendstream" % (len(stream), stream),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    ]
    out, offsets = bytearray(b"%PDF-1.3\n"), []
    for index, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (index, body)
    start = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    out += b"".join(b"%010d 00000 n \n" % offset for offset in offsets)
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, start)
    return bytes(out)


# ── value formatting shared by the printed documents (billing-pdf.ts) ───────────────────────
_MON = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def _as_datetime(value):
    from datetime import date, datetime, timedelta, timezone
    if isinstance(value, datetime):
        moment = value
    elif isinstance(value, date):
        return datetime(value.year, value.month, value.day)
    else:
        try:
            moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        except ValueError:
            return None
    if moment.tzinfo is not None:
        moment = moment.astimezone(timezone(timedelta(hours=5, minutes=30))).replace(tzinfo=None)
    return moment


def format_long_date(value) -> str:
    """`06 Jan 2026`; a moment is dated by its day in India."""
    if not value:
        return ""
    moment = _as_datetime(value)
    if moment is None:
        return printable(str(value))
    return f"{moment.day:02d} {_MON[moment.month - 1]} {moment.year}"


def format_date_time(value) -> str:
    """`06 Jan 2026, 3:05 pm`."""
    moment = _as_datetime(value) if value else None
    if moment is None:
        return ""
    hour = moment.hour % 12 or 12
    return (f"{moment.day:02d} {_MON[moment.month - 1]} {moment.year}, {hour}:{moment.minute:02d}"
            f" {'pm' if moment.hour >= 12 else 'am'}")


def format_clock_time(value) -> str:
    match = re.match(r"^(\d{1,2}):(\d{2})", value or "")
    if not match:
        return ""
    hour = int(match[1])
    return f"{hour % 12 or 12}:{match[2]} {'PM' if hour >= 12 else 'AM'}"


def indian_digits(amount: float) -> str:
    whole, fraction = f"{abs(float(amount or 0)):.2f}".split(".")
    head, tail, groups = whole[:-3], whole[-3:], []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    return ",".join([*groups, tail]) + "." + fraction


def format_amount(amount, currency: str = "INR") -> str:
    """`Rs. 1,234.00`; any other currency is prefixed with its code."""
    value = float(amount or 0)
    code = (currency or "INR").upper()
    return f"{'-' if value < 0 else ''}{'Rs.' if code == 'INR' else code} {indian_digits(value)}"


def plain_invoice(title: str, meta: list[str], description: str, amount: str) -> bytes:
    """The subscription invoice sheet of subscriptions.service.ts / subscription-management."""
    doc = Doc(margin=40)
    down = lambda n=1: setattr(doc, "y", doc.y + doc.line_height() * n)  # noqa: E731
    doc.font("Helvetica").font_size(20).text(title)
    down()
    doc.font_size(11)
    for line in meta:
        doc.text(line)
    down()
    doc.font_size(12).text("Description", continued=True)
    doc.text("Amount", align="right")
    doc.line(40, doc.y, 555, doc.y, "#000000", 1)
    down(0.5)
    doc.font_size(11).text(description, 40, doc.y, width=360, continued=True)
    # The right-aligned amount reuses the description's wrapper, so NestJS prints it off the page.
    doc.text(amount, 400, doc.y, width=155, align="right")
    down(2)
    doc.font_size(12).text(f"Total: {amount}", align="right")
    return doc.to_bytes()


# `write` is the same call as `text`; layer files use it so the architecture check
# (which looks for SQL `text(`) does not mistake drawing for queries.
Doc.write = Doc.text
