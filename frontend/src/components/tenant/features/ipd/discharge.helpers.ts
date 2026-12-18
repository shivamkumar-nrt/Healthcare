import type { AdmissionResponseDto } from "../../../../services/ipd-admissions.service.ts";
import type {
  ClearanceCertificate,
  DischargeCondition,
  DischargeDraft,
  DischargeMedicine,
  DischargeSummary,
  SaveDischargeSummaryPayload,
} from "../../../../services/ipd-discharge.service.ts";
import { escapeHtml, formatMoney } from "./billing.helpers";

/** The summary as the editor holds it: every field a string, the condition possibly unset. */
export interface SummaryForm {
  finalDiagnosis: string;
  hospitalCourse: string;
  proceduresDone: string;
  conditionAtDischarge: DischargeCondition | "";
  dischargeMedications: DischargeMedicine[];
  followUp: string;
  instructions: string;
  redFlags: string;
}

export const emptyMedicine = (): DischargeMedicine => ({
  name: "",
  dose: "",
  route: "",
  frequency: "",
  duration: "",
  instructions: "",
});

export function formFromSummary(
  summary: Partial<DischargeSummary> | null,
  draft?: DischargeDraft | null,
): SummaryForm {
  return {
    finalDiagnosis: summary?.finalDiagnosis ?? draft?.finalDiagnosis ?? "",
    hospitalCourse: summary?.hospitalCourse ?? draft?.hospitalCourse ?? "",
    proceduresDone: summary?.proceduresDone ?? "",
    conditionAtDischarge: summary?.conditionAtDischarge ?? "",
    dischargeMedications: summary?.dischargeMedications ?? draft?.dischargeMedications ?? [],
    followUp: summary?.followUp ?? "",
    instructions: summary?.instructions ?? "",
    redFlags: summary?.redFlags ?? "",
  };
}

/** What is sent to the server: rows with no medicine name are dropped, text is trimmed. */
export function payloadFromForm(form: SummaryForm): SaveDischargeSummaryPayload {
  return {
    finalDiagnosis: form.finalDiagnosis.trim(),
    hospitalCourse: form.hospitalCourse.trim(),
    proceduresDone: form.proceduresDone.trim(),
    ...(form.conditionAtDischarge ? { conditionAtDischarge: form.conditionAtDischarge } : {}),
    dischargeMedications: form.dischargeMedications
      .filter((m) => m.name.trim())
      .map((m) => ({
        name: m.name.trim(),
        dose: m.dose.trim(),
        route: m.route.trim(),
        frequency: m.frequency.trim(),
        duration: m.duration.trim(),
        instructions: m.instructions.trim(),
      })),
    followUp: form.followUp.trim(),
    instructions: form.instructions.trim(),
    redFlags: form.redFlags.trim(),
  };
}

/** Why a summary cannot be signed yet, or null when it can. */
export function signProblem(form: SummaryForm): string | null {
  if (!form.finalDiagnosis.trim()) return "Enter the final diagnosis before signing";
  if (!form.conditionAtDischarge) return "Choose the condition at discharge before signing";
  return null;
}

/** What a discharge dictation can fill in: only the fields that were actually said. */
export interface DischargeDictation {
  finalDiagnosis: string;
  hospitalCourse: string;
  proceduresDone: string;
  conditionAtDischarge: DischargeCondition | null;
  medicines: DischargeMedicine[];
  followUp: string;
  instructions: string;
  redFlags: string;
}

/**
 * Lays a dictation over the summary form. Whatever was not dictated keeps what
 * the form already holds (the chart-based draft or earlier edits); a dictated
 * medicine list replaces the list, because it is the doctor's list for going home.
 */
export function mergeDictation(form: SummaryForm, said: DischargeDictation): SummaryForm {
  const text = (current: string, spoken: string) => (spoken.trim() ? spoken.trim() : current);
  return {
    finalDiagnosis: text(form.finalDiagnosis, said.finalDiagnosis),
    hospitalCourse: text(form.hospitalCourse, said.hospitalCourse),
    proceduresDone: text(form.proceduresDone, said.proceduresDone),
    conditionAtDischarge: said.conditionAtDischarge ?? form.conditionAtDischarge,
    dischargeMedications: said.medicines.length > 0 ? said.medicines : form.dischargeMedications,
    followUp: text(form.followUp, said.followUp),
    instructions: text(form.instructions, said.instructions),
    redFlags: text(form.redFlags, said.redFlags),
  };
}

export function outcomeLabel(status: string): string {
  return status === "Transferred" ? "Referred out" : status === "LAMA" ? "Left against advice" : status;
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const para = (title: string, text: string | null | undefined) =>
  text && text.trim()
    ? `<h2>${escapeHtml(title)}</h2><p>${escapeHtml(text).replace(/\n/g, "<br>")}</p>`
    : "";

/**
 * The discharge summary as a printable page. Every value is escaped:
 * clinicians type free text and none of it may become markup.
 */
export function buildDischargeSummaryHtml(
  admission: Pick<
    AdmissionResponseDto,
    | "patientName"
    | "patientUhid"
    | "patientAge"
    | "patientGender"
    | "admissionNumber"
    | "ward"
    | "bedNumber"
    | "doctorName"
    | "admittedOn"
    | "dischargedOn"
    | "status"
    | "timeOfDeath"
    | "causeOfDeath"
  >,
  summary: DischargeSummary,
): string {
  const meds = summary.dischargeMedications
    .map(
      (m) =>
        `<tr><td>${escapeHtml(m.name)}</td><td>${escapeHtml(m.dose)}</td><td>${escapeHtml(m.route)}</td><td>${escapeHtml(m.frequency)}</td><td>${escapeHtml(m.duration)}</td><td>${escapeHtml(m.instructions)}</td></tr>`,
    )
    .join("");
  const addenda = summary.addenda
    .map(
      (a) =>
        `<p class="add"><b>${escapeHtml(a.authorName)}</b> · ${escapeHtml(when(a.createdAt))}<br>${escapeHtml(a.text).replace(/\n/g, "<br>")}</p>`,
    )
    .join("");
  const unsigned = summary.status !== "Signed";
  return `<!doctype html><html><head><meta charset="utf-8"><title>Discharge summary ${escapeHtml(admission.admissionNumber)}</title>
<style>
body{font:13px/1.5 system-ui,sans-serif;color:#111;margin:24px}
h1{font-size:20px;margin:0 0 4px}h2{font-size:13px;margin:16px 0 4px;text-transform:uppercase;color:#444}
.meta{display:grid;grid-template-columns:1fr 1fr;gap:2px 24px;margin:12px 0}
table{width:100%;border-collapse:collapse}td,th{padding:4px 6px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}
th{font-size:11px;text-transform:uppercase;color:#555}
.draft{color:#b00020;font-weight:700;margin:6px 0}.add{border-left:3px solid #999;padding-left:8px}
.sign{margin-top:28px}
@media print{body{margin:8mm}}
</style></head><body>
<h1>Discharge summary</h1>
${unsigned ? `<div class="draft">DRAFT — not signed</div>` : ""}
<div class="meta">
<div><b>Patient:</b> ${escapeHtml(admission.patientName)}${admission.patientUhid ? ` (${escapeHtml(admission.patientUhid)})` : ""}</div>
<div><b>Age / sex:</b> ${escapeHtml(admission.patientAge ?? "-")} / ${escapeHtml(admission.patientGender ?? "-")}</div>
<div><b>Admission:</b> ${escapeHtml(admission.admissionNumber)}</div>
<div><b>Ward / bed:</b> ${escapeHtml(admission.ward)} / ${escapeHtml(admission.bedNumber)}</div>
<div><b>Admitted:</b> ${escapeHtml(day(admission.admittedOn))}</div>
<div><b>${escapeHtml(admission.status === "Active" ? "Discharge" : outcomeLabel(admission.status))}:</b> ${escapeHtml(admission.dischargedOn ? day(admission.dischargedOn) : "-")}</div>
<div><b>Doctor:</b> ${escapeHtml(admission.doctorName)}</div>
<div><b>Condition at discharge:</b> ${escapeHtml(summary.conditionAtDischarge ?? "-")}</div>
${admission.status === "Expired" ? `<div><b>Time of death:</b> ${escapeHtml(admission.timeOfDeath ? when(admission.timeOfDeath) : "-")}</div><div><b>Cause of death:</b> ${escapeHtml(admission.causeOfDeath ?? "-")}</div>` : ""}
</div>
${para("Final diagnosis", summary.finalDiagnosis)}
${para("Hospital course", summary.hospitalCourse)}
${para("Procedures done", summary.proceduresDone)}
${meds ? `<h2>Medicines on discharge</h2><table><thead><tr><th>Medicine</th><th>Dose</th><th>Route</th><th>Frequency</th><th>Duration</th><th>Instructions</th></tr></thead><tbody>${meds}</tbody></table>` : ""}
${para("Follow-up", summary.followUp)}
${para("Advice", summary.instructions)}
${para("Come back at once if", summary.redFlags)}
${addenda ? `<h2>Addenda</h2>${addenda}` : ""}
<div class="sign">${summary.signedByName ? `Signed by <b>${escapeHtml(summary.signedByName)}</b>${summary.signedAt ? ` on ${escapeHtml(when(summary.signedAt))}` : ""}` : `Prepared by ${escapeHtml(summary.authorName)}`}</div>
</body></html>`;
}

/**
 * The clearance certificate as a printable page. The server only issues one
 * when the account is settled, so this never has to argue the point - it
 * states it, and prints the deposit the hospital still owes back if there is
 * one, so that is not quietly forgotten at the counter.
 *
 * Every value is escaped: all of it is typed by people.
 */
export function buildClearanceCertificateHtml(c: ClearanceCertificate): string {
  const row = (label: string, value: string) =>
    `<div><b>${escapeHtml(label)}:</b> ${escapeHtml(value)}</div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Clearance certificate ${escapeHtml(c.certificateNumber)}</title>
<style>
body{font:13px/1.6 system-ui,sans-serif;color:#111;margin:24px}
h1{font-size:20px;margin:0 0 2px}
.no{font-size:12px;color:#555;margin:0 0 16px}
.meta{display:grid;grid-template-columns:1fr 1fr;gap:2px 24px;margin:12px 0}
.state{margin:18px 0;padding:10px 12px;border:1px solid #0a7;background:#f2fbf7;font-weight:600}
.owed{margin:12px 0;padding:10px 12px;border:1px solid #c80;background:#fffaf0}
table{width:100%;border-collapse:collapse;margin-top:8px}
td,th{padding:4px 6px;border-bottom:1px solid #ddd;text-align:left}
th{font-size:11px;text-transform:uppercase;color:#555}
.sign{margin-top:36px;display:grid;grid-template-columns:1fr 1fr;gap:24px}
.sign div{border-top:1px solid #999;padding-top:4px;font-size:12px;color:#555}
@media print{body{margin:8mm}}
</style></head><body>
<h1>Clearance certificate</h1>
<p class="no">${escapeHtml(c.certificateNumber)} &middot; issued ${escapeHtml(when(c.issuedAt))} by ${escapeHtml(c.issuedByName)}</p>
<div class="meta">
${row("Patient", `${c.patientName}${c.patientNumber ? ` (${c.patientNumber})` : ""}`)}
${row("Admission", c.admissionNumber)}
${row("Admitted", day(c.admittedOn))}
${row(outcomeLabel(c.outcome), c.dischargedOn ? day(c.dischargedOn) : "-")}
${row("Ward / bed", [c.ward, c.bed].filter(Boolean).join(" / ") || "-")}
${row("Doctor", c.doctorName)}
</div>
<div class="state">The account for this admission is settled in full. Nothing is outstanding.</div>
<table>
<tr><th>Final bill</th><th>Billed</th><th>Paid</th></tr>
<tr><td>${escapeHtml(c.billNumber ?? "No bill was raised")}</td><td>${escapeHtml(formatMoney(c.billedAmount))}</td><td>${escapeHtml(formatMoney(c.paidAmount))}</td></tr>
</table>
${
  c.depositHeld > 0.004
    ? `<p class="owed">${escapeHtml(formatMoney(c.depositHeld))} is still held as a deposit and is refundable to the patient.</p>`
    : ""
}
<div class="sign"><div>Billing desk</div><div>Patient / attendant</div></div>
</body></html>`;
}
