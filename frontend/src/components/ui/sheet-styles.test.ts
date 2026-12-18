import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  SHEET_BRAND_HEADER_CLASS,
  SHEET_BRAND_HEADER_CHIP_CLASS,
  SHEET_BRAND_HEADER_ICON_BUTTON_CLASS,
  SIDE_PANEL_BRAND_HEADER_CLASS,
} from "./sheet-styles";

const SRC_DIR = path.resolve(import.meta.dirname, "..", "..");

/**
 * Sheets that are not side drawers: the mobile tab picker slides up from the
 * bottom and the shadcn sidebar uses a sheet as its mobile nav. Neither has a
 * drawer header to match.
 */
const NOT_A_DRAWER = new Set([
  "components/shared/layoutComponent.tsx",
  "components/ui/sidebar.tsx",
]);

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith(".tsx") ? [full] : [];
  });
}

test("the brand header is the Add service gradient band", () => {
  assert.match(SHEET_BRAND_HEADER_CLASS, /from-\[var\(--brand-primary\)\]/);
  assert.match(SHEET_BRAND_HEADER_CLASS, /to-\[var\(--brand-primary-hover\)\]/);
  assert.match(SHEET_BRAND_HEADER_CLASS, /text-white/);
  // Room for the sheet's close button, which sits over the header.
  assert.match(SHEET_BRAND_HEADER_CLASS, /pr-12/);
});

test("header chips and icon buttons read on the brand band", () => {
  assert.match(SHEET_BRAND_HEADER_CHIP_CLASS, /bg-white/);
  assert.match(SHEET_BRAND_HEADER_ICON_BUTTON_CLASS, /text-white/);
  assert.match(SHEET_BRAND_HEADER_ICON_BUTTON_CLASS, /hover:bg-white\/15/);
});

test("every side drawer uses the brand header", () => {
  const offenders = sourceFiles(SRC_DIR)
    .map((file) => path.relative(SRC_DIR, file).split(path.sep).join("/"))
    .filter((rel) => rel !== "components/ui/sheet.tsx")
    .filter((rel) => !NOT_A_DRAWER.has(rel))
    .filter((rel) => {
      const source = fs.readFileSync(path.join(SRC_DIR, rel), "utf8");
      if (!source.includes("<SheetContent")) return false;
      const sheets = source.split("<SheetContent").length - 1;
      const brandHeaders = source.split('variant="brand"').length - 1;
      return brandHeaders < sheets;
    });

  assert.deepEqual(offenders, []);
});

test("the side panel header is the same gradient band", () => {
  assert.match(SIDE_PANEL_BRAND_HEADER_CLASS, /from-\[var\(--brand-primary\)\]/);
  assert.match(SIDE_PANEL_BRAND_HEADER_CLASS, /to-\[var\(--brand-primary-hover\)\]/);
  assert.match(SIDE_PANEL_BRAND_HEADER_CLASS, /text-white/);
});

test("every hand-built right-side panel uses the brand header", () => {
  // Top-bar panels (notifications, bookmarks, patients, live chat) slide in
  // from the right without the Sheet component.
  const offenders = sourceFiles(SRC_DIR)
    .map((file) => path.relative(SRC_DIR, file).split(path.sep).join("/"))
    .filter((rel) => {
      const source = fs.readFileSync(path.join(SRC_DIR, rel), "utf8");
      if (!/fixed top-0 right-0[^"`]*translate-x|isOpen \? "translate-x-0" : "translate-x-full"/.test(source)) {
        return false;
      }
      return !source.includes("SIDE_PANEL_BRAND_HEADER_CLASS");
    });

  assert.deepEqual(offenders, []);
});
