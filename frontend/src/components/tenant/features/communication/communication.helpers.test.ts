import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  buildLogListQuery,
  buildTemplateFormSchema,
  channelTabLabel,
  describeReason,
  extractVariables,
  insertVariable,
  parseParamList,
  testRecipientSchema,
  toSaveTemplatePayload,
  toTemplateFormValues,
  type TemplateContent,
} from "./communication.helpers.ts";

const content: TemplateContent = {
  channel: "whatsapp",
  language: "en",
  subject: "Booked",
  body: "Hi {{patientName}}",
  defaultSubject: "Booked",
  defaultBody: "Hi {{patientName}}",
  hasCustom: false,
  isActive: false,
  whatsappTemplateName: "booking_v2",
  whatsappTemplateLanguage: "en",
  whatsappTemplateParams: ["patientName", "appointmentDate"],
  smsDltTemplateId: null,
  updatedAt: null,
};

describe("communication template form", () => {
  const schema = buildTemplateFormSchema(
    ["patientName", "appointmentDate"],
    "whatsapp",
  );
  const valid = toTemplateFormValues(content);

  test("accepts known variables and conditionals", () => {
    assert.equal(
      schema.safeParse({
        ...valid,
        body: "Hi {{patientName}}{{#if appointmentDate}} on {{appointmentDate}}{{/if}}",
      }).success,
      true,
    );
  });

  test("names an unknown variable on the field it is in", () => {
    const result = schema.safeParse({ ...valid, body: "Hi {{doctorName}}" });
    assert.equal(result.success, false);
    assert.equal(result.error?.issues[0].path[0], "body");
    assert.match(result.error?.issues[0].message ?? "", /\{\{doctorName\}\}/);
  });

  test("refuses an unclosed {{#if}}", () => {
    const result = schema.safeParse({
      ...valid,
      body: "{{#if patientName}}Hi",
    });
    assert.equal(result.success, false);
    assert.match(result.error?.issues[0].message ?? "", /\{\{\/if\}\}/);
  });

  test("requires a template name when WhatsApp variables are listed", () => {
    const result = schema.safeParse({
      ...valid,
      whatsappTemplateName: "",
      whatsappTemplateParams: "patientName",
    });
    assert.equal(result.success, false);
    assert.equal(result.error?.issues[0].path[0], "whatsappTemplateName");
  });

  test("refuses an unknown WhatsApp template variable", () => {
    const result = schema.safeParse({
      ...valid,
      whatsappTemplateParams: "patientName, batchNo",
    });
    assert.equal(result.success, false);
    assert.equal(result.error?.issues[0].path[0], "whatsappTemplateParams");
  });

  test("sends provider fields only for their own channel", () => {
    assert.deepEqual(toSaveTemplatePayload(valid, "whatsapp"), {
      subject: "Booked",
      body: "Hi {{patientName}}",
      isActive: true,
      whatsappTemplateName: "booking_v2",
      whatsappTemplateLanguage: "en",
      whatsappTemplateParams: ["patientName", "appointmentDate"],
    });
    assert.deepEqual(
      toSaveTemplatePayload({ ...valid, smsDltTemplateId: " 123 " }, "sms"),
      {
        subject: "Booked",
        body: "Hi {{patientName}}",
        isActive: true,
        smsDltTemplateId: "123",
      },
    );
  });
});

describe("communication helpers", () => {
  test("extracts each variable once, conditionals included", () => {
    assert.deepEqual(
      extractVariables("{{a}} {{#if b}}{{b}}{{else}}x{{/if}} {{a}}"),
      ["a", "b"],
    );
  });

  test("inserts a variable at the cursor", () => {
    assert.deepEqual(insertVariable("Hi !", "patientName", 3, 3), {
      text: "Hi {{patientName}}!",
      cursor: 18,
    });
    assert.deepEqual(insertVariable("Hi", "x", null, null), {
      text: "Hi{{x}}",
      cursor: 7,
    });
  });

  test("reads a WhatsApp variable list loosely", () => {
    assert.deepEqual(parseParamList("{{patientName}}, appointmentDate  time"), [
      "patientName",
      "appointmentDate",
      "time",
    ]);
  });

  test("checks the test recipient against the channel", () => {
    assert.equal(
      testRecipientSchema("email").safeParse({ recipient: "+919876543210" })
        .success,
      false,
    );
    assert.equal(
      testRecipientSchema("sms").safeParse({ recipient: "+919876543210" })
        .success,
      true,
    );
    assert.equal(
      testRecipientSchema("email").safeParse({ recipient: "a@b.co" }).success,
      true,
    );
  });

  test("describes API reason codes in words", () => {
    assert.equal(describeReason("missing_phone_recipient"), "No mobile number");
    assert.equal(describeReason(null), "—");
    assert.equal(describeReason("some_new_code"), "some new code");
  });

  test("labels a pharmacy message's single tab for both channels", () => {
    assert.equal(channelTabLabel("whatsapp", true), "WhatsApp & Email");
    assert.equal(channelTabLabel("sms", false), "SMS");
  });

  test("builds the message log query in nestjs-paginate form", () => {
    const query = new URLSearchParams(
      buildLogListQuery({
        page: 2,
        limit: 50,
        search: " 4412 ",
        eventId: "booking_confirmation",
        channel: "all",
        status: "FAILED",
        fromDate: "2026-10-01",
        toDate: "2026-10-22",
      }).slice(1),
    );
    assert.equal(query.get("page"), "2");
    assert.equal(query.get("limit"), "50");
    assert.equal(query.get("sortBy"), "createdAt:DESC");
    assert.equal(query.get("search"), "4412");
    assert.equal(query.get("filter.eventId"), "$eq:booking_confirmation");
    assert.equal(query.get("filter.channel"), null);
    assert.equal(query.get("filter.status"), "$eq:FAILED");
    assert.equal(
      query.get("filter.createdAt"),
      "$btw:2026-10-01T00:00:00,2026-10-22T23:59:59.999",
    );
  });

  test("ignores a status the API does not know", () => {
    const query = new URLSearchParams(
      buildLogListQuery({ page: 1, limit: 20, status: "LOST" }).slice(1),
    );
    assert.equal(query.get("filter.status"), null);
  });
});
