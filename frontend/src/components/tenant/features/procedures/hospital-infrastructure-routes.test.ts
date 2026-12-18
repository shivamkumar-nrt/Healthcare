import assert from "node:assert/strict";
import test from "node:test";
import { legacyHospitalInfrastructurePath } from "./hospital-infrastructure-routes.ts";

test("old room addresses land on the same screen in Hospital Infrastructure", () => {
  assert.equal(legacyHospitalInfrastructurePath(["rooms"]), "/hospital-infrastructure/manage/rooms");
  assert.equal(legacyHospitalInfrastructurePath(["rooms", "add"]), "/hospital-infrastructure/manage/rooms/add");
  assert.equal(
    legacyHospitalInfrastructurePath(["rooms", "abc-1", "duplicate"]),
    "/hospital-infrastructure/manage/rooms/abc-1/duplicate",
  );
  assert.equal(
    legacyHospitalInfrastructurePath(["rooms", "schedule"]),
    "/hospital-infrastructure/manage/rooms/schedule",
  );
});

test("old master addresses land on the same list", () => {
  assert.equal(legacyHospitalInfrastructurePath(["room-masters", "beds"]), "/hospital-infrastructure/manage/beds");
  assert.equal(
    legacyHospitalInfrastructurePath(["room-masters", "bed-categories"]),
    "/hospital-infrastructure/manage/bed-categories",
  );
  // The bare address rendered Room Types.
  assert.equal(legacyHospitalInfrastructurePath(["room-masters"]), "/hospital-infrastructure/manage/room-types");
});

test("anything else was never Hospital Infrastructure", () => {
  assert.equal(legacyHospitalInfrastructurePath(["equipment"]), null);
  assert.equal(legacyHospitalInfrastructurePath(["room-schedule"]), null);
  assert.equal(legacyHospitalInfrastructurePath([]), null);
});
