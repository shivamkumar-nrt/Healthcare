"""CSV/XLSX import and template helpers. Port of tabular-import.util.ts."""

import base64
import io
import re
from datetime import date, datetime, time, timedelta

import openpyxl
from fastapi import Request

from app.core.xlsx_sheetjs import build_xlsx
from app.common.filters.errors import ApiError, bad_request

MAX_FILE_BYTES = 10 * 1024 * 1024
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


async def read_upload(request: Request) -> tuple[str, bytes]:
    if not request.headers.get("content-type", "").startswith("multipart/"):
        raise bad_request("Request is not multipart")
    form = await request.form()
    for _, part in form.multi_items():
        if getattr(part, "filename", None):
            data = await part.read(MAX_FILE_BYTES + 1)
            if len(data) > MAX_FILE_BYTES:
                raise ApiError(413, "request file too large")
            return part.filename, data
    raise bad_request("No file uploaded")


def text_of(value) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    if isinstance(value, date):
        return value.isoformat()[:10]
    return str(value)


_JS_SPACE = " \t\n\r\x0b\x0c\xa0\ufeff\u2028\u2029\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u202f\u205f\u3000"
_DECIMAL = re.compile(r"[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?")


def _js_number(text: str) -> float:
    """JavaScript Number(text); nan when it is not a number."""
    t = text.strip(_JS_SPACE)
    if not t:
        return 0.0
    try:
        if re.fullmatch(r"0[xX][0-9a-fA-F]+", t):
            return float(int(t, 16))
        if re.fullmatch(r"0[oO][0-7]+", t):
            return float(int(t[2:], 8))
        if re.fullmatch(r"0[bB][01]+", t):
            return float(int(t[2:], 2))
        if re.fullmatch(r"[+-]?Infinity", t):
            return float("-inf") if t[0] == "-" else float("inf")
        if _DECIMAL.fullmatch(t):
            return float(t)
    except (ValueError, OverflowError):
        pass
    return float("nan")


def _fuzzy_number(text: str) -> float:
    """SheetJS fuzzynum: Number() plus thousands commas, $, % and (negative)."""
    v = _js_number(text)
    if v == v:
        return v if abs(v) != float("inf") else float("nan")
    if not re.search(r"\d", text):
        return v
    weight = 1.0
    ss = re.sub(r"(\d),(\d)", r"\1\2", text).replace("$", "")
    if "%" in ss:
        weight *= 100 ** ss.count("%")
        ss = ss.replace("%", "")
    v = _js_number(ss)
    if v == v:
        return v / weight
    m = re.search(r"\((.*)\)", ss)
    if m:
        ss = ss[: m.start()] + m.group(1) + ss[m.end():]
        weight = -weight
    v = _js_number(ss)
    return v / weight if v == v else v


_MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august",
           "september", "october", "november", "december"]
_TIME = r"(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:\s*([AaPp][Mm]))?)?"
_DATE_FORMS = (
    ("ymd", re.compile(r"(\d{4})[/-](\d{1,2})[/-](\d{1,2})" + _TIME)),
    ("mdy", re.compile(r"(\d{1,2})[/,-](\d{1,2})[/,-](\d{1,4})" + _TIME)),
    ("md", re.compile(r"(\d{1,2})/(\d{1,2})" + _TIME)),
    ("ym", re.compile(r"(\d{4})-(\d{1,2})" + _TIME)),
    ("dMy", re.compile(r"(\d{1,2})[ -]+([A-Za-z]{3,9})\.?[ ,-]+(\d{1,4})" + _TIME)),
    ("My", re.compile(r"([A-Za-z]{3,9})\.?[ ,-]+(\d{4})" + _TIME)),
    ("Mdy", re.compile(r"([A-Za-z]{3,9})\.?[ -]+(\d{1,2})(?:st|nd|rd|th)?,?[ -]+(\d{1,4})" + _TIME)),
)


def _month_index(name: str):
    n = name.lower()
    for i, full in enumerate(_MONTHS):
        if n == full or (len(n) == 3 and full.startswith(n)):
            return i + 1
    return None


def _js_date(text: str):
    """new Date(text) for the date layouts people type; None when JavaScript gives Invalid Date."""
    t = text.strip()
    for kind, rx in _DATE_FORMS:
        m = rx.fullmatch(t)
        if not m:
            continue
        g = m.groups()
        if kind == "ymd":
            y, mo, d, rest = int(g[0]), int(g[1]), int(g[2]), g[3:]
        elif kind == "mdy":
            mo, d, y, rest = int(g[0]), int(g[1]), int(g[2]), g[3:]
            if len(g[2]) <= 2:
                y += 2000 if y < 50 else 1900
        elif kind == "md":
            mo, d, y, rest = int(g[0]), int(g[1]), 2001, g[2:]
        elif kind == "ym":
            y, mo, d, rest = int(g[0]), int(g[1]), 1, g[2:]
        elif kind == "My":
            mo = _month_index(g[0])
            if mo is None:
                return None
            y, d, rest = int(g[1]), 1, g[2:]
        else:
            mo = _month_index(g[1] if kind == "dMy" else g[0])
            if mo is None:
                return None
            d = int(g[0] if kind == "dMy" else g[1])
            y = int(g[2])
            if len(g[2]) <= 2:
                y += 2000 if y < 50 else 1900
            rest = g[3:]
        hh, mi, ss, ampm = rest
        hh = int(hh) if hh else 0
        if ampm:
            if hh > 12 or hh == 0:
                return None
            hh = hh % 12 + (12 if ampm.lower() == "pm" else 0)
        if not (1 <= mo <= 12 and 1 <= d <= 31 and hh < 25 and (not mi or int(mi) < 60)):
            return None
        try:
            base = datetime(y, mo, 1)
        except ValueError:
            return None
        return base + timedelta(days=d - 1, hours=hh, minutes=int(mi or 0), seconds=int(ss or 0))
    return None


def _fuzzy_date(text: str):
    """SheetJS fuzzydate: a date only when it passes its sanity checks."""
    o = _js_date(text)
    if o is None:
        return None
    lower = text.lower()
    if re.search(r"jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec", lower):
        letters = re.sub(r"[^a-z]", "", lower)
        letters = re.sub(r"(^)[ap]m?($)", "", letters)
        if len(letters) > 3 and letters not in _MONTHS:
            return None
    elif re.search(r"[a-z]", lower):
        return None
    year = o.year - 1900
    if year < 0 or year > 8099:
        return None
    if (o.month > 1 or o.day > 1) and year != 101:
        return o
    if re.search(r"[^-0-9:,/\\]", text):
        return None
    return o


def _csv_cell(value: str):
    """SheetJS finish_cell for CSV text: boolean, number, date (cellDates) or string."""
    if not value or not value.strip(_JS_SPACE):
        return value
    if value == "TRUE":
        return True
    if value == "FALSE":
        return False
    number = _fuzzy_number(value)
    if number == number:
        return int(number) if number.is_integer() and abs(number) < 1e21 else number
    found = _fuzzy_date(value)
    return found if found is not None else value


def _guess_separator(head: str) -> str:
    counts, in_quotes = {}, False
    for ch in head:
        if ch == '"':
            in_quotes = not in_quotes
        elif not in_quotes and ch in ",;\t|":
            counts[ch] = counts.get(ch, 0) + 1
    weights = {",": 0, ";": 1, "\t": 2, "|": 3}
    pairs = [(n, c) for c, n in counts.items()] or [(w, c) for c, w in weights.items()]
    pairs.sort(key=lambda p: (p[0], weights[p[1]]))
    return pairs[-1][1]


def _csv_rows(data: bytes) -> list:
    """XLSX.read on CSV bytes: bytes are read as latin-1 unless there is a UTF-8 BOM."""
    if data[:3] == b"\xef\xbb\xbf":
        text = data[3:].decode("utf-8", errors="replace")
    else:
        text = data.decode("latin-1")
    sep = None
    if text[:4] == "sep=":
        if text[5:7] == "\r\n":
            sep, text = text[4], text[7:]
        elif text[5:6] in ("\r", "\n"):
            sep, text = text[4], text[6:]
    if sep is None:
        sep = _guess_separator(text[:1024])
    text = text.replace("\r\n", "\n")
    rows, row, start, in_quotes = [], [], 0, False
    starts_quoted = text[:1] == '"'
    for end, ch in enumerate(text + "\0"):
        last = end == len(text)
        if not last:
            if ch == '"':
                if starts_quoted:
                    in_quotes = not in_quotes
                continue
            if ch not in (sep, "\n", "\r") or in_quotes:
                continue
        elif end - start <= 0:
            if row:
                rows.append(row)
            break
        field = text[start:end]
        if len(field) >= 1 and field[0] == '"' and field[-1] == '"':
            field = field[1:-1].replace('""', '"')
        row.append(_csv_cell(field))
        start = end + 1
        starts_quoted = text[start:start + 1] == '"'
        if last or ch != sep:
            rows.append(row)
            row = []
    return rows


def _xls_rows(data: bytes) -> list:
    """Legacy .xls (BIFF) first sheet, cell types as SheetJS gives them."""
    import xlrd
    from xlrd.xldate import xldate_as_datetime

    try:
        book = xlrd.open_workbook(file_contents=data)
        sheet = book.sheet_by_index(0)
    except Exception:
        raise bad_request("Import file is empty.") from None
    rows = []
    for r in range(sheet.nrows):
        row = []
        for c in range(sheet.ncols):
            cell = sheet.cell(r, c)
            value = cell.value
            if cell.ctype == xlrd.XL_CELL_DATE:
                try:
                    value = xldate_as_datetime(value, book.datemode)
                except Exception:
                    value = ""
            elif cell.ctype == xlrd.XL_CELL_BOOLEAN:
                value = bool(value)
            elif cell.ctype == xlrd.XL_CELL_NUMBER:
                value = int(value) if float(value).is_integer() and abs(value) < 1e21 else value
            elif cell.ctype in (xlrd.XL_CELL_EMPTY, xlrd.XL_CELL_BLANK, xlrd.XL_CELL_ERROR):
                value = ""
            row.append(value)
        rows.append(row)
    return rows


def _xlsx_rows(data: bytes) -> list:
    try:
        sheet = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True).worksheets[0]
        raw = [list(row) for row in sheet.iter_rows(values_only=True)]
    except Exception:
        raise bad_request("Import file is empty.") from None
    rows = []
    for row in raw:
        out = []
        for v in row:
            if v is None:
                v = ""
            elif isinstance(v, time):
                v = datetime(1899, 12, 30, v.hour, v.minute, v.second)
            elif isinstance(v, float) and v.is_integer() and abs(v) < 1e21:
                v = int(v)
            out.append(v)
        rows.append(out)
    return rows


def sheet_cell_rows(data: bytes) -> list:
    """First sheet as rows, picking the reader from the file content like XLSX.read does."""
    if data[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
        return _xls_rows(data)
    if data[:2] == b"PK":
        return _xlsx_rows(data)
    return _csv_rows(data)


def row_error_message(error: Exception, fallback: str = "Failed to import row.") -> str:
    """Text NestJS shows for a failed import row: ApiError message, or the bare database
    message (node-postgres `error.message`, without psycopg2's DETAIL/SQL decoration)."""
    if isinstance(error, ApiError):
        return error.message
    orig = getattr(error, "orig", error)
    diag = getattr(orig, "diag", None)
    primary = getattr(diag, "message_primary", None)
    if primary:
        return primary
    return fallback


def header_key(value: str) -> str:
    return re.sub(r"[\s\-_]", "", value.lower())


def parse_rows(filename: str, data: bytes, required: tuple[str, ...]) -> list[dict]:
    """Rows keyed by normalized header; csv, xlsx and xls are read like SheetJS does."""
    extension = filename.lower().rsplit(".", 1)[-1]
    if extension not in ("csv", "xlsx", "xls"):
        raise bad_request("Unsupported import format. Only CSV/XLSX/XLS is allowed.")
    rows = sheet_cell_rows(data)
    if not rows:
        raise bad_request("Import file is empty.")
    headers = [header_key(text_of(v).strip()) for v in rows[0]]
    if not any(headers):
        raise bad_request("Import file is missing a header row.")
    missing = [h for h in required if header_key(h) not in headers]
    if missing:
        raise bad_request(f"Import file is missing required columns: {', '.join(missing)}.")
    records = [
        {key: row[i] if i < len(row) else "" for i, key in enumerate(headers) if key}
        for row in rows[1:]
        if any(text_of(v).strip() for v in row)
    ]
    if not records:
        raise bad_request("Import file does not contain any data rows.")
    return records


def build_template(file_format: str | None, name: str, sheet: str, sample: dict) -> dict:
    """`sample` keys are the headers, in order."""
    if file_format == "xlsx":
        buffer = io.BytesIO(build_xlsx(sheet, list(sample), list(sample.values())))
        content, content_type, extension = buffer.getvalue(), XLSX_TYPE, "xlsx"
    else:
        def escape(value: str) -> str:
            if any(c in value for c in ',"\n'):
                return '"' + value.replace('"', '""') + '"'
            return value

        content = "\n".join(
            [",".join(sample), ",".join(escape(text_of(v)) for v in sample.values())]
        ).encode()
        content_type, extension = "text/csv", "csv"
    return {
        "fileName": f"{name}.{extension}",
        "contentType": content_type,
        "base64": base64.b64encode(content).decode(),
    }
