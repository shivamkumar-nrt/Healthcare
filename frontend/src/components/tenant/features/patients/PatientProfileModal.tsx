"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  ClipboardList,
  Contact,
  FileCheck2,
  FolderOpen,
  HeartPulse,
  NotebookPen,
  Pencil,
  Phone,
  ShieldCheck,
  Stethoscope,
  UserRound,
  X,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useTenantPhoneCurrency } from "@/hooks/use-tenant-phone-currency";
import { displayOptionalText } from "@/lib/display-value";
import {
  formatPatientAge,
  formatPatientAgeLong,
} from "@/components/tenant/features/patients/patient-age";
import { formatPhoneForDisplay } from "@/lib/phone-format";
import { getPatientById, type PatientDetail } from "@/services/patients.service";
import { journeyFontClass } from "./journey/journey-fonts";
import { PATIENT_MODAL_CONTENT_CLASS } from "./patient-modal-frame";
import { formatOptionalPatientDate } from "./view-patient.formatters";
import {
  PatientRecordDocuments,
  useCanViewPatientDocuments,
} from "./components/PatientRecordDocuments";
import {
  consentRows,
  describeFamilyRelation,
  describeIntakeSignature,
  otherFamilyOnNumber,
} from "./patient-record-details.helpers";
import { useFamilyOfPatient } from "./family-on-number";
import {
  useCanManagePatients,
  usePatientFormModal,
} from "./patient-form-modal-context";

const DATE_FORMAT: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  month: "short",
  year: "numeric",
};

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("") || "?"
  );
}

/**
 * The patient's profile — who they are and how to reach them — over the
 * Patient Journey, which is about what happened to them.
 *
 * Drawn in the Journey's own visual language so the two read as one record:
 * its fonts and brand-mixed palette (`journey-scope`, `--journey-*`), the
 * gradient identity bar with the gold initials disc (or the patient's photo
 * when the portal has one), and its sidebar cards — small uppercase heading,
 * label-left / value-right rows on dashed rules.
 *
 * Fetched when opened rather than passed in: the journey loads its own
 * summary, which does not carry email, address or emergency contact.
 */
export function PatientProfileModal({
  patientId,
  open,
  onOpenChange,
}: {
  patientId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const phoneCurrency = useTenantPhoneCurrency();
  const canViewDocuments = useCanViewPatientDocuments();
  // Keyed by the patient it was fetched for, so another patient's details are
  // never shown under this one's name while the new fetch is in flight.
  const [loaded, setLoaded] = useState<{
    patientId: string;
    patient: PatientDetail | null;
  } | null>(null);
  // Bumped after the edit form saves, so the profile refetches and shows the
  // corrected details rather than the ones it opened with.
  const [reloadToken, setReloadToken] = useState(0);
  const { canManage: canEdit } = useCanManagePatients();
  const { openPatientForm } = usePatientFormModal();

  useEffect(() => {
    if (!open || !patientId) return;
    let cancelled = false;
    getPatientById(patientId)
      .then((detail) => {
        if (!cancelled) setLoaded({ patientId, patient: detail });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ patientId, patient: null });
      });
    return () => {
      cancelled = true;
    };
  }, [open, patientId, reloadToken]);

  const current = loaded?.patientId === patientId ? loaded : null;
  const patient = current?.patient ?? null;
  const loading = current === null;
  // The family on the patient's number, so "Spouse" says whose.
  const family = useFamilyOfPatient(open ? patient?.phone : null);
  const relatives = patient ? otherFamilyOnNumber(patient.id, family) : [];

  const phone = (value: string | null | undefined) =>
    formatPhoneForDisplay(value ?? "", phoneCurrency) || "N/A";
  const statusChips = patient ? (
    <>
      {/* Only for staff who may change the registration — a doctor reads the
          profile but cannot save it. The form opens over the profile. */}
      {canEdit ? (
        <button
          type="button"
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/40 bg-white/15 px-3 text-[0.8125rem] font-medium text-white transition-colors hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          onClick={() =>
            openPatientForm({
              patientId,
              onSaved: () => setReloadToken((token) => token + 1),
            })
          }
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          Edit
        </button>
      ) : null}
      <Chip tone={patient.status === "Active" ? "ok" : "plain"}>
        {patient.status}
      </Chip>
      {patient.bloodGroup ? (
        <Chip tone="gold">Blood {patient.bloodGroup}</Chip>
      ) : null}
      {patient.allergies.length > 0 ? (
        <Chip tone="warn">
          {patient.allergies.length} allerg
          {patient.allergies.length === 1 ? "y" : "ies"}
        </Chip>
      ) : null}
    </>
  ) : null;
  const ageSex = patient
    ? [
        formatPatientAge(patient.age, "", {
          dateOfBirth: patient.dateOfBirth,
        }) || null,
        patient.gender || null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        // The record's own frame, so the profile sits exactly over the
        // Patient Journey it was opened from rather than as a smaller box.
        className={`${PATIENT_MODAL_CONTENT_CLASS} journey-scope border-0 bg-[var(--journey-canvas)] text-[var(--journey-ink)] ${journeyFontClass}`}
      >
        <DialogDescription className="sr-only">
          The patient&apos;s personal, contact and medical details.
        </DialogDescription>

        {loading || !patient ? (
          <>
            <DialogTitle className="sr-only">Patient Profile</DialogTitle>
            <ProfileBar>
              <p className="text-sm opacity-90">
                {loading
                  ? "Loading patient details..."
                  : "Patient details could not be loaded."}
              </p>
            </ProfileBar>
          </>
        ) : (
          <>
            <ProfileBar actions={statusChips}>
              <Avatar className="h-[72px] w-[72px] shrink-0 border-[3px] border-white/70 shadow-[0_4px_14px_rgba(0,0,0,.18)]">
                {patient.avatarUrl ? (
                  <AvatarImage
                    src={patient.avatarUrl}
                    alt={patient.name}
                    className="object-cover"
                  />
                ) : null}
                <AvatarFallback className="journey-display bg-[var(--gold)] text-[1.5rem] font-bold text-[var(--journey-plum-dark)]">
                  {initials(patient.name)}
                </AvatarFallback>
              </Avatar>

              <div className="min-w-0">
                <DialogTitle className="journey-display text-[1.375rem] font-semibold leading-tight text-white">
                  {patient.name}
                </DialogTitle>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[0.78125rem] opacity-90">
                  <span className="journey-mono">
                    UHID {displayOptionalText(patient.patientNumber)}
                  </span>
                  {ageSex ? <span>{ageSex}</span> : null}
                  <span>{phone(patient.phone)}</span>
                  {patient.registeredDate ? (
                    <span>
                      Since{" "}
                      {formatOptionalPatientDate(patient.registeredDate, {
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                  ) : null}
                </div>
              </div>
            </ProfileBar>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-7">
              <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
                <Card icon={UserRound} title="Personal">
                  <Row label="Full name" value={patient.name} />
                  <Row
                    label="Date of birth"
                    value={formatOptionalPatientDate(
                      patient.dateOfBirth,
                      DATE_FORMAT,
                    )}
                  />
                  <Row
                    label="Age"
                    value={formatPatientAgeLong(patient.age, "N/A", {
                      dateOfBirth: patient.dateOfBirth,
                    })}
                  />
                  <Row label="Gender" value={displayOptionalText(patient.gender)} />
                  <Row
                    label="Blood group"
                    value={displayOptionalText(patient.bloodGroup)}
                  />
                  <Row
                    label="Occupation"
                    value={displayOptionalText(patient.occupation)}
                  />
                  {patient.familyRelation ? (
                    <Row
                      label="Family relation"
                      value={describeFamilyRelation(
                        patient.id,
                        patient.familyRelation,
                        family,
                      )}
                    />
                  ) : null}
                  {relatives.length ? (
                    <div className="py-1.5 text-[0.8125rem]">
                      <span className="text-[var(--journey-ink-soft)]">
                        Family on this number
                      </span>
                      <ul className="mt-1 flex flex-col gap-1">
                        {relatives.map((member) => (
                          <li
                            key={member.id}
                            className="flex items-baseline justify-between gap-3"
                          >
                            <span className="min-w-0 truncate font-semibold text-[var(--journey-ink)]">
                              {member.fullName}
                              <span className="ml-1 font-normal text-[var(--journey-ink-soft)]">
                                {member.patientNumber}
                              </span>
                            </span>
                            <span className="shrink-0 text-[var(--journey-ink-soft)]">
                              {member.familyRelation ?? "Relation not recorded"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </Card>

                <Card icon={Phone} title="Contact">
                  <Row label="Phone" value={phone(patient.phone)} />
                  <Row label="Alternate no." value={phone(patient.alternatePhone)} />
                  <Row
                    label="Email"
                    value={displayOptionalText(patient.email)}
                    breakAll
                  />
                  <Row
                    label="Address"
                    value={
                      [
                        patient.address,
                        patient.city,
                        patient.state,
                        patient.pincode,
                      ]
                        .map((part) => part?.trim())
                        .filter(Boolean)
                        .join(", ") || "N/A"
                    }
                  />
                </Card>

                <Card icon={Contact} title="Emergency contact">
                  <Row
                    label="Name"
                    value={displayOptionalText(patient.emergencyContact)}
                  />
                  <Row
                    label="Relationship"
                    value={displayOptionalText(patient.relationship)}
                  />
                  <Row label="Phone" value={phone(patient.emergencyPhone)} />
                  {patient.guardianName ? (
                    <Row
                      label="Guardian"
                      value={[patient.guardianName, patient.guardianRelationship]
                        .filter(Boolean)
                        .join(" · ")}
                    />
                  ) : null}
                </Card>

                <Card icon={Stethoscope} title="Care at the clinic">
                  <Row
                    label="Primary doctor"
                    value={displayOptionalText(patient.primaryDoctor)}
                  />
                  <Row label="Branch" value={displayOptionalText(patient.branch)} />
                  <Row
                    label="Registered on"
                    value={formatOptionalPatientDate(
                      patient.registeredDate,
                      DATE_FORMAT,
                    )}
                  />
                  <Row label="Total visits" value={String(patient.totalVisits)} />
                  {/* The paper form's "Completed with the patient by": the
                      staff member signed in when the intake was saved. Their
                      login is the signature; the ink one is on the scan. */}
                  <Row
                    label="Intake completed by"
                    value={displayOptionalText(patient.intakeCompletedByName)}
                  />
                  <Row
                    label="Signature"
                    value={describeIntakeSignature(patient)}
                  />
                </Card>

                <Card icon={HeartPulse} title="Medical">
                  <TagRow
                    label="Allergies"
                    items={patient.allergies}
                    tone="warn"
                    empty="None recorded."
                  />
                  <TagRow
                    label="Medical history"
                    items={patient.medicalHistory}
                    empty="None recorded."
                  />
                  <TagRow
                    label="Current medications"
                    items={patient.currentMedications}
                    empty="None recorded."
                  />
                </Card>

                <Card icon={ShieldCheck} title="Insurance">
                  <Row
                    label="Provider"
                    value={displayOptionalText(patient.insuranceProvider)}
                  />
                  <Row
                    label="Policy no."
                    value={displayOptionalText(patient.policyNumber)}
                  />
                  <Row
                    label="Valid till"
                    value={formatOptionalPatientDate(
                      patient.insuranceExpiry,
                      DATE_FORMAT,
                    )}
                  />
                </Card>

                {/* The paper intake form's answers, as the Add Patient form
                    asks them. */}
                <Card icon={ClipboardList} title="Intake">
                  <Row
                    label="Heard about us"
                    value={displayOptionalText(patient.referralSource)}
                  />
                  <TagRow
                    label="Main area of concern"
                    items={patient.concernAreas}
                    empty="None recorded."
                  />
                  <Row
                    label="Description"
                    value={displayOptionalText(patient.concernDetail)}
                  />
                  <Row
                    label="Since"
                    value={displayOptionalText(patient.concernDuration)}
                  />
                  <Row
                    label="Area affected"
                    value={displayOptionalText(patient.concernAreaAffected)}
                  />
                  <Row
                    label="Past treatments"
                    value={displayOptionalText(patient.pastTreatments)}
                  />
                  <Row
                    label="For women"
                    value={displayOptionalText(patient.pregnancyStatus)}
                  />
                  <Row
                    label="Intake taken"
                    value={formatOptionalPatientDate(
                      patient.intakeCapturedAt,
                      DATE_FORMAT,
                    )}
                  />
                </Card>

                <Card icon={FileCheck2} title="Consents">
                  {consentRows(patient).map((row) => (
                    <Row key={row.label} label={row.label} value={row.value} />
                  ))}
                </Card>

                {patient.notes.trim() ? (
                  <Card icon={NotebookPen} title="Notes">
                    <p className="whitespace-pre-wrap py-1.5 text-[0.8125rem] text-[var(--journey-ink)]">
                      {patient.notes}
                    </p>
                  </Card>
                ) : null}

                {/* The intake form scan, consent forms and anything else
                    attached to the record. */}
                {canViewDocuments ? (
                  <Card icon={FolderOpen} title="Documents">
                    <PatientRecordDocuments patientId={patient.id} />
                  </Card>
                ) : null}
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The Journey's gradient identity bar. Carries its own close button: the
 * dialog's default one is dark and half-transparent, unreadable on this
 * gradient (the reception wizard turns it off for the same reason).
 */
function ProfileBar({
  children,
  actions = null,
}: {
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="shrink-0 bg-[linear-gradient(105deg,var(--journey-plum-dark),var(--journey-plum)_55%,var(--journey-slate))] px-4 py-5 text-white shadow-[0_2px_14px_rgba(60,40,70,.18)] sm:px-7">
      <div className="flex flex-wrap items-center gap-4">
        {children}
        {/* Chips and the close button share one row, centred on the bar. */}
        <div className="ml-auto flex flex-wrap items-center gap-[7px]">
          {actions}
          <DialogClose
            className="ml-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/40 bg-white/15 text-white transition-colors hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            aria-label="Close profile"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </DialogClose>
        </div>
      </div>
    </header>
  );
}

/** A chip on the gradient bar — the Journey header's own tones. */
function Chip({
  children,
  tone = "plain",
}: {
  children: ReactNode;
  tone?: "plain" | "ok" | "warn" | "gold";
}) {
  const tones: Record<string, string> = {
    plain: "bg-white/15 border-white/30",
    ok: "bg-[rgba(102,187,140,.25)] border-[rgba(150,220,180,.55)]",
    warn: "bg-[rgba(220,120,110,.28)] border-[rgba(255,170,160,.55)]",
    gold: "bg-[rgba(201,162,75,.35)] border-[rgba(240,215,150,.6)]",
  };
  return (
    <span
      className={`whitespace-nowrap rounded-full border px-2.5 py-1 text-[0.6875rem] ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

/** A Journey sidebar card: icon, small uppercase heading, rows below. */
function Card({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof UserRound;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-[var(--journey-radius)] border border-[var(--journey-line)] bg-card px-[18px] py-4 shadow-[0_1px_3px_rgba(60,40,70,.05)]">
      <h3 className="journey-display mb-2.5 flex items-center gap-2 text-[0.65625rem] font-semibold tracking-[1.4px] text-[var(--journey-ink-soft)] uppercase">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--journey-plum-tint)] text-[var(--journey-plum)]">
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}

function Row({
  label,
  value,
  breakAll = false,
}: {
  label: string;
  value: string;
  breakAll?: boolean;
}) {
  return (
    <div className="flex justify-between gap-3 border-b border-dashed border-[var(--journey-line)] py-1.5 text-[0.8125rem] last:border-none">
      <span className="shrink-0 text-[var(--journey-ink-soft)]">{label}</span>
      <b
        className={`text-right font-semibold text-[var(--journey-ink)] ${breakAll ? "break-all" : ""}`}
      >
        {value}
      </b>
    </div>
  );
}

/** A list field as chips, so three allergies read as three things. */
function TagRow({
  label,
  items,
  empty,
  tone = "plain",
}: {
  label: string;
  items: string[];
  empty: string;
  tone?: "plain" | "warn";
}) {
  const chip =
    tone === "warn"
      ? "bg-[var(--journey-red-tint)] border-[#ecc7c9] text-[var(--journey-red)]"
      : "bg-[var(--journey-slate-tint)] border-[#dfe3ee] text-[var(--journey-slate-dark)]";
  return (
    <div className="border-b border-dashed border-[var(--journey-line)] py-2 last:border-none">
      <p className="mb-1.5 flex items-center gap-1.5 text-[0.8125rem] text-[var(--journey-ink-soft)]">
        {tone === "warn" && items.length > 0 ? (
          <AlertTriangle className="h-3.5 w-3.5 text-[var(--journey-red)]" aria-hidden="true" />
        ) : null}
        {label}
      </p>
      {items.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {items.map((item) => (
            <span
              key={item}
              className={`rounded-full border px-2.5 py-0.5 text-[0.75rem] font-medium ${chip}`}
            >
              {item}
            </span>
          ))}
        </div>
      ) : (
        <p className="text-[0.8125rem] text-[var(--journey-ink)]">{empty}</p>
      )}
    </div>
  );
}
