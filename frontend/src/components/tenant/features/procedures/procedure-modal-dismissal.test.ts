import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * Leaving a procedure dialog is a deliberate act.
 *
 * These dialogs are forms, and several are long. Radix dismisses on a click
 * outside and on Escape by default, so a stray click on the list behind — or a
 * hand resting on a key — discarded everything typed, without asking and with
 * no way back. The close button and the screen's own Cancel are the way out.
 *
 * The other half of the same defect: the close button the dialog paints by
 * default is positioned `absolute` with no stacking context, so a screen with
 * its own sticky header covered it. It was still in the accessibility tree and
 * still clickable, which is worse than absent — it looked like a dialog with no
 * way out at all. Those dialogs turn it off and place their own above the
 * header.
 *
 * Read from source rather than rendered: the regression is someone adding the
 * next dialog the ordinary way, which looks entirely reasonable in review.
 */

const PROCEDURES_DIR = import.meta.dirname;
const ROUTE_MODAL = path.join(
  PROCEDURES_DIR,
  "../calendar/RouteModal.tsx",
);
const MODAL_CLOSE_BAR = path.join(
  PROCEDURES_DIR,
  "../../dashboard/components/ModalCloseBar.tsx",
);
const PAGE_HEADER = path.join(
  PROCEDURES_DIR,
  "../../dashboard/components/PageHeader.tsx",
);
const SCHEDULED_PROCEDURES_PAGE = path.join(
  PROCEDURES_DIR,
  "ScheduledProceduresPage.tsx",
);

function read(file: string): string {
  return fs.readFileSync(file, "utf8");
}

function proceduresFilesWithDialogs(): { name: string; source: string }[] {
  return fs
    .readdirSync(PROCEDURES_DIR)
    .filter((name) => name.endsWith(".tsx"))
    .map((name) => ({
      name,
      source: read(path.join(PROCEDURES_DIR, name)),
    }))
    .filter((file) => file.source.includes("<DialogContent"));
}

test("the audit finds dialogs, so it is not vacuous", () => {
  const files = proceduresFilesWithDialogs();
  assert.ok(
    files.length >= 3,
    `only ${files.length} files with dialogs — has the audit stopped seeing them?`,
  );
});

test("no procedure dialog is dismissed by a click outside it", () => {
  const offenders: string[] = [];

  for (const { name, source } of proceduresFilesWithDialogs()) {
    const dialogs = source.split("<DialogContent").length - 1;
    const guarded = source.split("onInteractOutside").length - 1;
    if (guarded < dialogs) {
      offenders.push(`${name}: ${dialogs} dialogs, ${guarded} guarded`);
    }
  }

  assert.deepEqual(
    offenders,
    [],
    `these dialogs still discard what is in them when the page behind is ` +
      `clicked:\n  ${offenders.join("\n  ")}`,
  );
});

test("no procedure dialog is dismissed by Escape", () => {
  const offenders: string[] = [];

  for (const { name, source } of proceduresFilesWithDialogs()) {
    const dialogs = source.split("<DialogContent").length - 1;
    const guarded = source.split("onEscapeKeyDown").length - 1;
    if (guarded < dialogs) {
      offenders.push(`${name}: ${dialogs} dialogs, ${guarded} guarded`);
    }
  }

  assert.deepEqual(offenders, [], offenders.join("\n  "));
});

test("the route modal blocks both, and places a close button of its own", () => {
  const source = read(ROUTE_MODAL);

  assert.match(
    source,
    /onInteractOutside=\{\(event\) => event\.preventDefault\(\)\}/,
    "a click outside would discard the form",
  );
  assert.match(
    source,
    /onEscapeKeyDown=\{\(event\) => event\.preventDefault\(\)\}/,
    "Escape would discard the form",
  );

  // Blocking every accidental exit is only safe if a deliberate one exists.
  assert.match(
    source,
    /showCloseButton=\{false\}/,
    "the default close button would sit under the screen's sticky header",
  );
  /*
   * The way out is no longer written here.
   *
   * A hosted screen's own header carries it, beside that screen's actions, so
   * the check follows it: `PageHeader` must render the close when it is inside
   * a route modal, the shared button must actually be a labelled control, and
   * the refusal — which has no header to join — must still carry its own
   * close (the shared modal band's round close button).
   * Asserting a string in this one file would have started passing the day any
   * of those three stopped being true.
   */
  assert.match(
    source,
    /className=\{MODAL_HEADER_CLOSE_CLASS\}/,
    "a refusal has no screen header, so it must carry the close itself",
  );

  const header = read(PAGE_HEADER);
  assert.match(
    header,
    // The close sits in the header's teal band, labelled, closing the modal.
    /onClick=\{\(\) => routeModal\.close\(\)\}\s*aria-label="Close"/,
    "the route modal turned off the default close button and the hosted " +
      "header does not provide one, which leaves a dialog with no way out",
  );

  const bar = read(MODAL_CLOSE_BAR);
  assert.match(
    bar,
    /aria-label=\{label\}/,
    "the shared close control must be labelled",
  );
  assert.match(bar, /onClick=\{onClose\}/);
  // Long forms scroll; a way out that scrolls off the top is not a way out.
  assert.match(bar, /sticky top-0/);
  assert.match(
    header,
    /sticky top-0/,
    "the merged header scrolls off on a long form unless it sticks",
  );
});

test("every screen a route modal hosts renders a PageHeader", () => {
  /*
   * This is what makes it safe for the close button to live in the header
   * instead of in a bar the modal always paints. A screen that drew its own
   * layout instead would open with no way out at all, and it would look
   * perfectly reasonable in review.
   */
  const host = read(path.join(PROCEDURES_DIR, "ProcedureRouteModalHost.tsx"));
  const screens = new Set(
    [...host.matchAll(/<([A-Z][A-Za-z]*Page)[\s/>]/g)].map((m) => m[1]),
  );

  assert.ok(
    screens.size > 10,
    "expected the host to register many screens",
  );

  const missing = [...screens].filter((name) => {
    const file = path.join(PROCEDURES_DIR, `${name}.tsx`);
    if (!fs.existsSync(file)) return false;
    return !/<PageHeader/.test(read(file));
  });

  assert.deepEqual(
    missing,
    [],
    `these route-modal screens render no PageHeader, so they would open with no close button: ${missing.join(", ")}`,
  );
});

test("every full-screen procedure modal offers a deliberate way out", () => {
  const page = read(SCHEDULED_PROCEDURES_PAGE);

  const suppressed = page.match(/showCloseButton=\{false\}/g)?.length ?? 0;
  const bars = page.match(/<ModalHeaderBand/g)?.length ?? 0;

  /*
   * The case detail hosts a screen with no header of its own in a modal, so
   * it carries the shared header band, whose round close button is its way
   * out. The rest are exempt only because they draw their own header with a
   * close inside it, and each exemption is named and checked here rather than
   * waved through by a count, so a further modal cannot quietly join them.
   */
  assert.equal(bars, 1, "the detail modal must carry the header band");

  // The band's close is a labelled control, and it sticks: these screens are
  // long, and a way out that scrolls off the top is not a way out.
  const band = read(path.join(PROCEDURES_DIR, "ModalHeaderBand.tsx"));
  assert.match(band, /aria-label=\{label\}/);
  assert.match(band, /onClick=\{onClose\}/);
  assert.match(band, /sticky top-0/);

  const EXEMPT = [
    {
      name: "the procedure record",
      // Its own header band is the modal's band (one band, not two), and it
      // carries the close — checked below.
      rendered: /<ProcedureRecordPage[\s\S]*?onClose=\{/,
    },
    {
      name: "the reception booking wizard",
      // It takes an `onClose` and renders the button in its own header band.
      rendered: /<ReceptionBookingWizard[\s\S]*?onClose=\{/,
    },
    {
      name: "the sitting's quick view",
      // Same reason: `ProcedureBookingModal` puts its close in the header band,
      // because the built-in one is positioned absolutely with no stacking
      // context and would sit on the gradient as a dark smudge.
      rendered: /<ProcedureBookingModal[\s\S]*?onClose=\{/,
    },
  ];

  assert.equal(
    suppressed - bars,
    EXEMPT.length,
    "a procedure modal disabled the default close button without adding the bar",
  );

  for (const modal of EXEMPT) {
    assert.match(
      page,
      modal.rendered,
      `${modal.name} is exempt only because it takes its own onClose`,
    );
  }

  // And the exempt one that owns its header must actually draw a close in it.
  const bookingModal = read(
    path.join(PROCEDURES_DIR, "ProcedureBookingModal.tsx"),
  );
  assert.match(
    bookingModal,
    /aria-label="Close"[\s\S]{0,120}onClick=\{onClose\}/,
    "the sitting's quick view must render the close its dialog turned off",
  );

  // The record's band, in a modal, carries the round close and sticks.
  const record = read(path.join(PROCEDURES_DIR, "ProcedureRecordPage.tsx"));
  assert.match(
    record,
    /onClick=\{onClose\}\s*aria-label="Close"[\s\S]{0,80}MODAL_HEADER_CLOSE_CLASS/,
    "the procedure record must render the close its dialog turned off",
  );
  assert.match(record, /isModal\s*\?\s*"sticky top-0/);
});

test("nothing turns off the close button without providing one", () => {
  /*
   * The trap this guards against. Turning the default button off is the right
   * call when it would be invisible — under a sticky header, or dark on a
   * coloured band — but on its own it leaves a dialog with no way out at all,
   * and that is far worse than the button being hard to see.
   *
   * A host satisfies this either by placing a close control itself, or by
   * handing the screen inside an `onClose` for it to place.
   */
  const hosts = [
    "../calendar/RouteModal.tsx",
    "./ScheduledProceduresPage.tsx",
    "../opd/OPDDashboardPage.tsx",
    "../schedule/ScheduleCalendarPage.tsx",
  ];

  let checked = 0;
  for (const relative of hosts) {
    const source = read(path.join(PROCEDURES_DIR, relative));
    const suppressions = source.split("showCloseButton={false}").length - 1;
    if (suppressions === 0) continue;
    checked += suppressions;

    const provides =
      /aria-label="Close"/.test(source) || /onClose=\{/.test(source);
    assert.ok(
      provides,
      `${relative} turns off the dialog's close button but offers nothing in ` +
        `its place — that dialog cannot be closed`,
    );
  }

  assert.ok(
    checked >= 4,
    `expected the four hosts that suppress the default button, found ${checked}`,
  );
});

test("the booking wizard can place a close button on its own header", () => {
  // Its header is a coloured band, so the dialog's dark, half-transparent
  // button is unreadable on it. All three hosts rely on this one instead.
  const source = read(
    path.join(PROCEDURES_DIR, "../booking/ReceptionBookingWizard.tsx"),
  );
  assert.match(source, /onClose\?: \(\) => void;/);
  assert.match(source, /aria-label="Close"/);
  // Styled for the band it sits on, not the page default.
  assert.match(source, /border-white\/40 bg-white\/15 text-white/);
});

test("the dialog primitive still shows its close button unless asked not to", () => {
  const source = read(
    path.join(PROCEDURES_DIR, "../../../ui/dialog.tsx"),
  );
  assert.match(
    source,
    /showCloseButton = true/,
    "suppressing the close button must stay opt-in — every other dialog in " +
      "the app relies on getting one without asking",
  );
});
