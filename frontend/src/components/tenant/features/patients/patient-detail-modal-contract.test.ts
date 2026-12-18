import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const modalPath = path.join(import.meta.dirname, "PatientDetailModal.tsx");
const framePath = path.join(import.meta.dirname, "patient-modal-frame.ts");
const journeyPagePath = path.join(
  import.meta.dirname,
  "journey",
  "PatientJourneyPage.tsx",
);

test("patient detail modal reuses the routed patient record", () => {
  const source = fs.readFileSync(modalPath, "utf8");

  // The modal must not fork the record UI — it renders the same page component.
  assert.match(
    source,
    /import \{ PatientJourneyPage \} from "\.\/journey\/PatientJourneyPage"/,
  );
  assert.match(source, /<PatientJourneyPage/);
  assert.match(source, /variant="modal"/);
  assert.match(source, /patientId=\{patientId\}/);
});

test("the patient record dialog is centred, and no wider than the record", () => {
  const source = fs.readFileSync(modalPath, "utf8");
  const frame = fs.readFileSync(framePath, "utf8");
  const journey = fs.readFileSync(journeyPagePath, "utf8");

  // The dialog draws itself in the shared patient-dialog frame rather than
  // carrying its own class string, so the record and the intake form cannot
  // come to different answers about how big a patient dialog is. (It may add
  // its own corner radius and shadow — it keeps its original look rather than
  // the shared modal band — but nothing that sizes it.)
  const frameUse = source.match(
    /className=\{(?:PATIENT_MODAL_CONTENT_CLASS|`\$\{PATIENT_MODAL_CONTENT_CLASS\}([^`]*)`)\}/,
  );
  assert.ok(frameUse, "the dialog must draw itself in the shared frame");
  assert.doesNotMatch(frameUse[1] ?? "", /(?:max-)?[wh]-/);

  /*
   * The dialog's width cap and the record's own layout cap are the same number
   * on purpose. A dialog wider than the page inside it centres that page in
   * dead gutters at both edges, which reads as a mistake rather than as room —
   * so widening one without the other is the failure this guards.
   */
  const dialogCap = frame.match(/max-w-\[(\d+)px\]/);
  // The record caps itself per surface - the same on both since 27-10-2026,
  // so the full page shows the record exactly as the modal does. It is the
  // modal's number the dialog has to match.
  const modalCap = journey.match(/modal: "max-w-\[(\d+)px\]"/);
  const pageCap = journey.match(/page: "max-w-\[(\d+)px\]"/);
  assert.ok(dialogCap, "the dialog lost its width cap");
  assert.ok(modalCap, "the record lost its modal layout cap");
  assert.ok(pageCap, "the record lost its routed-page layout cap");
  assert.equal(
    dialogCap[1],
    modalCap[1],
    "the dialog must stop exactly where the record's own modal layout stops",
  );
  assert.equal(
    pageCap[1],
    modalCap[1],
    "the full page shows the record at the modal's width",
  );
  // Repeated on the `sm:` variant, or the base DialogContent's `sm:max-w-lg`
  // wins at the breakpoint where it applies and the dialog snaps to 32rem.
  assert.match(frame, new RegExp(`sm:max-w-\\[${dialogCap[1]}px\\]`));

  /*
   * Centring belongs to the base `DialogContent`, which is fixed at 50/50 and
   * pulled back by half its own size. Anything here that sets a margin, a top
   * or an inset would fight that and land the record off-centre, so the way to
   * keep it centred is to add none of them.
   */
  const dialogClasses = frame.slice(frame.indexOf("PATIENT_MODAL_CONTENT_CLASS ="));
  for (const offset of [/\bm[trblxy]?-/, /\btop-/, /\bbottom-/, /\binset-/]) {
    assert.doesNotMatch(
      dialogClasses,
      offset,
      `${dialogClasses} must not offset the dialog against its own centring`,
    );
  }

  /*
   * `dvh`, not `vh`. On a phone `vh` is measured against the viewport with the
   * browser's toolbars retracted, so a dialog sized in `vh` is taller than the
   * screen actually showing it and its foot sits under the address bar.
   */
  assert.match(dialogClasses, /h-\[\d+dvh\]/);
  assert.doesNotMatch(dialogClasses, /h-\[\d+vh\]/);
  // Capped rather than free, so the dialog's own scroller is the one that
  // moves — which is what the record's sticky identity bar pins to.
  assert.match(dialogClasses, /overflow-hidden/);
});

test("patient detail modal closes itself before navigating away", () => {
  const source = fs.readFileSync(modalPath, "utf8");

  assert.match(
    source,
    /onNavigate=\{\(url\) => \{\s*(?:setProfileFor\(null\);\s*)?onClose\(\);\s*navigateTo\(url\);/,
  );
  // Opening the modal must never route, otherwise closing it would not return
  // the user to the screen they came from.
  assert.doesNotMatch(source, /router\.push/);
});

test("patient journey page supports being embedded without page chrome", () => {
  const source = fs.readFileSync(journeyPagePath, "utf8");

  assert.match(source, /patientId\?: string/);
  assert.match(source, /variant\?: "page" \| "modal"/);
  // The id comes from the prop when embedded and from the route otherwise.
  assert.match(source, /const patientId = patientIdProp \?\? routeId/);
  // The embedding surface gets to close itself before the app navigates.
  assert.match(source, /onNavigate \? onNavigate\(url\) : navigateTo\(url\)/);
});

test("patient quick sidebar opens the record in the modal, not a route", () => {
  const sidebarPath = path.join(
    import.meta.dirname,
    "..",
    "..",
    "dashboard",
    "shell",
    "PatientQuickSidebar.tsx",
  );
  const source = fs.readFileSync(sidebarPath, "utf8");

  assert.match(source, /usePatientDetailModal/);
  assert.match(source, /openPatientDetail\(patient\.id, patient\.name\)/);
  assert.match(source, /"View full detail"/);
  assert.doesNotMatch(
    source,
    /"View full detail",\s*<Eye className="h-3\.5 w-3\.5" \/>,\s*\(\) => handleNavigate/,
  );
});

test("every patient-record surface opens the modal instead of routing", () => {
  const featuresDir = path.join(import.meta.dirname, "..");
  const shellDir = path.join(import.meta.dirname, "..", "..", "dashboard", "shell");
  // PatientAppointmentsPage keeps one route to the record page — its
  // breadcrumb, which is a hierarchy link rather than a "view this patient"
  // action, so it is exempt from the no-routing rule.
  const routingExempt = new Set(["PatientAppointmentsPage.tsx"]);
  const surfaces = [
    path.join(shellDir, "PatientQuickSidebar.tsx"),
    path.join(shellDir, "SearchModal.tsx"),
    path.join(import.meta.dirname, "PatientsListPage.tsx"),
    path.join(import.meta.dirname, "PatientAppointmentsPage.tsx"),
    path.join(featuresDir, "schedule", "ScheduleCalendarPage.tsx"),
    path.join(featuresDir, "call-center", "CallLogsPage.tsx"),
    path.join(featuresDir, "call-center", "CallDetailPage.tsx"),
    path.join(featuresDir, "pharmacy", "SalesRecordsPage.tsx"),
    path.join(featuresDir, "ipd", "AdmissionsListPage.tsx"),
    path.join(featuresDir, "ipd", "ViewAdmissionPage.tsx"),
    path.join(featuresDir, "ipd", "BedManagementPage.tsx"),
    path.join(featuresDir, "ipd", "NursingStationPage.tsx"),
    path.join(featuresDir, "ipd", "DischargeListPage.tsx"),
    path.join(featuresDir, "ipd", "IPDDashboardPage.tsx"),
  ];

  for (const surface of surfaces) {
    const source = fs.readFileSync(surface, "utf8");
    const name = path.basename(surface);

    assert.match(
      source,
      /usePatientDetailModal/,
      `${name} must open the patient record through the shared modal`,
    );
    // Routing to the record page is reserved for breadcrumbs and edit links;
    // a plain "view this patient" must not leave the current screen.
    if (!routingExempt.has(name)) {
      assert.doesNotMatch(
        source,
        /navigateTo\(`\/patients\/all-patients\/\$\{[^}]+\}`\)/,
        `${name} still routes to the patient record page`,
      );
    }
  }
});

test("the patient detail modal is mounted once, app-wide", () => {
  const providerPath = path.join(
    import.meta.dirname,
    "patient-detail-modal-context.tsx",
  );
  const providerSource = fs.readFileSync(providerPath, "utf8");
  assert.match(providerSource, /<PatientDetailModal/);
  assert.match(providerSource, /export function PatientDetailModalProvider/);

  const shellProvidersPath = path.join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "..",
    "app",
    "(tenant)",
    "tenant",
    "(dashboard)",
    "TenantDashboardClientProviders.tsx",
  );
  const shellSource = fs.readFileSync(shellProvidersPath, "utf8");
  assert.match(shellSource, /<PatientDetailModalProvider>/);
});

test("the appointment details sidebar offers the patient record", () => {
  const sidebarPath = path.join(
    import.meta.dirname,
    "..",
    "schedule",
    "ScheduleCalendarPage.tsx",
  );
  const source = fs.readFileSync(sidebarPath, "utf8");

  // The appointment popup exposes the patient record as a titled icon action
  // rather than a labelled "View Detail" button; what matters is that a route
  // into the record exists and carries the patient through.
  // Named by the shadcn tooltip now, not a native title.
  assert.match(source, /<CalendarTooltip label="Patient details"/);
  assert.match(
    source,
    /openPatientDetail\(appt\.patientId, appt\.patientName\)/,
  );
  // An appointment booked without a linked patient record cannot open one.
  assert.match(source, /disabled=\{!appt\.patientId\}/);
});

test("the record offers View Profile, opening the patient's details over it", () => {
  const source = fs.readFileSync(modalPath, "utf8");
  const profile = fs.readFileSync(
    path.join(import.meta.dirname, "PatientProfileModal.tsx"),
    "utf8",
  );

  assert.match(source, /View Profile/);
  assert.match(source, /<PatientProfileModal/);
  // Inside the record's content, so Radix stacks it as a child layer and a
  // click in the profile does not close the record underneath.
  assert.ok(
    source.indexOf("<PatientProfileModal") < source.indexOf("</DialogContent>"),
    "the profile dialog must be nested inside the record's DialogContent",
  );

  // The details the desk asked for, from the patient master.
  assert.match(profile, /getPatientById\(patientId\)/);
  for (const label of ["Full name", "Phone", "Email", "Date of birth"]) {
    assert.ok(profile.includes(`"${label}"`), `profile is missing ${label}`);
  }
  // Drawn in the record's own frame, so it opens exactly over the journey.
  assert.match(profile, /\$\{PATIENT_MODAL_CONTENT_CLASS\}/);
  // Status chips and the close button share one row, not an absolute corner.
  assert.match(profile, /\{actions\}\s*<DialogClose/);
  assert.doesNotMatch(profile, /absolute top-4 right-4/);
  // Drawn as the Journey is: its scope, gradient bar and photo-or-initials disc.
  assert.match(profile, /journey-scope/);
  assert.match(profile, /var\(--journey-plum-dark\)/);
  assert.match(profile, /<AvatarImage/);
  assert.match(profile, /patient\.avatarUrl/);
});

// User request, 15-10-2026: no white title bar above the record. The record's
// gradient identity band is the header, and View Profile and the close button
// sit in it.
test("the gradient identity band is the modal's header, with View Profile and close", () => {
  const source = fs.readFileSync(modalPath, "utf8");
  const header = fs.readFileSync(
    path.join(import.meta.dirname, "journey", "JourneyHeader.tsx"),
    "utf8",
  );
  const journey = fs.readFileSync(journeyPagePath, "utf8");

  assert.match(source, /showCloseButton=\{false\}/);
  assert.match(source, /<DialogTitle className="sr-only">/);
  assert.doesNotMatch(source, /border-b border-border px-4 py-3/);
  assert.match(source, /headerActions=\{/);
  assert.match(source, /View Profile/);
  assert.match(source, /<DialogClose[\s\S]*?aria-label="Close"/);
  // The modal's own controls win; the routed page falls back to its own
  // View Profile button.
  assert.match(journey, /actions=\{\s*headerActions \?\? \(/);
  assert.match(header, /\{actions\}/);
});
