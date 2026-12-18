import assert from "node:assert/strict";
import test from "node:test";

import type { IpdBedResponseDto } from "@/services/ipd-admissions.service";
import {
  countByStatus,
  filterBeds,
  groupBedsByLocation,
  isBedFreeFor,
  occupancyPercent,
  sinceLabel,
} from "./bed-board.helpers";

function bed(overrides: Partial<IpdBedResponseDto>): IpdBedResponseDto {
  return {
    id: "bed",
    branchId: "branch-1",
    bedNumber: "B1",
    category: "General",
    features: [],
    status: "Vacant",
    statusNote: null,
    statusChangedAt: null,
    roomId: "room-1",
    roomName: "Room 1",
    roomType: "Ward",
    roomBedCount: 2,
    wardId: "ward-1",
    wardName: "General Ward",
    wardType: "General",
    ratePerDay: 1500,
    floorId: "floor-0",
    floorName: "Ground Floor",
    floorNumber: 0,
    buildingId: "building-1",
    buildingName: "Main Block",
    currentAdmissionId: null,
    reservedForPatientId: null,
    reservedForPatientName: null,
    ...overrides,
  };
}

test("a bed is free for anyone when vacant, and only for its patient when reserved", () => {
  assert.equal(isBedFreeFor(bed({ status: "Vacant" }), null), true);
  const held = bed({ status: "Reserved", reservedForPatientId: "p-1" });
  assert.equal(isBedFreeFor(held, "p-1"), true);
  assert.equal(isBedFreeFor(held, "p-2"), false);
  assert.equal(isBedFreeFor(held, null), false);
  assert.equal(isBedFreeFor(bed({ status: "Under Cleaning" }), "p-1"), false);
});

test("occupancy leaves out-of-service beds out of the base", () => {
  const counts = countByStatus([
    bed({ status: "Occupied" }),
    bed({ status: "Vacant" }),
    bed({ status: "Out of Service" }),
  ]);
  assert.equal(counts.total, 3);
  assert.equal(occupancyPercent(counts), 50);
  assert.equal(occupancyPercent(countByStatus([])), 0);
});

test("groups floors bottom-up, then wards, rooms and beds in natural order", () => {
  const floors = groupBedsByLocation([
    bed({ id: "a", floorId: "floor-1", floorName: "First Floor", floorNumber: 1, wardId: "icu", wardName: "ICU", roomId: "bay", roomName: "ICU Bay", bedNumber: "B10" }),
    bed({ id: "b", floorId: "floor-1", floorName: "First Floor", floorNumber: 1, wardId: "icu", wardName: "ICU", roomId: "bay", roomName: "ICU Bay", bedNumber: "B2", status: "Occupied" }),
    bed({ id: "c", roomId: "pvt", roomName: "Private 1", roomBedCount: 1 }),
  ]);

  assert.deepEqual(floors.map((f) => f.floorName), ["Ground Floor", "First Floor"]);
  assert.equal(floors[0].wards[0].rooms[0].isPrivate, true);
  const bay = floors[1].wards[0].rooms[0];
  assert.equal(bay.isPrivate, false);
  assert.deepEqual(bay.beds.map((b) => b.bedNumber), ["B2", "B10"]);
  assert.equal(floors[1].wards[0].counts.Occupied, 1);
  assert.equal(floors[1].counts.total, 2);
});

test("filters by location, status and a search across bed and patient", () => {
  const beds = [
    { ...bed({ id: "a", bedNumber: "B1" }), occupant: null },
    {
      ...bed({ id: "b", bedNumber: "B2", status: "Occupied", wardId: "ward-2" }),
      occupant: { patientName: "Ravi Kumar", patientUhid: "000123", admissionNumber: "IPD-1" },
    },
  ];
  assert.deepEqual(filterBeds(beds, { status: "Occupied" }).map((b) => b.id), ["b"]);
  assert.deepEqual(filterBeds(beds, { wardId: "ward-1" }).map((b) => b.id), ["a"]);
  assert.deepEqual(filterBeds(beds, { search: "ravi" }).map((b) => b.id), ["b"]);
  assert.deepEqual(filterBeds(beds, { search: "000123" }).map((b) => b.id), ["b"]);
  assert.equal(filterBeds(beds, {}).length, 2);
});

test("since label scales from minutes to days", () => {
  const now = new Date("2026-10-06T12:00:00Z");
  assert.equal(sinceLabel(null, now), null);
  assert.equal(sinceLabel("2026-10-06T11:30:00Z", now), "30m");
  assert.equal(sinceLabel("2026-10-06T07:00:00Z", now), "5h");
  assert.equal(sinceLabel("2026-10-03T12:00:00Z", now), "3d");
});
