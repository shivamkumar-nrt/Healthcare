import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const filePath = path.join(import.meta.dirname, "PatientLayout.tsx");
const source = fs.readFileSync(filePath, "utf8");

test("patient layout wires the patient notification sheet into the navbar", () => {
  assert.match(source, /PatientNotificationSheet/);
  assert.match(source, /setIsNotificationOpen\(true\)/);
});

test("patient layout only shows the navbar notification dot when unread notifications exist", () => {
  assert.match(source, /hasUnreadNotifications && \(/);
});
