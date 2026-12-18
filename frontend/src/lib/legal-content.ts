/**
 * Default Privacy Policy and Terms of Use for a clinic running on Klinivate.
 *
 * Plain-language defaults written for an Indian clinic under the Digital
 * Personal Data Protection Act, 2023 (DPDP Act): the clinic is the Data
 * Fiduciary for its patients' data, Klinivate processes it on the clinic's
 * behalf. The clinic name is substituted where known; otherwise the text reads
 * "your clinic".
 *
 * TODO: ASSUMPTION — clarify whether clinics should be able to replace this
 * text with their own (CMS) and who their Grievance Officer contact is; until
 * then the grievance route is the clinic's own contact details plus
 * Klinivate support.
 */

export type LegalDocumentKind = "privacy" | "terms";

export interface LegalSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
}

export interface LegalDocument {
  kind: LegalDocumentKind;
  title: string;
  summary: string;
  lastUpdated: string;
  sections: LegalSection[];
}

/** Bump when the wording changes, so readers can see the text is current. */
export const LEGAL_LAST_UPDATED = "22 October 2026";

export const KLINIVATE_SUPPORT_EMAIL = "support@klinivate.com";

export function resolveLegalClinicName(name?: string | null): string {
  const trimmed = name?.trim();
  return trimmed ? trimmed : "your clinic";
}

function capitalise(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export function buildPrivacyPolicy(clinicName?: string | null): LegalDocument {
  const clinic = resolveLegalClinicName(clinicName);
  const Clinic = capitalise(clinic);

  return {
    kind: "privacy",
    title: "Privacy Policy",
    summary: `How ${clinic} collects, uses and protects your personal and health information, and the rights you have over it.`,
    lastUpdated: LEGAL_LAST_UPDATED,
    sections: [
      {
        heading: "Who we are",
        paragraphs: [
          `${Clinic} provides your medical care and decides how your information is used. Under India's Digital Personal Data Protection Act, 2023 (the "DPDP Act") ${clinic} is the Data Fiduciary for your personal data.`,
          `${Clinic} uses Klinivate, a clinic management and electronic medical records (EMR) platform, to keep your records, book appointments and run this website and patient portal. Klinivate handles your data only on ${clinic}'s instructions, as a Data Processor.`,
        ],
      },
      {
        heading: "What information we collect",
        paragraphs: ["We collect only what we need to look after you:"],
        bullets: [
          "Identity and contact details: name, date of birth, gender, mobile number, email and address.",
          "Health information: symptoms, medical history, diagnoses, prescriptions, vitals, lab and imaging reports, procedures and treatment notes.",
          "Appointments, invoices, payments and refunds. Card and UPI details are handled by our payment gateway; we do not store your full card number.",
          "Insurance details you choose to share, and emergency contact details.",
          "Messages you send us through the portal, chat or support.",
          "Technical information such as device, browser and sign-in times, used to keep your account secure.",
        ],
      },
      {
        heading: "Why we use it",
        paragraphs: [
          "We use your information to provide and coordinate your care, keep accurate medical records, book and remind you about appointments, issue bills and receipts, process payments, answer your questions, and meet our legal and regulatory duties (for example record-keeping and tax rules).",
          "We do not sell your personal data and we do not use your health information for advertising.",
        ],
      },
      {
        heading: "Your consent",
        paragraphs: [
          "We process your data with your consent, which you give when you register, book or use the portal, or as otherwise allowed by law (for example in a medical emergency or to comply with a legal obligation).",
          `You can withdraw your consent at any time by contacting ${clinic}. Withdrawing consent does not affect care already given, and we may still need to keep some records where the law requires it.`,
        ],
      },
      {
        heading: "Who we share it with",
        paragraphs: ["Your information is shared only when needed:"],
        bullets: [
          "Doctors, nurses and staff at the clinic who are involved in your care.",
          "Laboratories, pharmacies and specialists the clinic refers you to.",
          "Your insurer or third-party administrator, when you ask us to raise a claim.",
          "Service providers that help us operate, such as Klinivate (hosting and software), payment gateways and SMS or email providers, under contracts that require them to protect your data.",
          "Government or regulatory authorities, when the law requires it.",
        ],
      },
      {
        heading: "How we protect it",
        paragraphs: [
          "Your records are stored on secured servers. Access is limited to authorised people, protected by sign-in controls, and recorded in audit logs. Information sent between your device and our systems is encrypted.",
          "No system is completely risk-free. If a personal data breach affects you, we will inform you and the Data Protection Board of India as the DPDP Act requires.",
        ],
      },
      {
        heading: "How long we keep it",
        paragraphs: [
          "Medical records are kept for as long as Indian medical and legal rules require, and otherwise only as long as needed for the purposes above. When it is no longer needed, your data is deleted or anonymised.",
        ],
      },
      {
        heading: "Your rights",
        paragraphs: ["Under the DPDP Act you can:"],
        bullets: [
          "Ask for a summary of the personal data we hold about you and how it is used.",
          "Ask us to correct, complete or update your data. You can update many details yourself in the patient portal.",
          "Ask us to erase data we no longer need to keep.",
          "Nominate another person to exercise your rights if you are unable to.",
          "Raise a grievance with us, and if you are not satisfied, complain to the Data Protection Board of India.",
        ],
      },
      {
        heading: "Children",
        paragraphs: [
          "Records for patients under 18 are created and managed with the consent of a parent or lawful guardian, who can exercise these rights on the child's behalf.",
        ],
      },
      {
        heading: "Contact and grievances",
        paragraphs: [
          `For questions, requests or complaints about your data, contact ${clinic} using the details on its website or at the front desk. You can also write to Klinivate at ${KLINIVATE_SUPPORT_EMAIL} or use "Contact Klinivate support" in the patient portal, and we will pass your request to the clinic.`,
          "We will respond within the time the law allows.",
        ],
      },
      {
        heading: "Changes to this policy",
        paragraphs: [
          "We may update this policy from time to time. The date at the top shows when it last changed. Significant changes will be shown in the portal.",
        ],
      },
    ],
  };
}

export function buildTermsOfUse(clinicName?: string | null): LegalDocument {
  const clinic = resolveLegalClinicName(clinicName);
  const Clinic = capitalise(clinic);

  return {
    kind: "terms",
    title: "Terms of Use",
    summary: `The rules for using ${clinic}'s website, online booking and patient portal.`,
    lastUpdated: LEGAL_LAST_UPDATED,
    sections: [
      {
        heading: "About these terms",
        paragraphs: [
          `These terms apply when you use ${clinic}'s website, book appointments online or use the patient portal. The website and portal are run on the Klinivate platform on ${clinic}'s behalf. By using them you agree to these terms and to our Privacy Policy.`,
        ],
      },
      {
        heading: "Not for emergencies",
        paragraphs: [
          "The website, portal and chat are not for medical emergencies. In an emergency, call 112 or go to the nearest hospital.",
          "Information on the website is general and is not a substitute for advice from your doctor.",
        ],
      },
      {
        heading: "Your account",
        paragraphs: [
          "Give accurate details and keep them up to date. Keep your password and one-time codes private; do not share them with anyone, including staff. You are responsible for activity on your account. Tell us straight away if you think someone else has used it.",
          "Family members who share a mobile number each have their own record. Only open records you are allowed to see, such as your own or a child's in your care.",
        ],
      },
      {
        heading: "Appointments and payments",
        paragraphs: [
          "Online bookings depend on the doctor's availability. Where online payment is required, a slot is held for a short time while you pay and is released if payment is not completed.",
          `Fees, cancellation and refund rules are set by ${clinic} and shown when you book. Refunds go back to the original payment method and can take several working days. ${Clinic} may need to reschedule an appointment; if so, we will contact you.`,
        ],
      },
      {
        heading: "Teleconsultations",
        paragraphs: [
          "Video consultations follow India's Telemedicine Practice Guidelines. The doctor may ask you to visit in person if a remote consultation is not suitable. Use a private place and a reliable connection.",
        ],
      },
      {
        heading: "Acceptable use",
        paragraphs: ["Please do not:"],
        bullets: [
          "Try to access another person's records or our systems without permission.",
          "Upload harmful files, spam, or abusive or unlawful content.",
          "Copy, scrape or misuse the website or portal.",
        ],
      },
      {
        heading: "Records and prescriptions",
        paragraphs: [
          "Reports, prescriptions and invoices in the portal are copies of the clinic's records. If something looks wrong, ask the clinic to correct it. Do not alter downloaded documents.",
        ],
      },
      {
        heading: "Availability and liability",
        paragraphs: [
          "We work to keep the service available and accurate but cannot promise it will always be uninterrupted or error-free. To the extent the law allows, neither the clinic nor Klinivate is liable for indirect losses from using the website or portal. Nothing in these terms limits your rights under the Consumer Protection Act, 2019 or any liability that cannot be excluded by law.",
        ],
      },
      {
        heading: "Ending access",
        paragraphs: [
          "We may suspend an account that is misused or to protect patients and the service. You can stop using the portal at any time; your medical records are kept as described in the Privacy Policy.",
        ],
      },
      {
        heading: "Governing law and contact",
        paragraphs: [
          "These terms are governed by the laws of India. For questions, contact the clinic or Klinivate support at " +
            KLINIVATE_SUPPORT_EMAIL +
            ".",
          "We may update these terms; the date at the top shows the latest version.",
        ],
      },
    ],
  };
}

export function buildLegalDocument(
  kind: LegalDocumentKind,
  clinicName?: string | null,
): LegalDocument {
  return kind === "privacy"
    ? buildPrivacyPolicy(clinicName)
    : buildTermsOfUse(clinicName);
}
