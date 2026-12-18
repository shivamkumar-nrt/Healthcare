import assert from "node:assert/strict";
import test from "node:test";

import { resolveNotificationTarget, timeAgo } from "./notificationLinks";
import { resolveEmrUrl } from "./emrHome";

test("pharmacy links stay inside this app", () => {
  assert.deepEqual(resolveNotificationTarget("/pharmacy/rx-queue"), { kind: "app", href: "/rx-queue" });
  assert.deepEqual(resolveNotificationTarget("/pharmacy/inventory?view=items&search=MED-1"), {
    kind: "app",
    href: "/inventory?view=items&search=MED-1",
  });
  assert.deepEqual(resolveNotificationTarget("/pharmacy"), { kind: "app", href: "/" });
});

test("a path that only starts with the word pharmacy is an EMR route", () => {
  assert.deepEqual(resolveNotificationTarget("/pharmacy-reports/x"), { kind: "emr", path: "/pharmacy-reports/x" });
});

test("other same-site paths open in the EMR", () => {
  assert.deepEqual(resolveNotificationTarget("/patients/all-patients/p1"), {
    kind: "emr",
    path: "/patients/all-patients/p1",
  });
});

test("absolute, protocol-relative and empty links are never followed", () => {
  for (const url of ["https://evil.example/x", "//evil.example/x", "/\\evil.example", "javascript:alert(1)", "", null]) {
    assert.equal(resolveNotificationTarget(url), null);
  }
});

test("an EMR page is built on the EMR origin", () => {
  assert.equal(
    resolveEmrUrl({ protocol: "http:", hostname: "xml.localhost" }, "/patients/all-patients/p1"),
    "http://xml.localhost:3000/patients/all-patients/p1",
  );
  assert.equal(resolveEmrUrl({ protocol: "http:", hostname: "xml.localhost" }, "//evil.example"), null);
});

test("times read as a person would say them", () => {
  const now = new Date("2026-09-25T12:00:00Z");
  assert.equal(timeAgo("2026-09-25T11:59:40Z", now), "just now");
  assert.equal(timeAgo("2026-09-25T11:45:00Z", now), "15 min ago");
  assert.equal(timeAgo("2026-09-25T09:00:00Z", now), "3 h ago");
  assert.equal(timeAgo("2026-09-22T12:00:00Z", now), "3 d ago");
});
