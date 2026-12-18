import assert from "node:assert/strict";
import test from "node:test";
import {
  mapTelecrmSettingsServerError,
  MASKED_TELECRM_TOKEN,
  normalizeTelecrmTokenForApi,
  telecrmSettingsSchema,
} from "./telecrm-settings.helpers.ts";

test("telecrm settings schema requires credentials only when enabled", () => {
  const disabledResult = telecrmSettingsSchema.safeParse({
    enabled: false,
    leadIdentifierApiName: "phone",
  });
  assert.equal(disabledResult.success, true);
  assert.equal(
    disabledResult.success
      ? disabledResult.data.dataScopes.websiteFormData
      : false,
    true,
  );

  const enabledResult = telecrmSettingsSchema.safeParse({
    enabled: true,
    enterpriseId: "",
    asyncAccessToken: "",
    leadIdentifierApiName: "phone",
  });
  assert.equal(enabledResult.success, false);
});

test("telecrm settings schema accepts configured data scopes", () => {
  const result = telecrmSettingsSchema.safeParse({
    enabled: false,
    dataScopes: {
      appointments: true,
      patientBookings: true,
      procedureBookings: false,
      websiteFormData: false,
    },
    leadIdentifierApiName: "phone",
  });

  assert.equal(result.success, true);
  assert.equal(
    result.success ? result.data.dataScopes.patientBookings : false,
    true,
  );
  assert.equal(
    result.success ? result.data.dataScopes.websiteFormData : true,
    false,
  );
});

test("telecrm token normalizer preserves masked or blank tokens", () => {
  assert.equal(normalizeTelecrmTokenForApi(MASKED_TELECRM_TOKEN), undefined);
  assert.equal(normalizeTelecrmTokenForApi("   "), undefined);
  assert.equal(normalizeTelecrmTokenForApi(" token "), "token");
});

test("telecrm server errors map to form fields", () => {
  assert.equal(
    mapTelecrmSettingsServerError("TeleCRM enterprise ID is required.").field,
    "enterpriseId",
  );
  assert.equal(
    mapTelecrmSettingsServerError("TeleCRM async token is required.").field,
    "asyncAccessToken",
  );
});
