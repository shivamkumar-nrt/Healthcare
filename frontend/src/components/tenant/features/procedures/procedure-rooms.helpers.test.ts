import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PROCEDURE_ROOM_WARD_FILTER_NONE,
  buildProcedureRoomDetailQuery,
  buildProcedureRoomsListQuery,
  buildProcedureRoomScheduleQuery,
  emptyProcedureRoomFormValues,
  mapProcedureRoomSortingToApi,
  procedureRoomFormSchema,
  mapProcedureRoomServerError,
  toProcedureRoomFormValues,
  toProcedureRoomPayload,
} from "./procedure-rooms.helpers.ts";

const BUILDING_ID = "7c2f1b90-0000-4000-8000-000000000001";
const FLOOR_ID = "7c2f1b90-0000-4000-8000-000000000002";
const WARD_ID = "0b0f2a4e-1111-4c2d-9e1f-000000000001";

/** A form that is complete apart from where the room is. */
const placedForm = {
  ...emptyProcedureRoomFormValues,
  name: "OT-1",
  code: "OT-1",
  type: "OT",
  buildingId: BUILDING_ID,
  floorId: FLOOR_ID,
};

test("buildProcedureRoomsListQuery serializes room list filters", () => {
  assert.equal(
    buildProcedureRoomsListQuery(
      {
        search: "ot",
        type: "OT",
        status: "Available",
        floorId: FLOOR_ID,
        wardId: WARD_ID,
      },
      { page: 2, pageSize: 25 },
      { field: "status", direction: "DESC" },
    ),
    `?search=ot&filter.type=%24eq%3AOT&filter.status=%24eq%3AAvailable&filter.floorId=%24eq%3A${FLOOR_ID}&filter.wardId=%24eq%3A${WARD_ID}&page=2&limit=25&sortBy=status%3ADESC`,
  );
});

test("a whole building is asked for as the floors it has", () => {
  // A building is not a column on a room: it is reached through the floor.
  assert.equal(
    buildProcedureRoomsListQuery({ floorId: [FLOOR_ID, BUILDING_ID] }, {}),
    `?filter.floorId=%24in%3A${FLOOR_ID}%2C${BUILDING_ID}&sortBy=createdAt%3ADESC`,
  );
});

test("an empty floor set asks for nothing, rather than for every room", () => {
  // The caller is expected to show an empty list instead of calling with this,
  // but a dropped filter would quietly list the whole tenant, so it is not sent.
  assert.equal(
    buildProcedureRoomsListQuery({ floorId: [] }, {}),
    "?sortBy=createdAt%3ADESC",
  );
});

test("rooms in no ward are asked for as a null ward", () => {
  // That is what an OPD procedure room is: a room on a floor, in no ward.
  assert.equal(
    buildProcedureRoomsListQuery(
      { wardId: PROCEDURE_ROOM_WARD_FILTER_NONE },
      {},
    ),
    "?filter.wardId=%24null&sortBy=createdAt%3ADESC",
  );
});

test("buildProcedureRoomsListQuery defaults latest rooms first", () => {
  assert.equal(
    buildProcedureRoomsListQuery({}, { page: 1, pageSize: 10 }),
    "?page=1&limit=10&sortBy=createdAt%3ADESC",
  );
});

test("buildProcedureRoomDetailQuery serializes date", () => {
  assert.equal(
    buildProcedureRoomDetailQuery({ date: "2026-04-23" }),
    "?date=2026-04-23",
  );
});

test("buildProcedureRoomScheduleQuery serializes schedule params", () => {
  assert.equal(
    buildProcedureRoomScheduleQuery({
      date: "2026-04-23",
      type: "OT",
      roomId: "room-1",
    }),
    "?date=2026-04-23&type=OT&roomId=room-1",
  );
});

test("mapProcedureRoomSortingToApi maps sortable room columns", () => {
  assert.deepEqual(
    mapProcedureRoomSortingToApi([{ id: "floor", desc: true }]),
    {
      field: "floor",
      direction: "DESC",
    },
  );
  assert.equal(
    mapProcedureRoomSortingToApi([{ id: "equipment", desc: false }]),
    undefined,
  );
});

test("emptyProcedureRoomFormValues defaults new rooms to active and available", () => {
  assert.equal(emptyProcedureRoomFormValues.status, "Available");
  assert.equal(emptyProcedureRoomFormValues.isActive, true);
  assert.equal(emptyProcedureRoomFormValues.capacity, "1");
  assert.deepEqual(emptyProcedureRoomFormValues.operatingHours, {
    start: "08:00",
    end: "18:00",
  });
});

test("emptyProcedureRoomFormValues starts a room unplaced", () => {
  assert.equal(emptyProcedureRoomFormValues.buildingId, "");
  assert.equal(emptyProcedureRoomFormValues.floorId, "");
  assert.equal(emptyProcedureRoomFormValues.wardId, "");
});

test("toProcedureRoomPayload trims values and drops blank equipment rows", () => {
  assert.deepEqual(
    toProcedureRoomPayload({
      ...placedForm,
      name: " Minor Procedure Room ",
      code: " pr-1 ",
      type: "Procedure Room",
      capacity: "2",
      status: "Available",
      turnaroundTime: "20",
      notes: " Ready for OPD ",
      lastCleanedAt: "2026-05-04",
      nextMaintenanceDate: "2026-06-01",
      features: [" AC ", "", "Oxygen Supply"],
      equipment: [
        {
          id: " eq-1 ",
          name: " Monitor ",
          status: "Working",
          lastMaintenance: "2026-04-30",
        },
        {
          id: "eq-blank",
          name: "",
          status: "Working",
          lastMaintenance: "",
        },
      ],
    }),
    {
      name: "Minor Procedure Room",
      code: "pr-1",
      type: "Procedure Room",
      floorId: FLOOR_ID,
      capacity: 2,
      status: "Available",
      features: ["AC", "Oxygen Supply"],
      operatingHours: {
        start: "08:00",
        end: "18:00",
      },
      turnaroundTime: 20,
      isActive: true,
      notes: "Ready for OPD",
      lastCleanedAt: "2026-05-04T00:00:00.000Z",
      nextMaintenanceDate: "2026-06-01",
      equipment: [
        {
          id: "eq-1",
          name: "Monitor",
          status: "Working",
          lastMaintenance: "2026-04-30",
        },
      ],
    },
  );
});

test("the payload sends the floor and nothing else about where the room is", () => {
  // The server reads the building and the branch off the floor, so sending
  // them would be a second answer to a question that already has one.
  const payload = toProcedureRoomPayload(placedForm);
  assert.equal("buildingId" in payload, false);
  assert.equal("branchId" in payload, false);
  assert.equal("floor" in payload, false);
  assert.equal("building" in payload, false);
  assert.equal(payload.floorId, FLOOR_ID);
});

test("toProcedureRoomFormValues maps detail response into edit form values", () => {
  assert.deepEqual(
    toProcedureRoomFormValues({
      name: "OT-1",
      code: "OT-1",
      type: "OT",
      floorId: FLOOR_ID,
      buildingId: BUILDING_ID,
      wardId: null,
      capacity: 1,
      status: "Maintenance",
      operatingHours: { start: "07:00", end: "19:00" },
      turnaroundTime: 45,
      isActive: false,
      notes: null,
      lastCleanedAt: "2026-05-04T09:15:00.000Z",
      nextMaintenanceDate: "2026-06-10",
      features: ["HEPA Filtration"],
      equipment: [
        {
          id: "eq-1",
          name: "Anesthesia Machine",
          status: "Needs Repair",
          lastMaintenance: null,
        },
      ],
    }),
    {
      name: "OT-1",
      code: "OT-1",
      type: "OT",
      buildingId: BUILDING_ID,
      floorId: FLOOR_ID,
      wardId: "",
      capacity: "1",
      status: "Maintenance",
      operatingHours: { start: "07:00", end: "19:00" },
      turnaroundTime: "45",
      isActive: false,
      notes: "",
      lastCleanedAt: "2026-05-04",
      nextMaintenanceDate: "2026-06-10",
      features: ["HEPA Filtration"],
      equipment: [
        {
          id: "eq-1",
          name: "Anesthesia Machine",
          status: "Needs Repair",
          lastMaintenance: "",
        },
      ],
    },
  );
});

test("mapProcedureRoomServerError maps duplicate room messages to fields", () => {
  const calls: Array<[string, string]> = [];
  const mapped = mapProcedureRoomServerError(
    "Procedure room code already exists.",
    (field, issue) => calls.push([field, issue.message]),
  );

  assert.equal(mapped, true);
  assert.deepEqual(calls, [["code", "Procedure room code already exists."]]);
});

test("the room form requires a building and a floor", () => {
  const unplaced = procedureRoomFormSchema.safeParse({
    ...emptyProcedureRoomFormValues,
    name: "OT-1",
    code: "OT-1",
    type: "OT",
  });
  assert.equal(unplaced.success, false);
  assert.deepEqual(
    unplaced.success
      ? []
      : unplaced.error.issues.map((issue) => [issue.path[0], issue.message]),
    [
      ["buildingId", "Building is required"],
      ["floorId", "Floor is required"],
    ],
  );

  assert.equal(procedureRoomFormSchema.safeParse(placedForm).success, true);
});

test("the ward is optional: a room on a floor and in no ward is an OPD room", () => {
  assert.equal(
    procedureRoomFormSchema.safeParse({ ...placedForm, wardId: "" }).success,
    true,
  );
  const payload = toProcedureRoomPayload({ ...placedForm, wardId: "" });
  assert.equal("wardId" in payload, false);
});

test("a ward room sends its ward alongside its floor", () => {
  const payload = toProcedureRoomPayload({
    ...placedForm,
    name: "General Ward A",
    code: "GW-A",
    type: "Ward",
    wardId: WARD_ID,
  });
  assert.equal("wardId" in payload ? payload.wardId : undefined, WARD_ID);
  assert.equal(payload.floorId, FLOOR_ID);
});

test("mapProcedureRoomServerError puts branch refusals on the floor field", () => {
  // The floor is what carries the branch now, so that is the field to mark.
  for (const message of [
    "Branch access denied",
    "Branch not found",
    "branchId must be a UUID",
  ]) {
    const calls: Array<[string, string]> = [];
    mapProcedureRoomServerError(message, (field, issue) =>
      calls.push([field, issue.message]),
    );
    assert.deepEqual(calls, [["floorId", message]]);
  }
});

test("mapProcedureRoomServerError puts a ward refusal on the ward field", () => {
  const calls: Array<[string, string]> = [];
  mapProcedureRoomServerError(
    "The selected ward is not on the selected floor.",
    (field, issue) => calls.push([field, issue.message]),
  );
  assert.deepEqual(calls, [
    ["wardId", "The selected ward is not on the selected floor."],
  ]);
});

test("buildProcedureRoomsListQuery sends the asked-for branch", () => {
  assert.equal(
    buildProcedureRoomsListQuery({ branchId: "branch-1" }, { page: 1 }),
    "?branchId=branch-1&page=1&sortBy=createdAt%3ADESC",
  );
});

test("a room opens on the building and floor it was saved on", () => {
  const values = toProcedureRoomFormValues({
    name: "General Ward A",
    code: "GW-A",
    type: "Ward",
    floorId: FLOOR_ID,
    buildingId: BUILDING_ID,
    wardId: WARD_ID,
    capacity: 10,
    status: "Available",
    operatingHours: { start: "00:00", end: "23:59" },
    turnaroundTime: 0,
    isActive: true,
    notes: null,
    lastCleanedAt: null,
    nextMaintenanceDate: null,
    features: [],
    equipment: [],
  });
  assert.equal(values.buildingId, BUILDING_ID);
  assert.equal(values.floorId, FLOOR_ID);
  assert.equal(values.wardId, WARD_ID);
});

test("a room whose building did not load opens with the building blank", () => {
  // The floor picker is driven by the building, so it has to be answerable.
  const values = toProcedureRoomFormValues({
    name: "OT-1",
    code: "OT-1",
    type: "OT",
    floorId: FLOOR_ID,
    buildingId: null,
    capacity: 1,
    status: "Available",
    operatingHours: { start: "07:00", end: "19:00" },
    turnaroundTime: 45,
    isActive: true,
    features: [],
    equipment: [],
  });
  assert.equal(values.buildingId, "");
  assert.equal(values.floorId, FLOOR_ID);
});
