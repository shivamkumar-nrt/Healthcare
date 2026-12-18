import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  emptyLabReportSettingsValues,
  labReportSettingsSchema,
} from "./lab-report-settings.validation.ts";

describe("lab report settings validation", () => {
  test("accepts the defaults with no email or phone", () => {
    assert.equal(
      labReportSettingsSchema.safeParse(emptyLabReportSettingsValues).success,
      true,
    );
  });

  test("accepts a hex colour, email and phone", () => {
    const result = labReportSettingsSchema.safeParse({
      reportColor: "#0f766e",
      labName: "City Diagnostics",
      logoUrl: "/public/uploads/logo.png",
      showWatermark: true,
      labEmail: "lab@clinic.com",
      labPhone: "+91 80 4567 8901",
    });
    assert.equal(result.success, true);
  });

  test("rejects a bad colour, email and phone", () => {
    const result = labReportSettingsSchema.safeParse({
      reportColor: "teal",
      labName: "",
      logoUrl: "",
      showWatermark: false,
      labEmail: "not-an-email",
      labPhone: "abc",
    });
    assert.equal(result.success, false);
    if (!result.success) {
      const paths = result.error.issues.map((issue) => issue.path[0]);
      assert.deepEqual(paths.sort(), ["labEmail", "labPhone", "reportColor"]);
    }
  });
});
