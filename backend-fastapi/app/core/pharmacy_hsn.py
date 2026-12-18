"""pharmacy.hsn.ts: the HSN catalogue and the single-code check."""

_ROWS = (
    ("3001", "Glands and organ extracts; heparin", 12, "Medicine"),
    ("3002", "Blood products, vaccines, antisera, toxins", 5, "Medicine"),
    ("3003", "Medicaments, not in measured doses or retail packs", 12, "Medicine"),
    ("3004", "Medicaments in measured doses or retail packs", 12, "Medicine"),
    ("30049011", "Ayurvedic, Unani, Siddha and homoeopathic medicaments", 12, "Medicine"),
    ("3005", "Wadding, gauze, bandages and dressings", 12, "Device"),
    ("3006", "Pharmaceutical goods — sutures, dressings, kits", 12, "Device"),
    ("3303", "Perfumes and toilet waters", 18, "Cosmetic"),
    ("3304", "Beauty and skin-care preparations, sunscreens", 18, "Cosmetic"),
    ("3305", "Hair preparations — shampoos, serums, lotions", 18, "Cosmetic"),
    ("3306", "Oral and dental hygiene preparations", 18, "Cosmetic"),
    ("3307", "Shaving, deodorant and bath preparations", 18, "Cosmetic"),
    ("3401", "Soaps and medicated cleansing bars", 18, "Cosmetic"),
    ("2106", "Food preparations — nutraceuticals, supplements", 18, "Nutraceutical"),
    ("9018", "Medical instruments and appliances — needles, syringes", 12, "Device"),
    ("9021", "Orthopaedic appliances and other worn devices", 5, "Device"),
)
CATALOGUE = [{"code": c, "description": d, "suggestedGstRate": r, "kind": k}
             for c, d, r, k in _ROWS]
_CHAPTERS = frozenset("17 21 22 28 29 30 33 34 35 38 39 40 48 56 61 62 63 90 96".split())


def find_entry(code: str) -> dict | None:
    """The longest catalogue heading the code starts with."""
    matches = [e for e in CATALOGUE if code.strip() and code.strip().startswith(e["code"])]
    return max(matches, key=lambda e: len(e["code"]), default=None)


def _result(problem, message, entry=None) -> dict:
    return {"valid": problem is None, "problem": problem, "entry": entry, "message": message}


def check_hsn(raw: str | None) -> dict:
    code = (raw or "").strip()
    if not code:
        return _result("missing", "An HSN code is required. It is what GSTR-1 groups the sale under,"
                                  " and a return filed without it cannot be corrected quietly.")
    if not all("0" <= c <= "9" for c in code):
        return _result("not-numeric", "An HSN code is digits only.")
    if len(code) not in (4, 6, 8):
        return _result("bad-length", "GST allows an HSN code of 4, 6 or 8 digits. A 5- or 7-digit"
                                     " code is a truncated one, and it will be rejected at filing"
                                     " rather than here.")
    if code[:2] not in _CHAPTERS:
        return _result("implausible-chapter",
                       f"Chapter {code[:2]} is not something a pharmacy sells under. Check for a"
                       " transposed digit.")
    return _result(None, None, find_entry(code))
