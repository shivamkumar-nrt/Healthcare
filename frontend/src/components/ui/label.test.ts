import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

// QA #25/#77: form labels read the same size, weight and colour everywhere.
test("Label is text-sm, medium weight, foreground colour", () => {
  const source = fs.readFileSync(
    path.join(import.meta.dirname, "label.tsx"),
    "utf8",
  );
  assert.match(source, /text-sm/);
  assert.match(source, /font-medium/);
  assert.match(source, /text-foreground/);
  assert.doesNotMatch(source, /uppercase|text-muted-foreground/);
});

test("Rooms forms no longer shrink or grey their field labels", () => {
  const dir = path.join(import.meta.dirname, "../tenant/features/procedures");
  for (const file of ["AddRoomPage.tsx", "ProcedureRoomMastersPage.tsx"]) {
    const source = fs.readFileSync(path.join(dir, file), "utf8");
    assert.doesNotMatch(source, /<Label className="text-xs/, file);
  }
});

// QA #75: pages using bg-input-background directly were light in dark mode.
test("--input-background has a dark-mode value", () => {
  const css = fs.readFileSync(
    path.join(import.meta.dirname, "../../app/globals.css"),
    "utf8",
  );
  const darkBlock = css.slice(css.indexOf(".dark {"));
  assert.match(darkBlock.slice(0, darkBlock.indexOf("}")), /--input-background:/);
});
