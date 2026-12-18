"""pytest plugin (`-p tests.pdf_capture`): saves every PDF response of a run into
$PDF_CAPTURE_DIR/<nest|fastapi>/<test>__<nn>__<path>.pdf so tests/pdf_compare.py can pair them."""

import os
import re
import itertools

import httpx

_counters: dict = {}
_orig = httpx.Client.request


def _request(self, method, url, *args, **kwargs):
    response = _orig(self, method, url, *args, **kwargs)
    root = os.environ.get("PDF_CAPTURE_DIR")
    if root and response.headers.get("content-type", "").startswith("application/pdf"):
        side = "nest" if "3010" in str(self.base_url) else "fastapi"
        test = os.environ.get("PYTEST_CURRENT_TEST", "x").split("::")[0].split("/")[-1][:-3]
        key = (side, test)
        n = _counters.setdefault(key, itertools.count(1))
        path = re.sub(r"[0-9a-f]{8}-[0-9a-f-]{27}", "ID", str(url).split("?")[0])
        path = re.sub(r"[^A-Za-z0-9]+", "_", path)[-60:]
        folder = os.path.join(root, side)
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, f"{test}__{next(n):03d}__{path}.pdf"), "wb") as f:
            f.write(response.content)
    return response


httpx.Client.request = _request
