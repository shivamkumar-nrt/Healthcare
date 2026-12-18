import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SEO_DESCRIPTION,
  buildRouteDescription,
  buildSeoMetadata,
  sanitizeSeoTitle,
} from "./seo.ts";

test("buildSeoMetadata leaves the title to the layout when none is given", () => {
  const metadata = buildSeoMetadata();

  assert.equal(metadata.title, undefined);
  assert.equal(metadata.description, DEFAULT_SEO_DESCRIPTION);
});

test("buildSeoMetadata keeps page titles bare so the branded template applies", () => {
  const metadata = buildSeoMetadata({ title: "Login" });

  assert.equal(metadata.title, "Login");
});

test("buildSeoMetadata appends an explicit site name", () => {
  assert.equal(
    buildSeoMetadata({ title: "Dashboard", siteName: "HIMS" }).title,
    "Dashboard | HIMS",
  );
  assert.equal(
    buildSeoMetadata({ title: "HIMS", siteName: "HIMS" }).title,
    "HIMS",
  );
});

test("buildSeoMetadata marks protected pages noindex and nofollow", () => {
  const metadata = buildSeoMetadata({
    title: "Patient Details",
    description: "Secure patient record access.",
    isProtected: true,
  });

  assert.deepEqual(metadata.robots, {
    index: false,
    follow: false,
  });
});

test("sanitizeSeoTitle removes dynamic route placeholders", () => {
  assert.equal(sanitizeSeoTitle("Invoice [id] Details"), "Invoice Details");
});

test("buildSeoMetadata leaves public routes indexable", () => {
  const metadata = buildSeoMetadata({
    title: "Services",
    description: "Explore clinic services.",
  });

  assert.equal(metadata.title, "Services");
  assert.equal(metadata.description, "Explore clinic services.");
  assert.equal(metadata.robots, undefined);
});

test("buildRouteDescription returns scoped dashboard copy", () => {
  assert.equal(
    buildRouteDescription("Invoices", "Billing", "tenant"),
    "Review and manage invoices in the Billing workspace of Klinivate EMR.",
  );
});
