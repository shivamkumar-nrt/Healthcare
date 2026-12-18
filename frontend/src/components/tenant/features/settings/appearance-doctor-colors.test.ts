import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  buildAppearanceCssVariables,
  buildDoctorColorVariables,
  buildRoomColorVariables,
  doctorColorVariable,
} from "../../../../lib/appearance.ts";
import {
  getAvatarColor,
  getDoctorCalendarColor,
} from "../schedule/schedule-utils.ts";
import {
  buildDefaultAppearanceFormValues,
  buildDoctorColorEntry,
  buildRoomColorEntry,
  toAppearanceFormValues,
  toAppearanceUpdatePayload,
} from "./appearance-settings.helpers.ts";

/**
 * Doctor column colours: chosen per doctor in Settings › Appearance, shown on
 * the OPD calendar's doctor columns.
 */

const DOCTOR = "0f1e2d3c-4b5a-4968-8776-655443322110";

const OPD = fs.readFileSync(
  path.join(import.meta.dirname, "..", "schedule", "ScheduleCalendarPage.tsx"),
  "utf8",
);
const PAGE = fs.readFileSync(
  path.join(import.meta.dirname, "AppearanceSettings.tsx"),
  "utf8",
);

describe("the variable a doctor's colour is read from", () => {
  test("is one per doctor id", () => {
    assert.equal(doctorColorVariable(DOCTOR), `--cal-doctor-${DOCTOR}`);
  });

  test("only for a uuid, since it goes into a style block verbatim", () => {
    assert.equal(doctorColorVariable("x; } body { display: none"), null);
    assert.deepEqual(
      buildDoctorColorVariables({
        [DOCTOR]: "#8A1FF4",
        "not-an-id": "#111111",
        "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d": "red; }",
      }),
      { [`--cal-doctor-${DOCTOR}`]: "#8a1ff4" },
    );
  });

  test("is emitted with the rest of the calendar colours when present", () => {
    const defaults = buildDefaultAppearanceFormValues();
    const variables = buildAppearanceCssVariables({
      typography: {
        fontFamily: defaults.fontFamily,
        headingWeight: defaults.headingWeight,
        bodyWeight: defaults.bodyWeight,
        baseFontSize: defaults.baseFontSize,
        radius: defaults.radius,
        density: defaults.density,
      },
      calendarColors: {
        cardColorBy: defaults.cardColorBy,
        category: defaults.category,
        status: defaults.status,
        visitNature: defaults.visitNature,
        doctor: { [DOCTOR]: "#123456" },
      },
    });
    assert.equal(variables[`--cal-doctor-${DOCTOR}`], "#123456");
  });
});

describe("the OPD calendar's doctor colour", () => {
  test("is the clinic's choice, falling back to the derived colour", () => {
    assert.equal(
      getDoctorCalendarColor(DOCTOR),
      `var(--cal-doctor-${DOCTOR}, ${getAvatarColor(DOCTOR)})`,
    );
  });

  test("every column, appointment and lane colour on the calendar uses it", () => {
    assert.doesNotMatch(OPD, /getAvatarColor\(/);
    assert.match(OPD, /getDoctorCalendarColor\(schedule\.doctor\.id\)/);
    assert.match(OPD, /getDoctorCalendarColor\(doctor\.id\)/);
    assert.match(OPD, /getDoctorCalendarColor\(appointment\.doctorId\)/);
  });

  test("nothing appends hex alpha to it, which a var() cannot take", () => {
    assert.doesNotMatch(OPD, /docColor\}[0-9a-fA-F]{2}/);
    assert.doesNotMatch(OPD, /doctorColor\}[0-9a-fA-F]{2}/);
  });

  test("the page declares the variables from the doctor list's colours", () => {
    assert.match(OPD, /doctor\.calendarColor/);
    assert.match(OPD, /buildDoctorColorVariables\(doctorCalendarColors\)/);
    assert.match(OPD, /<style>\{doctorColorCss\}<\/style>/);
  });
});

describe("the settings form", () => {
  test("loads only doctors that have a hex", () => {
    const values = toAppearanceFormValues({
      typography: {},
      calendarColors: {
        doctor: { [DOCTOR]: "#ABCDEF", other: "nope" },
      },
    } as never);
    assert.deepEqual(values.doctor, { [DOCTOR]: "#abcdef" });
  });

  test("sends null for a cleared doctor, which is what removes it", () => {
    const values = {
      ...buildDefaultAppearanceFormValues(),
      doctor: { [DOCTOR]: null },
    };
    assert.deepEqual(toAppearanceUpdatePayload(values).calendarColors?.doctor, {
      [DOCTOR]: null,
    });
  });

  test("a doctor row opens on, and falls back to, the derived colour", () => {
    const entry = buildDoctorColorEntry({ id: DOCTOR, fullName: "Tapesh" });
    assert.equal(entry.key, DOCTOR);
    assert.equal(entry.cssVar, `--cal-doctor-${DOCTOR}`);
    assert.equal(entry.fallback, getAvatarColor(DOCTOR));
    assert.equal(entry.seed, getAvatarColor(DOCTOR));
  });

  test("the page picks the doctor from a dropdown of the OPD doctor list", () => {
    assert.match(PAGE, /appointmentsService\.getAppointmentDoctors\(\)/);
    assert.match(PAGE, /aria-label=\{`Choose a \$\{noun\}`\}/);
    assert.match(PAGE, /noun="doctor"/);
    assert.match(PAGE, /<EntityColorGroup/);
  });
});

describe("procedure room column colours", () => {
  const ROOM = "2b3c4d5e-6f70-4a81-9b2c-3d4e5f607182";
  const PROCEDURE_CALENDAR = fs.readFileSync(
    path.join(
      import.meta.dirname,
      "..",
      "procedures",
      "ProcedureScheduleCalendar.tsx",
    ),
    "utf8",
  );

  test("are declared as --cal-room-<id>, uuids and hexes only", () => {
    assert.deepEqual(
      buildRoomColorVariables({ [ROOM]: "#F95801", "room-1": "#111111" }),
      { [`--cal-room-${ROOM}`]: "#f95801" },
    );
  });

  test("a room row falls back to, and opens near, the brand colour", () => {
    const entry = buildRoomColorEntry({ id: ROOM, name: "Laser Room 1" });
    assert.equal(entry.cssVar, `--cal-room-${ROOM}`);
    assert.equal(entry.fallback, "var(--brand-primary)");
    assert.match(entry.seed, /^#[0-9a-f]{6}$/i);
  });

  test("the form round-trips rooms beside doctors", () => {
    const values = toAppearanceFormValues({
      typography: {},
      calendarColors: { room: { [ROOM]: "#ABCDEF" } },
    } as never);
    assert.deepEqual(values.room, { [ROOM]: "#abcdef" });
    assert.deepEqual(toAppearanceUpdatePayload(values).calendarColors?.room, {
      [ROOM]: "#abcdef",
    });
  });

  // The procedure calendar's columns are people, not rooms, since 02-11-2026,
  // so room colours no longer reach it; its columns keep the brand colour.
  test("the procedure calendar no longer colours columns by room", () => {
    assert.doesNotMatch(PROCEDURE_CALENDAR, /LANE_COLORS/);
    assert.match(PROCEDURE_CALENDAR, /color: getRoomLaneColor\(lane\.roomId\)/);
    assert.doesNotMatch(PROCEDURE_CALENDAR, /roomColorCss/);
  });

  test("the settings page offers a room dropdown beside the doctor one", () => {
    assert.match(PAGE, /noun="room"/);
    assert.match(PAGE, /procedureRoomsService\.listRooms\(/);
  });
});
