/**
 * Option catalogue for the staff and doctor registration wizard.
 *
 * Values are the codes the API stores; labels are what the form shows. Keeping
 * the two apart means a wording change never rewrites stored data.
 */

export type StaffWizardStepId =
  | "identity"
  | "role"
  | "credentials"
  | "booking"
  | "profile"
  | "consent";

export interface StaffWizardStep {
  id: StaffWizardStepId;
  /** Two-digit ordinal shown in the rail, as in the design. */
  ordinal: string;
  label: string;
  title: string;
  description: string;
}

export const STAFF_WIZARD_STEPS: StaffWizardStep[] = [
  {
    id: "identity",
    ordinal: "01",
    label: "Identity",
    title: "Who you are",
    description:
      "The mobile number becomes the login. Everything here stays internal unless it is switched on in step 6.",
  },
  {
    id: "role",
    ordinal: "02",
    label: "Role & posting",
    title: "Role at the clinic",
    description:
      "This decides which fields come next, what is visible inside the EMR, and whether this member appears on the booking page at all.",
  },
  {
    id: "credentials",
    ordinal: "03",
    label: "Credentials",
    title: "Credentials and verification",
    description:
      "Documents are held encrypted and seen only by the administrator verifying this member. They are never published.",
  },
  {
    id: "booking",
    ordinal: "04",
    label: "Booking setup",
    title: "Booking setup",
    description:
      "What patients can book, when, and at what price. This drives the online slot engine directly.",
  },
  {
    id: "profile",
    ordinal: "05",
    label: "Public profile",
    title: "Public profile",
    description:
      "Written for a patient deciding whom to book. Nothing here goes live until it is allowed in step 6 and an administrator verifies this member.",
  },
  {
    id: "consent",
    ordinal: "06",
    label: "Permissions & consent",
    title: "What patients may see",
    description:
      "Every switch is off until it is turned on. These can be changed later from profile settings — the booking page updates within the hour.",
  },
];

/**
 * A step's heading. The consent step asks what patients may see on the
 * booking page, which means nothing to a member patients do not book (a
 * pharmacist, a cashier): for them it is only the declaration.
 */
export function stepHeading(
  step: { id: string; title: string; description: string },
  bookable: boolean,
): { title: string; description: string } {
  if (step.id === "consent" && !bookable) {
    return { title: "Declaration", description: "" };
  }
  return { title: step.title, description: step.description };
}

export interface Option<T extends string = string> {
  value: T;
  label: string;
}

export const GENDER_OPTIONS: Option[] = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "other", label: "Other" },
  { value: "undisclosed", label: "Prefer not to say" },
];

/**
 * The language the platform speaks back to this member.
 *
 * Stored as a code rather than the label so renaming "हिन्दी" never rewrites
 * what is already in the column, which is the rule the rest of this file
 * follows.
 */
export const STAFF_UI_LANGUAGE_OPTIONS: Option[] = [
  { value: "en", label: "English" },
  { value: "hi", label: "हिन्दी" },
];

export const STAFF_CATEGORY_OPTIONS: Option[] = [
  { value: "dermatologist", label: "Dermatologist" },
  { value: "aesthetic_physician", label: "Aesthetic physician" },
  { value: "therapist", label: "Therapist / technician" },
  { value: "nurse", label: "Nurse" },
  { value: "pharmacist", label: "Pharmacist" },
  { value: "front_office", label: "Front office" },
  { value: "management", label: "Management" },
];

/**
 * Categories that can hold a public profile and a bookable calendar. The rest
 * never reach the patient-facing site, so steps 4 and 5 are skipped for them.
 */
export const BOOKABLE_STAFF_CATEGORIES = new Set([
  "dermatologist",
  "aesthetic_physician",
  "therapist",
]);

export const EMPLOYMENT_TYPE_OPTIONS: Option[] = [
  { value: "full_time", label: "Full time" },
  { value: "part_time", label: "Part time" },
  { value: "visiting_consultant", label: "Visiting consultant" },
  { value: "locum", label: "Locum" },
  { value: "trainee", label: "Trainee / observer" },
];

export const MEDICAL_COUNCIL_OPTIONS: Option[] = [
  { value: "Delhi Medical Council", label: "Delhi Medical Council" },
  { value: "National Medical Commission", label: "National Medical Commission" },
  { value: "Haryana Medical Council", label: "Haryana Medical Council" },
  {
    value: "Uttar Pradesh Medical Council",
    label: "Uttar Pradesh Medical Council",
  },
  { value: "Other state council", label: "Other state council" },
];

export const POSTGRADUATE_DEGREE_OPTIONS: Option[] = [
  { value: "", label: "None" },
  {
    value: "MD — Dermatology, Venereology & Leprosy",
    label: "MD — Dermatology, Venereology & Leprosy",
  },
  { value: "DNB — Dermatology", label: "DNB — Dermatology" },
  {
    value: "DDV / Diploma in Dermatology",
    label: "DDV / Diploma in Dermatology",
  },
  { value: "MD — Other", label: "MD — Other" },
];

export const PHARMACY_QUALIFICATION_OPTIONS: Option[] = [
  { value: "D.Pharm", label: "D.Pharm" },
  { value: "B.Pharm", label: "B.Pharm" },
  { value: "M.Pharm", label: "M.Pharm" },
  { value: "Pharm.D", label: "Pharm.D" },
];

export const DEVICE_COMPETENCY_OPTIONS = [
  "Q-switched Nd:YAG",
  "Diode laser hair reduction",
  "Fractional CO₂",
  "RF microneedling",
  "HIFU",
  "Chemical peels",
  "Hydrafacial",
  "Microdermabrasion",
  "Cryotherapy",
];

export const CONDITION_OPTIONS = [
  "Acne & scarring",
  "Pigmentation & melasma",
  "Hair loss",
  "Alopecia",
  "Psoriasis",
  "Eczema",
  "Atopic dermatitis",
  "Skin allergies",
  "Vitiligo",
  "Urticaria",
  "Paediatric skin",
  "Nail disorders",
  "Anti-ageing",
  "Laser hair reduction",
  "Dermatosurgery",
];

export const CONSULT_LANGUAGE_OPTIONS = [
  "English",
  "Hindi",
  "Punjabi",
  "Bengali",
  "Tamil",
  "Malayalam",
  "Marathi",
];

export const PROFILE_LINK_SITE_OPTIONS: Option[] = [
  { value: "linkedin", label: "LinkedIn" },
  { value: "researchgate", label: "ResearchGate" },
  { value: "pubmed", label: "PubMed author page" },
  { value: "google_scholar", label: "Google Scholar" },
  { value: "other", label: "Other professional" },
];

export const LEAVE_NOTICE_OPTIONS: Option[] = [
  { value: "7", label: "7 days" },
  { value: "14", label: "14 days" },
  { value: "30", label: "30 days" },
];

export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export type Weekday = (typeof WEEKDAYS)[number];

export const SESSION_FREQUENCY_OPTIONS: Option[] = [
  { value: "every_week", label: "Every week" },
  { value: "first_third", label: "1st & 3rd only" },
  { value: "second_fourth", label: "2nd & 4th only" },
  { value: "alternate", label: "Alternate weeks" },
];

export const BREAK_TYPE_OPTIONS: Option[] = [
  { value: "lunch", label: "Lunch" },
  { value: "procedure_block", label: "Procedure block" },
  { value: "teaching", label: "Teaching / rounds" },
  { value: "administrative", label: "Administrative" },
  { value: "personal", label: "Personal" },
  { value: "other", label: "Other" },
];

export type SlotRuleValueKind = "quantity" | "choice";

export interface SlotRuleDefinition {
  ruleKey: string;
  label: string;
  hint: string;
  kind: SlotRuleValueKind;
  /** Units offered when the rule is a quantity. */
  units?: Option[];
  /** Choices offered when the rule is a choice. */
  choices?: Option[];
}

const MINUTE_UNITS: Option[] = [
  { value: "minutes", label: "minutes" },
  { value: "hours", label: "hours" },
];

const NOTICE_UNITS: Option[] = [
  { value: "minutes", label: "minutes" },
  { value: "hours", label: "hours" },
  { value: "days", label: "days" },
];

export const SLOT_RULE_DEFINITIONS: SlotRuleDefinition[] = [
  {
    ruleKey: "default_appointment_length",
    label: "Default appointment length",
    hint: "Used when an appointment type has no length of its own.",
    kind: "quantity",
    units: MINUTE_UNITS,
  },
  {
    ruleKey: "gap_between_appointments",
    label: "Gap between appointments",
    hint: "Turnaround after each patient — notes, cleaning, the next case walking in.",
    kind: "quantity",
    units: MINUTE_UNITS,
  },
  {
    ruleKey: "patients_per_slot",
    label: "Patients per slot",
    hint: "Above 1, the same clock time can hold more than one appointment.",
    kind: "choice",
    choices: [
      { value: "1", label: "1" },
      { value: "2", label: "2" },
      { value: "3", label: "3" },
    ],
  },
  {
    ruleKey: "online_booking_may_fill",
    label: "Online booking may fill",
    hint: "Extra seats can be held back for the front desk rather than sold online.",
    kind: "choice",
    choices: [
      { value: "first_seat", label: "First seat only" },
      { value: "every_seat", label: "Every seat" },
    ],
  },
  {
    ruleKey: "tentative_holds_per_slot",
    label: "Tentative holds per slot",
    hint: "Unconfirmed patients reception may park on one slot without blocking it.",
    kind: "choice",
    choices: [
      { value: "0", label: "0 — none" },
      { value: "1", label: "1" },
      { value: "2", label: "2" },
      { value: "3", label: "3" },
    ],
  },
  {
    ruleKey: "release_unconfirmed_holds",
    label: "Release unconfirmed holds",
    hint: "Before the appointment, a hold not confirmed by then is dropped and the seat reopens.",
    kind: "quantity",
    units: NOTICE_UNITS,
  },
  {
    ruleKey: "minimum_notice",
    label: "Minimum notice",
    hint: "How close to the appointment a patient may still book online.",
    kind: "quantity",
    units: NOTICE_UNITS,
  },
  {
    ruleKey: "bookable_up_to",
    label: "Bookable up to",
    hint: "How far ahead the online calendar opens.",
    kind: "quantity",
    units: [
      { value: "days", label: "days" },
      { value: "weeks", label: "weeks" },
      { value: "months", label: "months" },
    ],
  },
  {
    ruleKey: "walk_ins",
    label: "Walk-ins",
    hint: "Whether the desk may insert a patient outside the slot grid.",
    kind: "choice",
    choices: [
      { value: "front_desk_only", label: "Allowed, front desk only" },
      { value: "any_staff", label: "Allowed, any staff" },
      { value: "not_allowed", label: "Not allowed" },
    ],
  },
];

export interface ConsentRowDefinition {
  consentKey: string;
  label: string;
  hint?: string;
}

/** Switches that publish something on the booking page. */
export const PUBLISH_CONSENT_ROWS: ConsentRowDefinition[] = [
  {
    consentKey: "display_name",
    label: "Display name",
    hint: "Required for a bookable profile. Without it this member can be booked only by the front desk.",
  },
  {
    consentKey: "photograph",
    label: "Photograph",
    hint: "Patients are markedly more likely to complete a booking when a face is shown.",
  },
  {
    consentKey: "designation_qualifications",
    label: "Designation and qualifications",
    hint: "MBBS, MD, fellowships.",
  },
  {
    consentKey: "council_registration_number",
    label: "Council registration number",
    hint: "Lets patients verify against the council register. Several state councils expect this on any advertised profile.",
  },
  { consentKey: "years_in_practice", label: "Years in practice" },
  {
    consentKey: "conditions_treated",
    label: "Conditions treated",
    hint: "Also enables patients to find this member by searching a concern.",
  },
  { consentKey: "languages", label: "Languages" },
  {
    consentKey: "profile_summary",
    label: "Profile summary",
    hint: "The written introduction.",
  },
  {
    consentKey: "gender",
    label: "Gender",
    hint: "Some patients specifically request a female or male practitioner.",
  },
  {
    consentKey: "memberships_publications_awards",
    label: "Memberships, publications, awards",
  },
  {
    consentKey: "consultation_fee",
    label: "Consultation fee",
    hint: "Off means patients see availability and are told the fee at the desk.",
  },
  {
    consentKey: "live_availability",
    label: "Live availability",
    hint: "Real-time open slots, rather than a request-a-callback button.",
  },
  {
    consentKey: "branch",
    label: "Branch",
    hint: "Location and timings per branch.",
  },
];

/** Shown as locked rows — these are never published, whatever is switched on. */
export const NEVER_PUBLISHED_ROWS = [
  {
    label: "Personal mobile and email",
    hint: "Patients reach this member through the clinic number and the clinic WhatsApp only.",
  },
  { label: "Date of birth, home address, identity documents" },
  { label: "Emergency contact, salary, bank details" },
  { label: "Indemnity policy details" },
];

/** Consents asked for on their own, beyond the booking page. */
export const SEPARATE_CONSENT_ROWS: ConsentRowDefinition[] = [
  {
    consentKey: "marketing_use",
    label: "Marketing use of name and photograph.",
    hint: "Clinic website, brochures, social media posts, hoardings and paid advertising. Independent of the booking profile — one may be consented to and not the other.",
  },
  {
    consentKey: "patient_messages",
    label: "Name and photograph in patient messages.",
    hint: "Appointment confirmations and reminders sent on WhatsApp, SMS and email. Helps patients recognise who they are seeing.",
  },
  {
    consentKey: "third_party_listings",
    label: "Listing on third-party platforms.",
    hint: "Google Business profile, Practo, Justdial and similar directories the clinic maintains. Once published there, removal depends on that platform's own timelines.",
  },
  {
    consentKey: "patient_reviews",
    label: "Patient ratings and written reviews shown on the profile.",
    hint: "Reviews are published only after moderation. Off by default.",
  },
];

export const RELATIONSHIP_OPTIONS: Option[] = [
  { value: "spouse", label: "Spouse" },
  { value: "parent", label: "Parent" },
  { value: "sibling", label: "Sibling" },
  { value: "child", label: "Child" },
  { value: "friend", label: "Friend" },
  { value: "other", label: "Other" },
];
