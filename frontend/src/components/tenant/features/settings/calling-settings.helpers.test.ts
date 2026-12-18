import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  callingSettingsSchema,
  mapCallingSettingsServerError,
  MASKED_SECRET,
  normalizeSecretForApi,
} from "./calling-settings.helpers.ts";

describe("calling settings helpers", () => {
  test("allows disabled calling without provider credentials", () => {
    const parsed = callingSettingsSchema.safeParse({
      callingEnabled: false,
      defaultProvider: "zoom",
      zoomEnabled: false,
      googleMeetEnabled: false,
    });

    assert.equal(parsed.success, true);
  });

  test("requires Zoom fields when Zoom is the enabled default provider", () => {
    const parsed = callingSettingsSchema.safeParse({
      callingEnabled: true,
      defaultProvider: "zoom",
      zoomEnabled: true,
      zoomAccountId: "",
      zoomClientId: "",
      googleMeetEnabled: false,
    });

    assert.equal(parsed.success, false);
    assert.ok(
      parsed.error.issues.some((issue) =>
        issue.path.includes("zoomAccountId"),
      ),
    );
    assert.ok(
      parsed.error.issues.some((issue) =>
        issue.path.includes("zoomClientId"),
      ),
    );
  });

  test("omits masked secrets from update payloads", () => {
    assert.equal(normalizeSecretForApi(MASKED_SECRET), undefined);
    assert.equal(normalizeSecretForApi("  new-secret  "), "new-secret");
  });

  test("maps provider errors back to stable form fields", () => {
    assert.equal(
      mapCallingSettingsServerError("Zoom credentials are not configured.")
        .field,
      "zoomClientSecret",
    );
    assert.equal(
      mapCallingSettingsServerError("Google token request failed.").field,
      "googleRefreshToken",
    );
  });
});
