import assert from "node:assert/strict";
import test from "node:test";
import {
  DOCTOR_SORTS,
  directoryApiQuery,
  doctorFilterParams,
  parseDirectoryQuery,
} from "./directory-query.ts";

test("parseDirectoryQuery keeps valid doctor filters", () => {
  const query = parseDirectoryQuery(
    {
      teleconsultation: "true",
      acceptingNewPatients: "true",
      gender: "female",
      language: " Hindi ",
      fee: "300-600",
    },
    DOCTOR_SORTS,
  );
  assert.equal(query.teleconsultation, true);
  assert.equal(query.acceptingNewPatients, true);
  assert.equal(query.gender, "female");
  assert.equal(query.language, "Hindi");
  assert.equal(query.fee, "300-600");
});

test("parseDirectoryQuery drops doctor filters the backend would reject", () => {
  const query = parseDirectoryQuery(
    {
      teleconsultation: "yes",
      acceptingNewPatients: "false",
      gender: "unknown",
      language: "x".repeat(60),
      fee: "free",
    },
    DOCTOR_SORTS,
  );
  assert.equal(query.teleconsultation, undefined);
  assert.equal(query.acceptingNewPatients, undefined);
  assert.equal(query.gender, undefined);
  assert.equal(query.language?.length, 40);
  assert.equal(query.fee, undefined);
});

test("directoryApiQuery turns a fee band into its bounds", () => {
  assert.deepEqual(directoryApiQuery({ fee: "300-600", city: "Jaipur" }), {
    city: "Jaipur",
    minFee: 300,
    maxFee: 600,
  });
  const under = directoryApiQuery({ fee: "under-300" });
  assert.equal(under.minFee, undefined);
  assert.equal(under.maxFee, 300);
  const over = directoryApiQuery({ fee: "over-1000" });
  assert.equal(over.minFee, 1000);
  assert.equal(over.maxFee, undefined);
  const none = directoryApiQuery({});
  assert.equal(none.minFee, undefined);
  assert.equal(none.maxFee, undefined);
});

test("doctorFilterParams writes only the filters that are on", () => {
  assert.deepEqual(
    doctorFilterParams({ teleconsultation: true, language: "Tamil" }),
    {
      teleconsultation: "true",
      acceptingNewPatients: undefined,
      gender: undefined,
      language: "Tamil",
      fee: undefined,
    },
  );
});
