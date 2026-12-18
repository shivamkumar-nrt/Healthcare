import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  directoryHref,
  doctorIdFromSegment,
  doctorPath,
  slugifyName,
} from "./directory-paths";

const ID = "3f2b8c1e-9a4d-4b7e-8f21-0c5d6e7a8b9c";

describe("directory paths", () => {
  test("puts a readable name before the doctor id", () => {
    assert.equal(
      doctorPath({ id: ID, name: "Dr. Asha Méhta" }),
      `/doctors/dr-asha-mehta-${ID}`,
    );
    assert.equal(doctorPath({ id: ID, name: "  " }), `/doctors/${ID}`);
  });

  test("trusts only the trailing id of a segment", () => {
    assert.equal(doctorIdFromSegment(`asha-mehta-${ID}`), ID);
    assert.equal(doctorIdFromSegment(`old-name-${ID.toUpperCase()}`), ID);
    assert.equal(doctorIdFromSegment("asha-mehta"), null);
    assert.equal(doctorIdFromSegment(`${ID}-extra`), null);
  });

  test("slugifies names safely", () => {
    assert.equal(slugifyName("<script>alert(1)</script>"), "script-alert-1-script");
  });

  test("builds list URLs without empty values or page 1", () => {
    assert.equal(
      directoryHref("/doctors", { q: "", specialty: "Cardiology", page: 1 }),
      "/doctors?specialty=Cardiology",
    );
    assert.equal(
      directoryHref("/hospitals", { city: "Jaipur", page: 3 }),
      "/hospitals?city=Jaipur&page=3",
    );
    assert.equal(directoryHref("/hospitals", {}), "/hospitals");
  });
});
