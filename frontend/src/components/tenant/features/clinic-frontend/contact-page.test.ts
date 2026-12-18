import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("public contact page submits enquiries through RHF and the public API service", () => {
  const filePath = path.join(import.meta.dirname, "ContactPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /useForm<ContactEnquiryFormValues>/);
  assert.match(source, /zodResolver\(contactEnquirySchema\)/);
  assert.match(source, /submitPublicContactEnquiry\(/);
  assert.match(source, /setError\("root"/);
  assert.doesNotMatch(source, /const \[formData, setFormData\]/);
});
