"""Checks every module follows the layered layout (see ARCHITECTURE.md).

    python scripts/check_architecture.py            report
    python scripts/check_architecture.py --strict   exit 1 if any module is unmigrated or breaks a rule
    python scripts/check_architecture.py --strict --folders   also require layer folders (final layout)
"""

import re
import sys
from pathlib import Path

FOLDERS = "--folders" in sys.argv
MODULES = Path(__file__).resolve().parent.parent / "app" / "modules"
SQL = re.compile(r"(?<![\w.])text\(|\.execute\(|\bfrom sqlalchemy import[^\n]*\btext\b|exec_driver_sql")
LAYERS = {"controller": "controller", "service": "service", "repository": "repositor",
          "entity": "entit", "dto": "dto"}


def layer_of(path: Path, module: Path) -> str | None:
    """controller.py / controller_x.py / controllers/x.py -> 'controller', and so on."""
    rel = path.relative_to(module)
    head = rel.parts[0] if len(rel.parts) > 1 else rel.stem
    for layer, prefix in LAYERS.items():
        if head.startswith(prefix):
            return layer
    return None


def check(module: Path) -> list[str]:
    problems = []
    if (module / "router.py").exists():
        return ["not migrated (router.py)"]
    if not (module / "module.py").exists():
        problems.append("missing module.py")
    files = [p for p in module.rglob("*.py") if p.name != "__init__.py" and "__pycache__" not in p.parts]
    layers = {p: layer_of(p, module) for p in files}
    for need in ("controller", "service"):
        if need not in layers.values():
            problems.append(f"missing {need}")
    for path, layer in layers.items():
        if path.name == "module.py":
            continue
        if FOLDERS and len(path.relative_to(module).parts) == 1:
            problems.append(f"{path.name}: layer files belong in a layer folder "
                            "(controller/, service/, repository/, entity/, dto/)")
        if layer is None:
            problems.append(f"{path.relative_to(module)}: file is not in a layer "
                            "(controller/service/repository/entity/dto)")
            continue
        if layer != "repository" and SQL.search(path.read_text("utf-8")):
            problems.append(f"{path.relative_to(module)}: SQL outside repository")
        if layer == "controller" and re.search(r"^\s*from sqlalchemy|^\s*import sqlalchemy",
                                               path.read_text("utf-8"), re.M):
            problems.append(f"{path.relative_to(module)}: controller imports sqlalchemy")
    return problems


def main() -> int:
    bad = done = 0
    for module in sorted(p for p in MODULES.iterdir() if p.is_dir() and p.name != "__pycache__"):
        problems = check(module)
        if not problems:
            done += 1
        else:
            bad += 1
            print(f"{module.name}: " + "; ".join(problems))
    print(f"\n{done} layered, {bad} to do")
    return 1 if bad and "--strict" in sys.argv else 0


if __name__ == "__main__":
    sys.exit(main())
