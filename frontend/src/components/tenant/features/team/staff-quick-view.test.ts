import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  describeConsultations,
  describeCouncilRegistration,
  formatCalendarDate,
  describeQualifications,
  joinPresent,
  summariseWeeklySchedule,
} from "./staff-quick-view.helpers.ts";

const day = (
  name: string,
  sessions: [string, string][],
  frequency = "every_week",
) => ({
  day: name,
  isWorking: sessions.length > 0,
  frequency,
  sessions: sessions.map(([startTime, endTime]) => ({ startTime, endTime })),
  breaks: [],
});

describe("staff quick view", () => {
  test("groups days with the same hours and notes the frequency", () => {
    const twoSittings: [string, string][] = [
      ["10:00", "14:00"],
      ["16:00", "19:00"],
    ];
    const lines = summariseWeeklySchedule({
      days: [
        day("Monday", twoSittings),
        day("Tuesday", twoSittings),
        day("Wednesday", twoSittings),
        day("Thursday", twoSittings),
        day("Friday", twoSittings),
        day("Saturday", [["10:00", "14:00"]], "second_fourth"),
        day("Sunday", []),
      ],
    });
    assert.deepEqual(lines, [
      "Mon–Fri · 10 am–2 pm, 4 pm–7 pm",
      "Sat (2nd & 4th) · 10 am–2 pm",
    ]);
    assert.deepEqual(summariseWeeklySchedule(null), []);
    const mixed = summariseWeeklySchedule({
      days: [
        {
          ...day("Monday", [
            ["10:00", "14:00"],
            ["16:00", "19:00"],
          ]),
          sessions: [
            { startTime: "10:00", endTime: "14:00", type: "OPD" },
            { startTime: "16:00", endTime: "19:00", type: "Both" },
          ],
        },
      ],
    });
    assert.deepEqual(mixed, [
      "Mon · 10 am–2 pm, 4 pm–7 pm consult + procedures",
    ]);
  });

  test("lists qualifications and consultation fees", () => {
    assert.equal(
      describeQualifications([
        { title: "MBBS" },
        { title: "MD — Dermatology" },
      ]),
      "MBBS, MD — Dermatology",
    );
    assert.deepEqual(
      describeConsultations([
        { name: "General Consultation", amount: 1500 },
        { name: "Review", amount: 0 },
      ]),
      ["General Consultation · ₹1,500", "Review · Included"],
    );
  });

  test("joins only the parts that exist", () => {
    assert.equal(joinPresent("Senior Doctor", ""), "Senior Doctor");
    assert.equal(joinPresent("Senior Doctor", "—"), "Senior Doctor");
    assert.equal(joinPresent("A", "B"), "A · B");
  });
});

describe("council registration in the quick view", () => {
  test("shows the valid-till date that was entered", () => {
    assert.equal(
      describeCouncilRegistration({
        registrationNumber: "DMC/R/12345",
        councilName: "Delhi Medical Council",
        validTill: "2027-10-21",
      }),
      "DMC/R/12345 · Delhi Medical Council · valid till 21 Oct 2027",
    );
  });

  test("leaves it out when none was entered", () => {
    assert.equal(
      describeCouncilRegistration({
        registrationNumber: "DMC/R/12345",
        councilName: "Delhi Medical Council",
        validTill: null,
      }),
      "DMC/R/12345 · Delhi Medical Council",
    );
    assert.equal(formatCalendarDate("not a date"), "");
  });
});
