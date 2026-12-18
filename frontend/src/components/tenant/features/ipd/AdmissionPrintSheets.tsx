"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { settingsService } from "@/services/settings.service";
import type { AdmissionResponseDto } from "@/services/ipd-admissions.service";
import {
  admissionQrPayload,
  formatAgeGender,
  formatPrintDate,
  formatPrintDateTime,
  generalConsentText,
  type AdmissionPrintTarget,
} from "./admission-print";

interface ClinicIdentity {
  name: string | null;
  contact: string | null;
}

/**
 * Prints the admission slip or the wristband for one admission.
 *
 * The chosen sheet is portalled straight into `<body>` and the print
 * stylesheet hides every other child of `<body>`, so what prints is the sheet
 * alone — including from inside a modal, whose own portal would otherwise
 * print as well. Printing waits for the QR code image to load, so a slip is
 * never sent to the printer with an empty box where the code should be.
 */
export function useAdmissionPrint() {
  const { activeBranch } = useTenantDashboardContext();
  const [target, setTarget] = useState<AdmissionPrintTarget | null>(null);
  const [admission, setAdmission] = useState<AdmissionResponseDto | null>(null);
  // Bumped on every request so printing the same sheet twice remounts it, even
  // in a browser that never fires `afterprint` to clear the last one.
  const [requestId, setRequestId] = useState(0);
  const [clinic, setClinic] = useState<ClinicIdentity>({ name: null, contact: null });

  // Letterhead is tenant-level settings — read once. A slip without a
  // letterhead still prints rather than failing.
  useEffect(() => {
    let cancelled = false;
    void settingsService
      .getGeneralSettings()
      .then((general) => {
        if (cancelled) return;
        setClinic({
          name: general.clinicName || null,
          contact:
            [general.phoneNumber, general.emailAddress].filter(Boolean).join(" · ") ||
            null,
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const print = useCallback(
    (nextAdmission: AdmissionResponseDto, nextTarget: AdmissionPrintTarget) => {
      setAdmission(nextAdmission);
      setTarget(nextTarget);
      setRequestId((id) => id + 1);
    },
    [],
  );

  const handleReady = useCallback(() => {
    const clear = () => setTarget(null);
    window.addEventListener("afterprint", clear, { once: true });
    window.print();
  }, []);

  const sheet =
    target && admission ? (
      <AdmissionPrintPortal
        key={requestId}
        admission={admission}
        target={target}
        clinic={clinic}
        branchName={activeBranch?.name ?? null}
        onReady={handleReady}
      />
    ) : null;

  return { print, sheet };
}

function AdmissionPrintPortal({
  admission,
  target,
  clinic,
  branchName,
  onReady,
}: {
  admission: AdmissionResponseDto;
  target: AdmissionPrintTarget;
  clinic: ClinicIdentity;
  branchName: string | null;
  onReady: () => void;
}) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrFailed, setQrFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(admissionQrPayload(admission), {
      margin: 0,
      width: 240,
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [admission]);

  // No code to wait for — print the rest rather than nothing.
  useEffect(() => {
    if (qrFailed) onReady();
  }, [qrFailed, onReady]);

  const qr = qrDataUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={qrDataUrl}
      alt=""
      onLoad={onReady}
      style={{ width: "100%", height: "100%", display: "block" }}
    />
  ) : null;

  return createPortal(
    <div data-ipd-print aria-hidden style={{ colorScheme: "light" }}>
      {target === "slip" ? (
        <AdmissionSlip admission={admission} clinic={clinic} branchName={branchName} qr={qr} />
      ) : (
        <Wristband admission={admission} qr={qr} />
      )}
      <style>{`
        [data-ipd-print] { display: none; }
        @media print {
          @page ${target === "slip" ? "{ size: A4; margin: 12mm; }" : "{ size: 250mm 30mm; margin: 0; }"}
          html body { overflow: visible !important; height: auto !important; background: #fff !important; margin: 0 !important; padding: 0 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          body > *:not([data-ipd-print]) { display: none !important; }
          [data-ipd-print] { display: block !important; color: #111 !important; background: #fff !important; font-family: Arial, Helvetica, sans-serif; }
        }
      `}</style>
    </div>,
    document.body,
  );
}

// ─────────────────────────── Admission slip (A4) ───────────────────────────

const labelStyle = { fontSize: 9, color: "#6b7280", textTransform: "uppercase" as const, letterSpacing: 0.4 };
const valueStyle = { fontSize: 11.5, color: "#111", fontWeight: 600 as const, marginTop: 1 };

function Field({ label, value, span = 1 }: { label: string; value: ReactNode; span?: number }) {
  return (
    <div style={{ gridColumn: `span ${span}` }}>
      <div style={labelStyle}>{label}</div>
      <div style={valueStyle}>{value || "—"}</div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ marginBottom: 12, breakInside: "avoid" }}>
      <div
        style={{
          fontSize: 10.5,
          fontWeight: 700,
          color: "#374151",
          borderBottom: "1px solid #d1d5db",
          paddingBottom: 3,
          marginBottom: 7,
          textTransform: "uppercase",
          letterSpacing: 0.5,
        }}
      >
        {title}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "7px 16px" }}>
        {children}
      </div>
    </div>
  );
}

function SignatureLine({ label, name }: { label: string; name?: string | null }) {
  return (
    <div style={{ flex: 1 }}>
      <div style={{ borderBottom: "1px solid #111", height: 34 }} />
      <div style={{ fontSize: 10, color: "#374151", marginTop: 4 }}>{label}</div>
      {name ? <div style={{ fontSize: 10, color: "#111", fontWeight: 600 }}>{name}</div> : null}
    </div>
  );
}

function AdmissionSlip({
  admission,
  clinic,
  branchName,
  qr,
}: {
  admission: AdmissionResponseDto;
  clinic: ClinicIdentity;
  branchName: string | null;
  qr: ReactNode;
}) {
  const allergies = admission.patientAllergies ?? [];
  const attendant = admission.attendant;

  return (
    <div style={{ fontSize: 11, lineHeight: 1.4 }}>
      {/* Letterhead */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          borderBottom: "2px solid #111",
          paddingBottom: 10,
          marginBottom: 12,
        }}
      >
        <div>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{clinic.name ?? "Admission Slip"}</div>
          <div style={{ fontSize: 10.5, color: "#4b5563", marginTop: 2 }}>
            {branchName ? <div>{branchName}</div> : null}
            {clinic.contact ? <div>{clinic.contact}</div> : null}
          </div>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: 0.5 }}>
              ADMISSION SLIP
            </div>
            <div style={{ fontSize: 12, fontWeight: 700, marginTop: 4 }}>
              {admission.admissionNumber}
            </div>
            <div style={{ fontSize: 10, color: "#4b5563" }}>
              {formatPrintDateTime(admission.admittedOn)}
            </div>
          </div>
          <div style={{ width: 64, height: 64 }}>{qr}</div>
        </div>
      </div>

      {admission.isMlc ? (
        <div
          style={{
            border: "2px solid #b91c1c",
            color: "#b91c1c",
            padding: "6px 10px",
            marginBottom: 12,
            breakInside: "avoid",
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 12, letterSpacing: 0.5 }}>
            MEDICO-LEGAL CASE
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10, marginTop: 4, color: "#111" }}>
            <Field label="MLC No." value={admission.mlcNumber} />
            <Field label="Police Station" value={admission.mlcPoliceStation} />
            <Field label="Informed On" value={formatPrintDateTime(admission.mlcInformedOn)} />
            <Field label="Officer / Brought By" value={admission.mlcOfficerName} />
          </div>
        </div>
      ) : null}

      <Section title="Patient">
        <Field label="Name" value={admission.patientName} />
        <Field label="UHID" value={admission.patientUhid} />
        <Field label="Age / Gender" value={formatAgeGender(admission.patientAge, admission.patientGender)} />
        <Field label="Blood Group" value={admission.patientBloodGroup} />
        <Field label="Phone" value={admission.patientPhone} />
        <Field
          label="Allergies"
          value={
            allergies.length ? (
              <span style={{ color: "#b91c1c" }}>{allergies.join(", ")}</span>
            ) : (
              "None recorded"
            )
          }
        />
      </Section>

      <Section title="Admission">
        <Field label="Admission Type" value={admission.admissionType} />
        <Field label="Admitting Doctor" value={admission.doctorName} />
        <Field label="Department" value={admission.departmentName} />
        <Field label="Ward / Bed" value={`${admission.ward} / ${admission.bedNumber}`} />
        <Field label="Admitted On" value={formatPrintDateTime(admission.admittedOn)} />
        <Field label="Expected Discharge" value={formatPrintDate(admission.expectedDischarge)} />
        <Field
          label="Provisional Diagnosis"
          value={
            admission.icdCode
              ? `${admission.provisionalDiagnosis} (ICD ${admission.icdCode})`
              : admission.provisionalDiagnosis
          }
          span={2}
        />
        <Field label="Referral Source" value={admission.referralSource} />
        <Field label="Chief Complaints" value={(admission.chiefComplaints ?? []).join(", ")} span={3} />
      </Section>

      <Section title="Payment">
        <Field label="Payment Mode" value={admission.paymentMode} />
        {admission.paymentMode === "Insurance" ? (
          <>
            <Field label="Insurance Provider" value={admission.insuranceProvider} />
            <Field label="Policy No." value={admission.policyNumber} />
          </>
        ) : null}
        <Field
          label="Advance Deposit"
          value={`₹${admission.advanceDeposit.toLocaleString("en-IN")}`}
        />
      </Section>

      <Section title="Attendant & Emergency Contact">
        <Field label="Attendant" value={attendant ? `${attendant.name} (${attendant.relationship})` : null} />
        <Field label="Attendant Phone" value={attendant?.phone} />
        <Field
          label="Attendant ID"
          value={attendant ? `${attendant.idProofType} ${attendant.idNumberMasked}` : null}
        />
        <Field
          label="Emergency Contact"
          value={
            admission.relationship
              ? `${admission.emergencyContact} (${admission.relationship})`
              : admission.emergencyContact
          }
        />
        <Field label="Emergency Phone" value={admission.emergencyPhone} />
      </Section>

      {/* General consent */}
      <div style={{ marginTop: 6, breakInside: "avoid" }}>
        <div
          style={{
            fontSize: 10.5,
            fontWeight: 700,
            color: "#374151",
            borderBottom: "1px solid #d1d5db",
            paddingBottom: 3,
            marginBottom: 7,
            textTransform: "uppercase",
            letterSpacing: 0.5,
          }}
        >
          General Consent for Admission &amp; Treatment
        </div>
        <p style={{ fontSize: 10.5, color: "#1f2937", textAlign: "justify", margin: 0 }}>
          {generalConsentText(clinic.name)}
        </p>
        <div style={{ fontSize: 10.5, marginTop: 6 }}>
          Consent given by: <strong>{admission.consentGivenBy ?? "—"}</strong>
          {admission.consentSignerName ? (
            <>
              {" "}— <strong>{admission.consentSignerName}</strong>
            </>
          ) : null}
          {admission.consentRecordedAt ? (
            <> · Recorded {formatPrintDateTime(admission.consentRecordedAt)}</>
          ) : null}
        </div>
        <div style={{ display: "flex", gap: 24, marginTop: 18 }}>
          <SignatureLine
            label={`Signature of ${admission.consentGivenBy ?? "Patient / Attendant"}`}
            name={admission.consentSignerName}
          />
          <SignatureLine label="Witness" />
          <SignatureLine label="Admitting Staff" />
        </div>
      </div>

      <div style={{ marginTop: 14, fontSize: 9, color: "#6b7280", textAlign: "right" }}>
        Printed {formatPrintDateTime(new Date().toISOString())}
      </div>
    </div>
  );
}

// ─────────────────────────── Wristband (strip) ───────────────────────────

function Wristband({ admission, qr }: { admission: AdmissionResponseDto; qr: ReactNode }) {
  const allergies = admission.patientAllergies ?? [];

  return (
    <div
      style={{
        width: "250mm",
        height: "30mm",
        boxSizing: "border-box",
        padding: "2.5mm 4mm 2.5mm 30mm",
        display: "flex",
        alignItems: "center",
        gap: "4mm",
        overflow: "hidden",
      }}
    >
      <div style={{ width: "24mm", height: "24mm", flexShrink: 0 }}>{qr}</div>
      <div style={{ minWidth: 0, flex: 1, lineHeight: 1.25 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: "3mm", whiteSpace: "nowrap" }}>
          <span style={{ fontSize: 14, fontWeight: 700, textTransform: "uppercase" }}>
            {admission.patientName}
          </span>
          <span style={{ fontSize: 11, fontWeight: 600 }}>
            {formatAgeGender(admission.patientAge, admission.patientGender)}
          </span>
          {admission.patientBloodGroup ? (
            <span style={{ fontSize: 11, fontWeight: 600 }}>{admission.patientBloodGroup}</span>
          ) : null}
          {admission.isMlc ? (
            <span style={{ fontSize: 10, fontWeight: 700, border: "1px solid #111", padding: "0 3px" }}>
              MLC
            </span>
          ) : null}
        </div>
        <div style={{ fontSize: 10.5, whiteSpace: "nowrap", marginTop: 1 }}>
          <strong>{admission.admissionNumber}</strong>
          {admission.patientUhid ? <> · UHID {admission.patientUhid}</> : null}
          {" "}· Bed {admission.bedNumber} ({admission.ward})
        </div>
        <div style={{ fontSize: 10, whiteSpace: "nowrap", marginTop: 1 }}>
          {admission.doctorName} · Adm {formatPrintDate(admission.admittedOn)}
        </div>
        {allergies.length ? (
          <div
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: "#b91c1c",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              marginTop: 1,
            }}
          >
            ALLERGY: {allergies.join(", ")}
          </div>
        ) : null}
      </div>
    </div>
  );
}
