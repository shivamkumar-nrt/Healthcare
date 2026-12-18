import test from "node:test";
import assert from "node:assert/strict";
import {
  buildProcessUnitSchema,
  describeShelfLife,
  quarantineSchema,
  readShelfLifeHours,
  toProcessPayload,
  type ComponentMasterOption,
} from "./inventory.validation.ts";

const masters: ComponentMasterOption[] = [
  { code: "PRBC", name: "Packed RBC", shelfLifeHours: 840 },
  { code: "FFP", name: "Plasma", shelfLifeHours: 8760 },
  { code: "PLT", name: "Platelets", shelfLifeHours: null },
];
const schema = buildProcessUnitSchema(masters);
const row = (componentCode: string, volumeMl = "", storageLocationId = "") => ({
  componentCode,
  volumeMl,
  storageLocationId,
});

test("accepts a valid unit with distinct components", () => {
  const result = schema.safeParse({
    unitId: "u1",
    components: [row("PRBC", "250"), row("FFP", "")],
  });
  assert.equal(result.success, true);
});

test("requires a unit", () => {
  const result = schema.safeParse({ unitId: "", components: [row("PRBC")] });
  assert.equal(result.success, false);
});

test("blocks duplicate component codes", () => {
  const result = schema.safeParse({
    unitId: "u1",
    components: [row("PRBC"), row("PRBC")],
  });
  assert.equal(result.success, false);
  if (!result.success) {
    assert.deepEqual(result.error.issues[0].path, ["components", 1, "componentCode"]);
  }
});

test("blocks components whose master has no shelf life", () => {
  const result = schema.safeParse({ unitId: "u1", components: [row("PLT")] });
  assert.equal(result.success, false);
  if (!result.success) {
    assert.match(result.error.issues[0].message, /shelf life/);
  }
});

test("enforces 1 to 10 components", () => {
  assert.equal(schema.safeParse({ unitId: "u1", components: [] }).success, false);
  const eleven = Array.from({ length: 11 }, (_, i) => row(`C${i}`));
  assert.equal(schema.safeParse({ unitId: "u1", components: eleven }).success, false);
  const ten = Array.from({ length: 10 }, (_, i) => row(`C${i}`));
  assert.equal(schema.safeParse({ unitId: "u1", components: ten }).success, true);
});

test("validates volume bounds", () => {
  for (const bad of ["0", "5001", "12.5", "abc", "-3"]) {
    assert.equal(
      schema.safeParse({ unitId: "u1", components: [row("PRBC", bad)] }).success,
      false,
      bad,
    );
  }
  assert.equal(
    schema.safeParse({ unitId: "u1", components: [row("PRBC", "5000")] }).success,
    true,
  );
});

test("toProcessPayload omits empty optional fields and parses volume", () => {
  assert.deepEqual(
    toProcessPayload({
      unitId: "u1",
      components: [row("PRBC", "250", "loc"), row("FFP")],
    }),
    {
      unitId: "u1",
      components: [
        { componentCode: "PRBC", volumeMl: 250, storageLocationId: "loc" },
        { componentCode: "FFP" },
      ],
    },
  );
});

test("readShelfLifeHours only trusts positive numbers", () => {
  assert.equal(readShelfLifeHours({ shelfLifeHours: 24 }), 24);
  assert.equal(readShelfLifeHours({ shelfLifeHours: 0 }), null);
  assert.equal(readShelfLifeHours({ shelfLifeHours: "24" }), null);
  assert.equal(readShelfLifeHours({}), null);
  assert.equal(readShelfLifeHours(null), null);
});

test("describeShelfLife explains both cases", () => {
  assert.equal(describeShelfLife(masters[0]), "Expires 840 hours after processing");
  assert.match(describeShelfLife(masters[2]), /cannot be processed/);
});

test("quarantine reason is required and trimmed", () => {
  assert.equal(quarantineSchema.safeParse({ reason: "  " }).success, false);
  assert.equal(quarantineSchema.safeParse({ reason: "ab" }).success, false);
  const ok = quarantineSchema.safeParse({ reason: "  Cold chain breach  " });
  assert.equal(ok.success, true);
  if (ok.success) assert.equal(ok.data.reason, "Cold chain breach");
});
