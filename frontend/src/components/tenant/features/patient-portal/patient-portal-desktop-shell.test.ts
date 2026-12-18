import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

const portalRoot = import.meta.dirname;

function readPortalFile(relativePath: string): string {
  return fs.readFileSync(path.join(portalRoot, relativePath), "utf8");
}

const shellSource = readPortalFile("desktop/portal-desktop-ui.tsx");
const railSource = readPortalFile("desktop/portal-rail.tsx");
const layoutSource = readPortalFile("PatientLayout.tsx");

/** Every tab the nav points at, plus Home and the booking screen behind Book. */
const PAGES = [
  "PatientHomePage.tsx",
  "PatientAppointmentsPage.tsx",
  "PatientInvoicesPage.tsx",
  "PatientPrescriptionsPage.tsx",
  "PatientRecordsPage.tsx",
  "PatientEMRPage.tsx",
  "PatientBookPage.tsx",
] as const;

describe("every portal tab is the same desktop screen", () => {
  test("each page renders the shared shell", () => {
    for (const page of PAGES) {
      const source = readPortalFile(page);
      assert.match(
        source,
        /import \{[^}]*PortalDesktopShell/s,
        `${page} does not import the shell`,
      );
      assert.match(source, /<PortalDesktopShell/, `${page} does not render it`);
    }
  });

  test("no page keeps its own identity band, footer or message button", () => {
    for (const page of PAGES) {
      const source = readPortalFile(page);
      // The gradient band, the footer line and the floating button live in the
      // shell only — a copy anywhere else is how the tabs drifted apart before.
      assert.doesNotMatch(
        source,
        /from-\[var\(--brand-primary-hover\)\] via-\[var\(--brand-primary\)\]/,
        `${page} still paints its own identity band`,
      );
      assert.doesNotMatch(
        source,
        /your complete care record in one place/,
        `${page} still renders its own footer`,
      );
      assert.doesNotMatch(
        source,
        /Message clinic/,
        `${page} still renders its own message button`,
      );
    }
  });

  test("the shell owns the band; no tagline, no floating message button", () => {
    assert.match(
      shellSource,
      /from-\[var\(--brand-primary-hover\)\] via-\[var\(--brand-primary\)\]/,
    );
    assert.doesNotMatch(shellSource, /your complete care record in one place/);
    // Messages is a tab; the floating "Message clinic" button was removed.
    assert.doesNotMatch(shellSource, /Message clinic/);
    assert.doesNotMatch(shellSource, /fixed bottom-6 right-\[26px\]/);
  });

  test("the band publishes its height so pages can stack sticky layers under it", () => {
    assert.match(shellSource, /"--portal-page-topbar-h"/);

    // The rail and the tab row stick under it.
    assert.match(railSource, /var\(--portal-page-topbar-h, 0px\)/);
    assert.match(shellSource, /var\(--portal-page-topbar-h, 0px\)/);
  });

  test("booking runs on the same shell, at the same width, without a Book button", () => {
    const bookSource = readPortalFile("PatientBookPage.tsx");

    // Every state the screen can be in — the wizard, the confirmation, and the
    // two locked follow-up screens — goes through the shell.
    assert.equal(
      bookSource.match(/<PortalDesktopShell/g)?.length,
      4,
      "a booking state still renders outside the shell",
    );
    // The wizard takes the shell's column; it sets no page width of its own.
    assert.doesNotMatch(bookSource, /max-w-7xl/);
    assert.doesNotMatch(bookSource, /max-w-5xl/);
    assert.match(bookSource, /showBook=\{false\}/);
    assert.match(shellSource, /showBook \? \(/);
  });

  test("the band carries Book but no Message button beside it", () => {
    const band = shellSource.slice(0, shellSource.indexOf("PortalPanel"));
    assert.match(band, /Book\s*<\/button>/);
    // No Message button in the band either — Messages is a tab.
    assert.doesNotMatch(band, />\s*Message\s*<\/button>/);
  });
});

describe("one screen, no tab bar", () => {
  test("the desktop has no tab bar; one row of view chips, no duplicates", () => {
    assert.doesNotMatch(layoutSource, /Desktop Sub-Navigation Bar/);
    assert.doesNotMatch(layoutSource, /const navItems/);
    const views = shellSource.slice(
      shellSource.indexOf("export const PORTAL_VIEWS"),
      shellSource.indexOf("] as const;"),
    );
    const labels = [...views.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]);
    // All first; Appointments / Invoices / Records are gone - they repeated
    // Consultations, Payments and Reports.
    assert.deepEqual(labels, [
      "All",
      "Consultations",
      "Prescriptions",
      "Reports",
      "Documents",
      "Procedures",
      "Communication",
      "Payments",
      "EMR",
      "Messages",
    ]);
  });

  test("every chip is a view of Home: the URL and layout stay put", () => {
    const home = readPortalFile("PatientHomePage.tsx");
    assert.match(home, /sectionNav=\{false\}/);
    assert.match(home, /PORTAL_VIEWS\.map\(\(option\) =>/);
    assert.match(home, /setView\(option\.id\)/);
    assert.match(home, /<PatientEMRPage embedded \/>/);
    assert.match(home, /<PortalClinicHistory \/>/);
    assert.match(home, /<PatientChatPage embedded \/>/);
    assert.doesNotMatch(home, /onMessageClinic/);
  });

  test("Messages keeps the portal layout on its own route too", () => {
    const chat = readPortalFile("PatientChatPage.tsx");
    assert.match(chat, /<PortalDesktopShell\s+fill/);
  });

  test("the phone tab bar keeps chat, since it has no floating button", () => {
    const bottomNav = layoutSource.slice(
      layoutSource.indexOf("const bottomNavItems"),
      layoutSource.indexOf("const bottomNavGroups"),
    );

    assert.match(bottomNav, /patientPortalRoutes\.chat/);
  });
});

describe("Home's layout on every tab", () => {
  test("the shell draws Home's rail and health journey around each page", () => {
    assert.match(shellSource, /<PortalSideRail sticky=\{!fill\} \/>/);
    assert.match(shellSource, /<PortalJourneyPanel \/>/);
    assert.match(shellSource, /lg:grid-cols-\[320px_1fr\]/);
    assert.match(shellSource, /rail = true/);
  });

  test("Home no longer keeps its own copy of the rail or journey", () => {
    const home = readPortalFile("PatientHomePage.tsx");
    assert.doesNotMatch(home, /<aside/);
    assert.doesNotMatch(home, /Health journey/);
    assert.match(home, /<PortalTabBar>/);
  });

  test("detail pages open inside the same screen", () => {
    for (const page of [
      "PatientAppointmentDetailPage.tsx",
      "PatientInvoiceDetailPage.tsx",
    ]) {
      const source = readPortalFile(page);
      assert.match(source, /<PortalDesktopShell/, `${page} skips the shell`);
      assert.doesNotMatch(source, /PortalPageBand/, `${page} keeps its band`);
    }
  });

  test("the band's buttons are pills like its chips", () => {
    const band = shellSource.slice(
      shellSource.indexOf("export function PortalDesktopShell"),
      shellSource.indexOf("PortalPanel"),
    );
    assert.match(band, /h-\[26px\] w-\[26px\][^"]*rounded-full/);
    assert.match(band, /rounded-\[20px\] border border-white bg-white px-2\.5 py-1/);
    assert.doesNotMatch(band, /rounded-\[9px\]/);
  });
});
