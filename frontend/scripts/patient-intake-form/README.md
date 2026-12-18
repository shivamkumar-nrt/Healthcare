# Patient Intake Form (paper)

`patient-intake-form.html` is the source of `frontend/public/forms/patient-intake-form.pdf`:
the blank form that **Patients → Export Intake Form** downloads, and that
**Add Patient → Via Intake Form** reads back in with AI.

## The AI reads this form by its wording

`backend/src/modules-tenant/patients/intake/patient-intake-extraction.normalize.ts`
tells the model where each answer is, quoting this form's labels and section
numbers ("Section 1", "Blood group", "If the patient is a minor", …). If you
rename a label, move a field to another section or add a field:

1. Update the prompt and the normalizer in that file (and its spec).
2. Update `patient-intake-scan.helpers.ts` in the frontend so the value reaches
   the Add Patient form, and its "check these" label.
3. Keep tick-box options identical to the Add Patient form's lists; the
   frontend test `patient-intake-scan.helpers.test.ts` checks the labels the
   prompt relies on are still on this form.

Bump the version in the last page's footer (`v3.0`) when the layout changes.

## Regenerating the PDF

Any Chromium-based browser renders it (fonts load from Google Fonts):

1. Serve this folder, e.g. `python -m http.server 8765 --bind 127.0.0.1`.
2. Open `http://127.0.0.1:8765/patient-intake-form.html`.
3. Print → Save as PDF, paper A4, margins None, background graphics on.
   Or with Playwright: `page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true })`.
4. Replace `frontend/public/forms/patient-intake-form.pdf`.

Each `.page` is a fixed A4 sheet; keep each page's content above its footer.
