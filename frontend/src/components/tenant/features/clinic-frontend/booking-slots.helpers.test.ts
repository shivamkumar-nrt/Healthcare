import assert from "node:assert/strict";
import test from "node:test";

import { buildBookingSlotSections } from "./booking-slots.helpers.ts";

test("buildBookingSlotSections groups split clinic sessions into morning and evening blocks", () => {
  const sections = buildBookingSlotSections([
    {
      startTime: "10:00",
      endTime: "10:15",
    },
    {
      startTime: "12:30",
      endTime: "12:45",
    },
    {
      startTime: "18:00",
      endTime: "18:15",
    },
    {
      startTime: "19:30",
      endTime: "19:45",
    },
  ]);

  assert.deepEqual(
    sections.map((section) => ({
      label: section.label,
      starts: section.slots.map((slot) => slot.startTime),
    })),
    [
      {
        label: "Morning",
        starts: ["10:00", "12:30"],
      },
      {
        label: "Evening",
        starts: ["18:00", "19:30"],
      },
    ],
  );
});

test("buildBookingSlotSections falls back to period labels when there is a single continuous session", () => {
  const sections = buildBookingSlotSections([
    {
      startTime: "13:00",
      endTime: "13:30",
    },
    {
      startTime: "13:30",
      endTime: "14:00",
    },
  ]);

  assert.deepEqual(
    sections.map((section) => ({
      label: section.label,
      starts: section.slots.map((slot) => slot.startTime),
    })),
    [
      {
        label: "Afternoon",
        starts: ["13:00", "13:30"],
      },
    ],
  );
});
