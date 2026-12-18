import type { ConsultationSummaryView } from "@/services/appointments.service";
import type { ConsultationPrintTemplate } from "./consultation-print-templates";

/**
 * A made-up consultation for previewing the print designs in Settings >
 * Consultation Layout (17-11-2026), drawn with the clinic's own name, logo and
 * colours. Sections the clinic leaves off the print are left out the same way
 * the server leaves them out (`consultation-print-sections.ts` on the API), so
 * the preview changes as the Print switches do.
 */

export type SamplePrintClinic = {
  name: string;
  logoUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
};

const SAMPLE_ADVICE = ["Steam inhalation twice a day", "Warm fluids, rest"];
const SAMPLE_GENERAL_INSTRUCTIONS = ["Take medicines after food"];

export function buildSampleSummaryView({
  template,
  clinic,
  hidden,
}: {
  template: ConsultationPrintTemplate;
  clinic: SamplePrintClinic;
  hidden: ReadonlySet<string>;
}): ConsultationSummaryView {
  const shown = (sectionId: string) => !hidden.has(sectionId);

  return {
    template,
    title: "GENERAL MEDICINE CONSULTATION",
    subtitle: "CONSULTATION SUMMARY",
    date: "17 November 2026",
    reference: "T-001",
    branchName: "Main Branch",
    clinic: {
      clinicName: clinic.name || "Your Clinic",
      tagline: "Sample preview",
      locality: "City",
      website: null,
      legalName: null,
      logoUrl: clinic.logoUrl,
      primaryColor: clinic.primaryColor,
      secondaryColor: clinic.secondaryColor,
      accentColor: clinic.accentColor,
      consultantLabel: "CONSULTANTS",
      consultants: ["Dr. A. Sharma"],
      addresses: [{ label: "Main Branch", lines: ["12 Park Street", "City"] }],
    },
    patient: {
      name: "Rahul Verma",
      ageGender: "34 Y · Male",
      idLine: "Patient ID 000123  ·  Blood group B+",
      vitals: "BP 122/80 · Pulse 84 · Temp 99.1°F · SpO2 98%",
    },
    doctor: {
      name: "Dr. A. Sharma",
      credentials: "MBBS, MD — General Medicine",
      visitLine: "New visit · 10:15 AM",
      signatureTitle: "Consultant Physician",
    },
    chiefComplaint: shown("chiefComplaint")
      ? "Cough and mild fever for five days."
      : "",
    diagnoses: shown("diagnosis")
      ? [{ name: "Acute bronchitis", code: "J20.9" }]
      : [],
    severity: shown("diagnosisGrading")
      ? { headline: "Moderate", scores: "Cough score 3/5" }
      : null,
    prescriptions: shown("prescriptions")
      ? [
          {
            medicine: "Tab. Azithromycin 500 mg",
            subLine: "Tablet",
            dose: "1 tab",
            frequency: "Once daily",
            duration: "3 days",
            instructions: "After food",
          },
          {
            medicine: "Syp. Ascoril LS",
            subLine: "Syrup",
            dose: "10 ml",
            frequency: "Thrice daily",
            duration: "5 days",
            instructions: "",
          },
        ]
      : [],
    complicationNotice: [
      "Breathlessness, chest pain or fever over 102°F — call the clinic.",
    ],
    content: {
      symptoms: shown("symptoms") ? ["Dry cough", "Low-grade fever"] : [],
      examination: shown("clinicalNotes")
        ? "Scattered wheeze over both lung bases."
        : "",
      clinicalNotes: shown("clinicalNotes") ? "No history of asthma." : "",
      vitals: "BP 122/80 · Pulse 84 · Temp 99.1°F · SpO2 98%",
      allergies: shown("allergies") ? ["Penicillin"] : [],
      investigations: shown("labOrders") ? ["CBC", "Chest X-ray"] : [],
      procedures: shown("procedures")
        ? ["Nebulisation · 18 November 2026"]
        : [],
      followUp: shown("followUp") ? ["24 November 2026 · Review chest"] : [],
      advice: [
        ...(shown("clinicalNotes") ? SAMPLE_ADVICE : []),
        ...(shown("prescriptions") ? SAMPLE_GENERAL_INSTRUCTIONS : []),
      ],
      redFlags: [],
    },
  };
}
