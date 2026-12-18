import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

function readBookAppointmentSource(): string {
  return fs.readFileSync(
    path.join(import.meta.dirname, "BookAppointmentPage.tsx"),
    "utf8",
  );
}

test("tenant public booking page supports doctor notes without fake booking fee lines", () => {
  const filePath = path.join(import.meta.dirname, "BookAppointmentPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /const \[notes, setNotes\] = useState\(""\)/);
  assert.match(source, /Notes for Doctor \(optional\)/);
  assert.match(source, /const doctorMessage = notes\.trim\(\)/);
  // The note is the visit's Comments alone, never copied into the reason
  // (which the consultation reads as the Chief Complaint) - 27-10-2026.
  assert.match(
    source,
    /reason: `\$\{selectedTypeObj\?\.label \|\| "Consultation"\} booking`,/,
  );
  assert.match(source, /notes:\s*doctorMessage \|\| undefined/);
  assert.doesNotMatch(source, /Booked from tenant public landing page/);
  assert.doesNotMatch(source, /Booking Fee/);
  assert.doesNotMatch(source, /Discount/);
});

test("tenant public booking restart destroys stored public booking draft", () => {
  const bookingPath = path.join(import.meta.dirname, "BookAppointmentPage.tsx");
  const bookingSource = fs.readFileSync(bookingPath, "utf8");
  const landingPath = path.join(import.meta.dirname, "TenantLandingPage.tsx");
  const landingSource = fs.readFileSync(landingPath, "utf8");

  assert.match(
    bookingSource,
    /const shouldRestartBooking = searchParams\.get\("restart"\) === "1"/,
  );
  assert.match(
    bookingSource,
    /if \(shouldRestartBooking\) {\s*sessionStorage\.removeItem\(PUBLIC_BOOKING_DRAFT_KEY\)/,
  );
  assert.match(
    bookingSource,
    /nextParams\.delete\("restart"\)/,
  );
  assert.match(landingSource, /\/book-appointment\?restart=1/);
  assert.match(landingSource, /doctor=\$\{doc\.id\}&restart=1/);
});

/*
 * The point of the restructure: a visitor sees the clinic before the clinic
 * asks who they are. These assert the shape that makes that true, because it is
 * easy to undo by accident — one guarded fetch or one reordered step id and the
 * three identity screens are effectively back at the front.
 */
test("public booking browses doctors, services and slots without a session", () => {
  const source = readBookAppointmentSource();

  // Every browse read goes to the unauthenticated twin.
  const browseCalls = source.match(/publicBrowse: true/g) ?? [];
  assert.equal(
    browseCalls.length,
    4,
    "expected all four browse reads to use the public endpoints",
  );

  // The flow opens on patient registration, then the appointment screens.
  assert.match(source, /useState\(FIRST_BOOKING_STEP\)/);
  assert.match(source, /const BOOKING_STEP_ORDER = \[3, 4, 5, 6, 7, 8\]/);
  assert.match(source, /const FIRST_BOOKING_STEP: number = BOOKING_STEP_ORDER\[0\]/);
});

test("the four visible steps start with the patient's details, end with review", () => {
  const source = readBookAppointmentSource();

  const labels = [...source.matchAll(/label: "([^"]+)", icon:/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(labels, [
    "Your details",
    "Appointment",
    "Date & time",
    "Review & confirm",
  ]);

  // Identity is screen 3, grouped first: the patient is registered before the
  // appointment is chosen.
  assert.match(
    source,
    /\{ id: 1, label: "Your details", icon: Shield, stepIds: \[3\] \}/,
  );
  // A draft that is missing the patient goes back to the details screen first.
  const restore = source.slice(
    source.indexOf("function maxRestorableStepFromDraft"),
  );
  assert.ok(
    restore.indexOf('"patientName"') < restore.indexOf('"appointmentType"'),
  );
});

test("the success screen says the patient is registered and the appointment booked", () => {
  const source = readBookAppointmentSource();

  assert.match(source, /Appointment Booked!/);
  assert.match(source, /is registered as a patient/);
  assert.match(
    source,
    /Patient registered and appointment booked successfully\./,
  );
});

test("the details step carries the email and its code inline", () => {
  const source = readBookAppointmentSource();

  assert.match(source, /booking-otp-\$\{i\}/);
  assert.match(source, /otpSent && !emailVerified/);
  // Continuing past it requires the email to have been verified.
  assert.match(source, /if \(!emailVerified\) \{/);
});

test("a booking with nothing to pay is confirmed, not charged", () => {
  const source = readBookAppointmentSource();

  assert.match(source, /consultFee <= 0\s*\?\s*"Confirm booking"/);
  // And it does not advertise a checkout it will never open.
  assert.match(source, /consultFee > 0 \? \(/);
});

/*
 * Money and patient data have to agree with what the backend will actually do.
 * Both of these were quietly wrong: one quoted a fee the backend never charges,
 * the other asked for something and threw it away.
 */
test("the quoted consultation fee comes from the row that gets invoiced", () => {
  const source = readBookAppointmentSource();

  // `resolveConsultationFee` invoices profile.consultationFee, and the booking
  // doctors endpoint maps that same column into `fee`.
  assert.match(source, /Number\.isFinite\(doctor\.fee\)/);
  // No invented fallback: a doctor with no fee is quoted nothing, as billed.
  assert.doesNotMatch(source, /selectedProcedureOption \? 0 : 500/);
  assert.match(source, /const doctorConsultationFee = doctor\?\.consultationFee \?\? 0;/);
});

test("the age the patient enters reaches the patient record", () => {
  const source = readBookAppointmentSource();

  assert.match(source, /function dateOfBirthFromAge/);
  assert.match(source, /const dateOfBirth = dateOfBirthFromAge\(patientAge\)/);
  assert.match(source, /\.\.\.\(dateOfBirth \? \{ dateOfBirth \} : \{\}\)/);
});

/*
 * A patient reached "Step 4 of 4" and saw a blank page. Two faults met: one
 * failed doctor fetch wiped every choice they had made, and the review step
 * rendered nothing at all when that happened.
 */
test("an empty doctor list does not erase the patient's choices", () => {
  const source = readBookAppointmentSource();

  // The branch is dropped only when there is a list to judge it against.
  assert.ok(
    source.includes("bookingDoctors.length > 0 &&"),
    "the location reset must require a non-empty doctor list",
  );
});

test("review never renders an empty step", () => {
  const source = readBookAppointmentSource();

  assert.ok(
    source.includes("{step === 8 && !doctor && ("),
    "review needs a branch for the incomplete case",
  );
  assert.ok(source.includes("We lost part of your booking"));
  // And it sends the patient to the step that can supply what is missing.
  assert.ok(source.includes("setStep(missingBookingStep)"));
  assert.ok(source.includes("const missingBookingStep ="));
});
