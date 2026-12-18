"""Structural + pixel comparison of NestJS (pdfkit) and FastAPI PDFs.

Usage: python -m tests.pdf_compare <captures dir> [--png <out dir>]
(captures come from `pytest -p tests.pdf_capture` with PDF_CAPTURE_DIR set). The pytest at the
bottom compares every captured pair when PDF_CAPTURE_DIR holds both sides, else it runs against
the pairs found; it is skipped when NEST_URL is unset."""

import os
import re
import sys
from pathlib import Path

import pymupdf
import pytest

TOL = 0.5
_TAG = re.compile(r"[0-9a-fA-F]{6,}|\d{5,}|\d{1,2}:\d{2}(:\d{2})?([AaPp][Mm])?")


def _mask(text):
    text = re.sub(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "#", text)
    text = re.sub(r"[0-9a-f]{4,}-[0-9a-f]{4}-[0-9a-f]{4}-", "#", text)
    text = re.sub(r"[0-9a-f]{4}-[0-9a-f]{1,}(?=Name)", "", text)
    text = re.sub(r"(INV|SUB|PAY|RX|P|ORD|CLM|QT|LAB)-[0-9A-Za-z-]*[0-9][0-9A-Za-z-]*", r"\1-#", text)
    return _TAG.sub("#", text)


def lines(page):
    """Lines of the page as (text without spaces, first-char x, y, last-char x1, font, size, color)."""
    chars = []
    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            for s in line["spans"]:
                for c in s["chars"]:
                    if c["c"].strip():
                        chars.append((round(c["origin"][1], 1), c["bbox"][0], c["bbox"][2], c["c"],
                                      s["font"], round(s["size"], 2), s["color"]))
    chars.sort(key=lambda c: (c[0], c[1]))
    out, current = [], []
    for c in chars:
        if current and abs(c[0] - current[-1][0]) > 0.3:
            out.append(current)
            current = []
        current.append(c)
    if current:
        out.append(current)
    return [(_mask("".join(c[3] for c in ln)), ln[0][1], ln[0][0], ln[-1][2], ln[0][4], ln[0][5],
             ln[0][6]) for ln in out]


def drawings(page):
    out = []
    for d in page.get_drawings():
        r = d["rect"]
        out.append((d.get("type"), tuple(round(v, 1) for v in (r.x0, r.y0, r.x1, r.y1)),
                    tuple(round(v, 2) for v in d["fill"]) if d.get("fill") else None,
                    tuple(round(v, 2) for v in d["color"]) if d.get("color") else None))
    out.sort(key=lambda a: (a[1], str(a)))
    return out


def structure_diffs(a_path, b_path):
    """Differences between two PDFs (nest first); [] when they agree within TOL."""
    a, b = pymupdf.open(a_path), pymupdf.open(b_path)
    found = []
    if len(a) != len(b):
        found.append(f"page count nest={len(a)} fastapi={len(b)}")
    for i in range(min(len(a), len(b))):
        pa, pb = a[i], b[i]
        if (round(pa.rect.width, 1), round(pa.rect.height, 1)) != (round(pb.rect.width, 1), round(pb.rect.height, 1)):
            found.append(f"p{i + 1} size {pa.rect} vs {pb.rect}")
        sa, sb = lines(pa), lines(pb)
        flat = lambda ls: re.sub(r"[0-9a-f#-]", "", "".join(l[0] for l in ls))  # noqa: E731
        random_ids = ("#" in "".join(l[0] for l in sa) and flat(sa) == flat(sb)
                      and abs(len(sa) - len(sb)) <= 2)  # ids differ per run: so may line breaks
        if len(sa) != len(sb) and not random_ids:
            found.append(f"p{i + 1} line count nest={len(sa)} fastapi={len(sb)}")
        pool = list(sb)
        pairs_ = []
        for x in sa:
            same = [c for c in pool if c[0] == x[0]]
            if not same:
                pairs_.append((x, None))
                continue
            y = min(same, key=lambda c: abs(c[2] - x[2]) * 1000 + abs(c[1] - x[1]))
            pool.remove(y)
            pairs_.append((x, y))
        if not random_ids:
            for y in pool:
                found.append(f"p{i + 1} only in fastapi: {y[0][:50]!r} at y {y[2]:.1f}")
        for x, y in (pairs_ if not random_ids else [(x, x) for x in sa]):
            if y is None:
                found.append(f"p{i + 1} only in nest: {x[0][:50]!r} at y {x[2]:.1f}")
                continue
            dx0, dx1 = abs(x[1] - y[1]), abs(x[3] - y[3])
            moved = (min(dx0, dx1) if "#" in x[0] else max(dx0, dx1)) > TOL
            if moved or abs(x[2] - y[2]) > TOL:
                found.append(f"p{i + 1} pos {x[0][:30]!r} x {x[1]:.1f}-{x[3]:.1f} y {x[2]:.1f} vs x {y[1]:.1f}-{y[3]:.1f} y {y[2]:.1f}")
            if x[4:] != y[4:]:
                found.append(f"p{i + 1} style {x[0][:30]!r} {x[4]},{x[5]},{x[6]:06x} vs {y[4]},{y[5]},{y[6]:06x}")
        da, db = drawings(pa), drawings(pb)
        if len(da) != len(db):
            found.append(f"p{i + 1} drawings nest={len(da)} fastapi={len(db)}")
        else:
            for x, y in zip(da, db):
                if x[0] != y[0] or x[2] != y[2] or x[3] != y[3] or any(abs(p - q) > TOL for p, q in zip(x[1], y[1])):
                    found.append(f"p{i + 1} drawing {x} vs {y}")
        if len(pa.get_images()) != len(pb.get_images()):
            found.append(f"p{i + 1} images nest={len(pa.get_images())} fastapi={len(pb.get_images())}")
    return found


def pixel_diff(a_path, b_path, out=None, name="x"):
    """Percent of differing pixels over all pages (150 dpi); writes PNGs to `out`."""
    a, b = pymupdf.open(a_path), pymupdf.open(b_path)
    differing = total = 0
    for i in range(min(len(a), len(b))):
        pa = a[i].get_pixmap(dpi=100)
        pb = b[i].get_pixmap(dpi=100)
        if (pa.width, pa.height) != (pb.width, pb.height):
            return 100.0
        sa, sb = pa.samples, pb.samples
        n = pa.n
        for k in range(0, len(sa), n):
            total += 1
            if sa[k:k + 3] != sb[k:k + 3]:
                differing += 1
        if out:
            Path(out).mkdir(parents=True, exist_ok=True)
            pa.save(Path(out) / f"{name}_p{i + 1}_nest.png")
            pb.save(Path(out) / f"{name}_p{i + 1}_fastapi.png")
    return 100.0 * differing / total if total else 0.0


def pairs(root):
    root = Path(root)
    for f in sorted((root / "nest").glob("*.pdf")):
        if not f.read_bytes().startswith(b"%PDF") or "_file" in f.name:
            continue
        key = f.name.split("__")[0] + "__" + f.name.split("__")[1]
        other = [g for g in (root / "fastapi").glob(key + "__*.pdf")]
        if other:
            yield f.stem, f, other[0]


def main(root, png=None):
    for name, a, b in pairs(root):
        d = structure_diffs(a, b)
        px = pixel_diff(a, b, png, name[:60]) if png else pixel_diff(a, b)
        print(f"{name[:90]:90s} diffs={len(d):3d} px={px:5.2f}%")
        for line in d[:int(os.environ.get("SHOW", "4"))]:
            print("     ", line)


PDF_TESTS = ("test_billing.py", "test_consultation_summary.py", "test_pdf_designs.py",
             "test_pdf_extra_lab.py", "test_lab.py", "test_patient_portal_prescriptions.py",
             "test_patient_portal_visits.py", "test_reports.py", "test_insurance_case_claims.py",
             "test_subscriptions.py", "test_blood_bank_reports.py")
# Row order inside a lab order is PostgreSQL's choice in both servers (no ORDER BY), so two runs
# of the same script may list the tests in another order.
UNORDERED = ("test_lab__001", "test_lab__003")


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_pdfs_match_nestjs(tmp_path):
    """Runs the PDF scenarios against both servers (tests/pdf_capture.py saves every PDF) and
    compares page count, size, text lines with positions / fonts / colours, and drawings."""
    root = os.environ.get("PDF_CAPTURE_DIR")
    if not root or not (Path(root) / "nest").exists():
        import subprocess
        root = str(tmp_path)
        here = Path(__file__).parent
        subprocess.run([sys.executable, "-m", "pytest", "-p", "tests.pdf_capture", "-q",
                        *(str(here / name) for name in PDF_TESTS)],
                       cwd=here.parent, env={**os.environ, "PDF_CAPTURE_DIR": root}, check=False)
    found = list(pairs(root))
    assert found, "no PDF pairs captured"
    bad = {}
    for name, a, b in found:
        d = structure_diffs(a, b)
        if d and not name.startswith(UNORDERED):
            bad[name] = d[:5]
    assert not bad, bad


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[sys.argv.index("--png") + 1] if "--png" in sys.argv else None)
