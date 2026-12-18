import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import {
  SIDE_PANEL_DEFAULT_WIDTH,
  SIDE_PANEL_MIN_WIDTH,
  WORKSPACE_MIN_WIDTH,
  clampSidePanelWidth,
  readStoredSidePanelWidth,
} from "./consultation-split.helpers.ts";

describe("the consultation split", () => {
  test("the panel goes well past the old 40-60% band", () => {
    // 1600px wide: the old rule allowed 640-960; now 300-1120.
    assert.equal(clampSidePanelWidth(300, 1600), 300);
    assert.equal(clampSidePanelWidth(1100, 1600), 1100);
  });

  test("each side keeps the room it needs", () => {
    assert.equal(clampSidePanelWidth(100, 1600), SIDE_PANEL_MIN_WIDTH);
    assert.equal(clampSidePanelWidth(1500, 1600), 1600 - WORKSPACE_MIN_WIDTH);
    // Too narrow for both: the panel keeps its minimum.
    assert.equal(clampSidePanelWidth(500, 600), SIDE_PANEL_MIN_WIDTH);
  });

  test("an unmeasured container or a bad number falls back sensibly", () => {
    assert.equal(clampSidePanelWidth(250, 0), SIDE_PANEL_MIN_WIDTH);
    assert.equal(clampSidePanelWidth(Number.NaN, 1600), SIDE_PANEL_DEFAULT_WIDTH);
  });

  test("a saved width is used only when it is a real width", () => {
    assert.equal(readStoredSidePanelWidth("620"), 620);
    assert.equal(readStoredSidePanelWidth("620.6"), 621);
    assert.equal(readStoredSidePanelWidth(null), null);
    assert.equal(readStoredSidePanelWidth("abc"), null);
    assert.equal(readStoredSidePanelWidth("120"), null);
  });

  test("the handle is draggable by pointer, keyboard and double-click", () => {
    const page = readFileSync(join(import.meta.dirname, "StartConsultationPage.tsx"), "utf8");
    assert.match(page, /onPointerDown=\{handleResizeStart\}/);
    assert.match(page, /onKeyDown=\{handleResizeKey\}/);
    assert.match(page, /onDoubleClick=\{\(\) =>\s*setAndRememberSidePanelWidth\(SIDE_PANEL_DEFAULT_WIDTH\)/);
    assert.doesNotMatch(page, /containerWidth \* 0\.4/);
  });
});
