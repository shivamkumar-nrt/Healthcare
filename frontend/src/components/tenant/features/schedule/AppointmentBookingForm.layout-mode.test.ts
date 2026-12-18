import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("appointment booking uses slot buttons on the page layout and a dropdown in the sidebar", () => {
  const filePath = path.join(import.meta.dirname, "AppointmentBookingForm.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /Available Slots <span className="text-red-500">\*<\/span>/);
  assert.match(source, /<TimeSlotButtonGroup[\s\S]*state=\{slotPickerState\}/);
  assert.match(source, /<Select[\s\S]*placeholder=\{\s*slotPickerState\.kind === "ready"/);
});
