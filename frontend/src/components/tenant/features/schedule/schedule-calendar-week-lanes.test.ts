import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * The week view is seven days, and each booking in it names its doctor.
 *
 * Two designs were tried before this one. The first was a single merged column
 * per day with every doctor's bookings poured in under one colour — it answered
 * "is Thursday busy" and nothing else, because whose booking a card was could
 * not be read off it at all. The second subdivided each day by doctor, which is
 * what the reference product does; but the reference clinic rosters three
 * doctors and this one rosters eight, so a week became fifty-six columns of
 * which about six fit on screen, and a "week view" showed one day.
 *
 * So: the day stays one column, all seven of them visible, and the missing fact
 * moves onto the card, which is where it was needed in the first place.
 */

const dir = import.meta.dirname;
const PAGE = fs.readFileSync(path.join(dir, "ScheduleCalendarPage.tsx"), "utf8");

const weekLanes = PAGE.slice(
  PAGE.indexOf("const doctorDateLanes = useMemo"),
  PAGE.indexOf("const calendarLanes = useMemo"),
);

const card = PAGE.slice(
  PAGE.indexOf("const renderBookedAppointmentCard = ("),
  PAGE.indexOf("const renderMoreAppointmentsCard = ("),
);

describe("a week column is one day of the clinic", () => {
  test("there is exactly one lane per day, not one per doctor per day", () => {
    // `flatMap` over the doctors is the reverted design; `map` over the dates
    // is seven lanes for seven days.
    assert.match(weekLanes, /doctorDateColumnDates\.map\(/);
    assert.doesNotMatch(
      weekLanes,
      /doctorDateColumnDates\.flatMap/,
      "the week is subdivided by doctor again, which puts 56 columns on screen",
    );
    assert.match(weekLanes, /id: `date-lane-\$\{laneDateKey\}`/);
  });

  test("the lane says it holds every doctor, so the cards know to name one", () => {
    assert.match(weekLanes, /showsAllDoctors: true/);
    // No doctor owns the column; leaving a stale id here would silently filter
    // the day down to one person's bookings.
    assert.match(weekLanes, /doctorId: ""/);
  });

  test("a day lane takes every visible doctor's bookings, a doctor lane one doctor's", () => {
    const entries = PAGE.slice(
      PAGE.indexOf("const timelineEntriesByLane = useMemo"),
      PAGE.indexOf("const timeLabels = useMemo"),
    );
    assert.match(entries, /lane\.showsAllDoctors/);
    assert.match(entries, /weekDoctorIdFilter\.has\(appointment\.doctorId\)/);
    assert.match(entries, /appointment\.doctorId === lane\.doctorId/);
    // Read off the lane, not the view mode, so the grid stays ignorant of which
    // view it is drawing.
    assert.doesNotMatch(entries, /isDoctorDateColumnsMode/);
  });
});

describe("a week booking says whose it is", () => {
  test("the card can be asked to name its doctor", () => {
    assert.match(card, /showsDoctor = false/);
    assert.match(card, /formatDoctorChipName\(appointment\.doctorName\)/);
  });

  test("the name sits on the row that always renders", () => {
    // The meta row is dropped on short and stacked cards, and a stacked card in
    // a day column is two doctors booked at the same hour — the one case where
    // the name matters most. So the chip must not be inside `showFullMeta`.
    const topRow = card.slice(
      card.indexOf("{appointment.patientName}"),
      card.indexOf("{showFullMeta ?"),
    );
    assert.ok(topRow.length > 0, "the card's top row could not be located");
    assert.match(topRow, /doctorChipLabel/);
  });

  test("the full name survives in the tooltip and the accessible name", () => {
    // The chip is one word, so abbreviating without a fallback would lose the
    // only thing that tells two doctors with the same given name apart.
    assert.match(card, /aria-label=\{`\$\{formatTime12\(appointment\.time\)\}/);
    assert.match(card, /with \$\{appointment\.doctorName\}/);
    assert.match(card, /title=\{appointment\.doctorName\}/);
  });

  test("a day column's cards take their own doctor's colour, not the lane's", () => {
    const slot = PAGE.slice(
      PAGE.indexOf("{visibleAppointments.map((appointment) =>"),
      PAGE.indexOf("{hasOverflowAppointments"),
    );
    assert.match(
      slot,
      /showsAllDoctors \? appointment\.doctorColor \|\| docColor : docColor/,
    );
    assert.match(slot, /renderCompactCards,\s*\n\s*showsAllDoctors,/);
  });
});

describe("the doctor picker still works in the week", () => {
  test("it is enabled there, since it now chooses whose bookings are drawn", () => {
    // In the day view it chooses which columns exist. A week column is a day,
    // so there it narrows the bookings instead — same control, same meaning,
    // and the only way to read one doctor's week out of a clinic of eight.
    const corner = PAGE.slice(
      PAGE.indexOf("<CalendarGridCorner"),
      PAGE.indexOf("<CalendarGridCorner") + 700,
    );
    assert.match(corner, /disabled=\{allSelectableDoctors\.length === 0\}/);
    assert.doesNotMatch(
      corner,
      /isDoctorDateColumnsMode/,
      "the visible-doctor picker is disabled in the week view again",
    );
    assert.match(weekLanes, /visibleWeekAppointments/);
  });

  test("the default is not a narrowing, because it is not a choice", () => {
    // The default visible set is the doctors rostered today, and a day's
    // bookings can name someone who is not on that roster — a visiting
    // consultant, or a doctor since moved off it. Filtering by the default
    // dropped those out of the grid while the header still counted them and
    // the sidebar still listed them: a day column reading 0 beside a sidebar
    // showing the booking. A day column shows the whole day.
    const filter = PAGE.slice(
      PAGE.indexOf("const weekDoctorIdFilter = useMemo"),
      PAGE.indexOf("const visibleWeekAppointments = useMemo"),
    );
    assert.match(filter, /explicitVisibleDoctorIds\.length === 0/);
    assert.match(filter, /return null;/);
    assert.doesNotMatch(
      filter,
      /visibleDoctorIdSet/,
      "the week narrows by the default set again, which hides bookings",
    );
    // And the explicit pick is the sanitised selection, not the resolved one.
    assert.match(
      PAGE,
      /const explicitVisibleDoctorIds = useMemo\(\s*\(\) =>\s*sanitizeVisibleDoctorIds\(/,
    );
  });

  test("the lane count is the narrowed set, so header and body agree", () => {
    // Counting all appointments while drawing only the picked doctors' would
    // put a badge of 5 over a column holding 2.
    assert.match(
      weekLanes,
      /count: visibleWeekAppointments\.filter\(/,
    );
  });
});
