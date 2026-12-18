"""Lists .py files nothing imports (app/, tests/, scripts/). Roots: main, module.py loaders, tests, scripts."""
import ast
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
files = {}
for top in ("app", "tests", "scripts"):
    for p in (ROOT / top).rglob("*.py"):
        if "__pycache__" in p.parts:
            continue
        rel = p.relative_to(ROOT).with_suffix("")
        parts = list(rel.parts)
        if parts[-1] == "__init__":
            parts.pop()
        files[".".join(parts)] = p
refs = {k: set() for k in files}
for name, p in files.items():
    src = p.read_text("utf-8")
    try:
        tree = ast.parse(src)
    except SyntaxError:
        continue
    found = set()
    for n in ast.walk(tree):
        if isinstance(n, ast.ImportFrom) and n.module and not n.level:
            found.add(n.module)
            for a in n.names:
                found.add(f"{n.module}.{a.name}")
        elif isinstance(n, ast.Import):
            for a in n.names:
                found.add(a.name)
    for s in re.findall(r"""["']((?:app|tests|scripts)\.[\w.]+)["']""", src):
        found.add(s)
    for f in found:
        while f:
            if f in files and f != name:
                refs[name].add(f)
            f = f.rpartition(".")[0]
used = set()
roots = [n for n in files if n.startswith(("tests", "scripts")) or n == "app.main"
         or re.fullmatch(r"app\.modules\.\w+\.module", n)]
stack = list(roots)
while stack:
    n = stack.pop()
    if n in used:
        continue
    used.add(n)
    stack.extend(refs[n] - used)
    # importing a.b.c also loads packages a and a.b
    parts = n.split(".")
    for i in range(1, len(parts)):
        stack.append(".".join(parts[:i])) if ".".join(parts[:i]) in files else None
unused = sorted(n for n in files if n not in used and not n.startswith(("tests", "scripts")))
for n in unused:
    print(files[n].relative_to(ROOT))
print(f"\n{len(unused)} unused")
