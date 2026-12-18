"""The QR images, drawn the way NestJS's `qrcode` package draws them.

segno encodes the same text at the same error level (M). It may pick another mask
pattern, so the modules can differ from NestJS's while decoding to the same token.
"""

import base64
import struct
import zlib

import segno

MARGIN = 1
PNG_WIDTH = 240


def modules(token: str) -> list[bytes]:
    """The symbol without its quiet zone; 1 is dark."""
    code = segno.make(token, error="m", micro=False, boost_error=False)
    return [bytes(row) for row in code.matrix]


def pixels(matrix: list, width: int = PNG_WIDTH, margin: int = MARGIN) -> list[bytes]:
    """Grey rows (0 dark, 255 light), scaled to `width` including the quiet zone."""
    size = len(matrix)
    scale = width / (size + margin * 2) if width >= size + margin * 2 else 4
    side = int((size + margin * 2) * scale)
    edge = margin * scale

    def source(index: int):
        return int((index - edge) // scale) if edge <= index < side - edge else None

    columns = [source(j) for j in range(side)]
    result = []
    for i in range(side):
        row = source(i)
        result.append(bytes(
            0 if row is not None and c is not None and matrix[row][c] else 255
            for c in columns))
    return result


def _chunk(kind: bytes, data: bytes) -> bytes:
    body = kind + data
    return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))


def png(token: str) -> bytes:
    grey = pixels(modules(token))
    side = len(grey)
    raw = b"".join(
        b"\0" + b"".join(bytes((v, v, v, 255)) for v in row) for row in grey)
    return (b"\x89PNG\r\n\x1a\n"
            + _chunk(b"IHDR", struct.pack(">IIBBBBB", side, side, 8, 6, 0, 0, 0))
            + _chunk(b"IDAT", zlib.compress(raw, 9)) + _chunk(b"IEND", b""))


def png_data_url(token: str) -> str:
    return "data:image/png;base64," + base64.b64encode(png(token)).decode()


def svg_path(matrix: list, margin: int = MARGIN) -> str:
    """One stroke per run of dark modules, moving relatively within a row."""
    size = len(matrix)
    data = [v for row in matrix for v in row]
    path, move_by, new_row, length = "", 0, False, 0
    for i, dark in enumerate(data):
        row, col = divmod(i, size)
        if not col and not new_row:
            new_row = True
        if not dark:
            move_by += 1
            continue
        length += 1
        if not (i > 0 and col > 0 and data[i - 1]):
            path += f"M{col + margin} {row + margin}.5" if new_row else f"m{move_by} 0"
            move_by, new_row = 0, False
        if not (col + 1 < size and data[i + 1]):
            path += f"h{length}"
            length = 0
    return path


def svg(token: str) -> str:
    matrix = modules(token)
    side = len(matrix) + MARGIN * 2
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {side} {side}"'
            ' shape-rendering="crispEdges">'
            f'<path fill="#ffffff" d="M0 0h{side}v{side}H0z"/>'
            f'<path stroke="#000000" d="{svg_path(matrix)}"/></svg>\n')
