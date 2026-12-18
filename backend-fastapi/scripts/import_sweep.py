"""Imports every module in app/, tests/ and scripts/ and resolves every dotted 'app.…' string."""
import importlib
import os
import pkgutil
import re
import sys
from pathlib import Path

os.environ.setdefault("JWT_SECRET", "x" * 40)
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
bad = 0
names = []
for top in ("app", "tests"):
    for m in pkgutil.walk_packages([str(ROOT / top)], prefix=f"{top}."):
        names.append(m.name)
for name in names:
    if name.endswith(("__main__",)):
        continue
    try:
        importlib.import_module(name)
    except BaseException as e:  # noqa: BLE001
        bad += 1
        print("IMPORT FAIL", name, type(e).__name__, str(e)[:120])
pat = re.compile(r"""["'](app\.[\w.]+)["']""")
seen = set()
for path in [p for d in ("app", "tests", "scripts") for p in (ROOT / d).rglob("*.py")]:
    for dotted in pat.findall(path.read_text("utf-8")):
        if dotted in seen:
            continue
        seen.add(dotted)
        parts = dotted.split(".")
        ok = False
        for cut in range(len(parts), 0, -1):
            try:
                obj = importlib.import_module(".".join(parts[:cut]))
            except Exception:
                continue
            try:
                for attr in parts[cut:]:
                    obj = getattr(obj, attr)
                ok = True
            except AttributeError:
                pass
            break
        if not ok:
            bad += 1
            print("STRING UNRESOLVED", dotted, "in", path.relative_to(ROOT))
print("done,", bad, "problems")
sys.exit(1 if bad else 0)
