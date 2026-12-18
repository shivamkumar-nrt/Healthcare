import assert from "node:assert/strict";
import test from "node:test";

import { qrSvgPath } from "./qrSvg";

test("a UPI link becomes a square QR with a quiet zone", () => {
  const { size, path } = qrSvgPath("upi://pay?pa=shop%40okhdfcbank&pn=Shop&cu=INR");
  // Version 3 or 4 at level M for a link this long, plus 2 modules a side.
  assert.ok(size >= 33 && size <= 37, `size ${size}`);
  // The finder pattern's top-left module sits just inside the quiet zone.
  assert.ok(path.startsWith("M2 2h1v1h-1z"));
  assert.ok(!path.includes("NaN"));
});
