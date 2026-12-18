import assert from "node:assert/strict";
import test from "node:test";

import { scrollToRow, virtualWindow } from "./virtualRows";

test("only the rows in view and the overscan are drawn; spacers keep the height", () => {
  const view = virtualWindow({ count: 390, rowHeight: 60, scrollTop: 6000, viewportHeight: 480, overscan: 8 });
  // Row 100 is at the top; 9 rows fill 480px; 8 more either side.
  assert.deepEqual(view, { start: 92, end: 117, padTop: 5520, padBottom: (390 - 117) * 60 });
  assert.equal(view.padTop + (view.end - view.start) * 60 + view.padBottom, 390 * 60);
});

test("the window is clamped at both ends and empty lists draw nothing", () => {
  assert.deepEqual(virtualWindow({ count: 5, rowHeight: 60, scrollTop: 0, viewportHeight: 480 }), {
    start: 0,
    end: 5,
    padTop: 0,
    padBottom: 0,
  });
  const end = virtualWindow({ count: 50, rowHeight: 60, scrollTop: 99999, viewportHeight: 480 });
  assert.equal(end.end, 50);
  assert.equal(end.padBottom, 0);
  assert.deepEqual(virtualWindow({ count: 0, rowHeight: 60, scrollTop: 0, viewportHeight: 480 }), {
    start: 0,
    end: 0,
    padTop: 0,
    padBottom: 0,
  });
});

test("keyboard moves scroll just enough to show the row", () => {
  const at = { rowHeight: 60, scrollTop: 600, viewportHeight: 480 };
  assert.equal(scrollToRow({ ...at, index: 12 }), null);
  assert.equal(scrollToRow({ ...at, index: 5 }), 300);
  assert.equal(scrollToRow({ ...at, index: 20 }), 20 * 60 + 60 - 480);
});
