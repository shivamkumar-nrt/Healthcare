"use client";
import { useState } from "react";
import {
  Download,
  FileText,
  Heart,
  Bone,
  FlaskConical,
  Info,
} from "lucide-react";
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import {
  KvRow,
  NoteBanner,
  PortalBadge,
  PortalBody,
  PortalCard,
  PortalEmpty,
  PortalPageHead,
  type PortalBadgeTone,
} from "@/components/tenant/features/patient-portal/mobile/portal-mobile-ui";
import {
  PORTAL_MARK_TONE,
  PortalCategoryTag,
  PortalChips,
  PortalDesktopShell,
  PortalRegister,
  PortalRegisterEmpty,
  PortalRegisterRow,
  PortalSearch,
} from "@/components/tenant/features/patient-portal/desktop/portal-desktop-ui";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import { downloadPdf, saveFileFromUrl } from "@/lib/document-pdf";
import { toast } from "sonner";
import {
  getPatientAppointmentSummaryPdfUrl,
  getPatientInvoicePdfUrl,
  getPatientLabReportPdfUrl,
  getPatientPrescriptionPdfUrl,
  getPatientVitalPdfUrl,
} from "@/services/patient-portal.service";
import type { LucideIcon } from "lucide-react";

const typeIcons: Record<string, LucideIcon> = {
  "Lab Report": FlaskConical,
  "Outside Lab Report": FlaskConical,
  Radiology: Bone,
  Cardiology: Heart,
};

/** The register's right-hand marker, coloured the way Home colours outcomes. */
const resultMarkTone: Record<string, string> = {
  Normal: PORTAL_MARK_TONE.good,
  Abnormal: PORTAL_MARK_TONE.critical,
  Borderline: PORTAL_MARK_TONE.warning,
};

const RECORD_PREFIX = {
  prescription: "record-prescription-",
  invoice: "record-invoice-",
  appointment: "record-appointment-",
  vital: "record-vital-",
  lab: "record-lab-",
  document: "record-document-",
} as const;

export function PatientRecordsPage() {
  const { portalData } = usePatientPortalData();
  const { records } = portalData;
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const types = ["all", ...Array.from(new Set(records.map((r) => r.type)))];

  const filtered = records
    .filter((r) => typeFilter === "all" || r.type === typeFilter)
    .filter(
      (r) =>
        search === "" ||
        r.title.toLowerCase().includes(search.toLowerCase()) ||
        r.doctorName.toLowerCase().includes(search.toLowerCase()),
    )
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  /** Where a record's file is served, and whether it is a generated PDF. */
  const recordFile = (
    record: (typeof filtered)[number],
  ): { url: string; pdf: boolean } | null => {
    if (record.id.startsWith(RECORD_PREFIX.prescription)) {
      return {
        url: getPatientPrescriptionPdfUrl(
          record.id.slice(RECORD_PREFIX.prescription.length),
        ),
        pdf: true,
      };
    }

    if (record.id.startsWith(RECORD_PREFIX.invoice)) {
      return {
        url: getPatientInvoicePdfUrl(
          record.id.slice(RECORD_PREFIX.invoice.length),
        ),
        pdf: true,
      };
    }

    if (record.id.startsWith(RECORD_PREFIX.appointment)) {
      return {
        url: getPatientAppointmentSummaryPdfUrl(
          record.id.slice(RECORD_PREFIX.appointment.length),
        ),
        pdf: true,
      };
    }

    if (record.id.startsWith(RECORD_PREFIX.vital)) {
      return {
        url: getPatientVitalPdfUrl(record.id.slice(RECORD_PREFIX.vital.length)),
        pdf: true,
      };
    }

    if (record.id.startsWith(RECORD_PREFIX.lab)) {
      return {
        url: getPatientLabReportPdfUrl(
          record.id.slice(RECORD_PREFIX.lab.length),
        ),
        pdf: true,
      };
    }

    if (record.id.startsWith(RECORD_PREFIX.document) && record.fileUrl) {
      return { url: record.fileUrl, pdf: false };
    }

    return null;
  };

  const handleDownloadRecord = (record: (typeof filtered)[number]) => {
    const file = recordFile(record);
    if (!file) {
      return;
    }
    if (file.pdf) {
      downloadPdf(file.url);
      return;
    }
    window.open(file.url, "_blank");
  };

  /*
   * Saved one after another from this page. It used to click a new-window
   * link per record on a timer, and the browser's pop-up blocker let only the
   * first one through, so Export all appeared to do nothing.
   */
  const handleExportAll = async () => {
    const files = filtered
      .map((record) => ({ record, file: recordFile(record) }))
      .filter(
        (entry): entry is {
          record: (typeof filtered)[number];
          file: { url: string; pdf: boolean };
        } => entry.file !== null,
      );
    if (files.length === 0) {
      toast.info("There is nothing to download yet.");
      return;
    }

    setExporting(true);
    let failed = 0;
    for (const { record, file } of files) {
      try {
        await saveFileFromUrl(
          file.url,
          `${record.title || "record"}${file.pdf ? ".pdf" : ""}`,
          { pdf: file.pdf },
        );
      } catch {
        failed += 1;
      }
    }
    setExporting(false);

    if (failed === 0) {
      toast.success(
        `Downloaded ${files.length} record${files.length === 1 ? "" : "s"}.`,
      );
    } else {
      toast.error(
        `${failed} of ${files.length} records could not be downloaded. Please try them one by one.`,
      );
    }
  };

  /** Clinical result maps onto the mockup's badge tones. */
  const recordTone = (status: string): PortalBadgeTone =>
    status === "Abnormal"
      ? "review"
      : status === "Borderline"
        ? "external"
        : "ok";

  return (
    <>
      {/* ══ Mobile medical records (mockup screen 8, "Lab reports") ══
          The mockup titled this "Lab reports", but the portal feeds this screen
          the same unified record list the desktop shows under "Medical Records"
          — lab reports, prescriptions, consultations, documents and invoices —
          so an invoice would otherwise sit under a "Lab reports" heading. Titled
          to match what it actually contains and the desktop page it mirrors. A
          lab-only view would need the records list filtered by type, which is a
          data change beyond wiring the existing screen. */}
      <div className="min-h-full bg-[var(--journey-canvas)] lg:hidden">
        <PortalPageHead
          title="Medical records"
          backHref={patientPortalRoutes.home}
        />
        <PortalBody>
          <NoteBanner icon={<Info className="h-4 w-4" />}>
            Your reports, documents and record history, newest first. Tap a row
            to download it.
          </NoteBanner>

          {filtered.length === 0 && (
            <PortalEmpty>No reports have been released yet.</PortalEmpty>
          )}

          {filtered.map((rec) => (
            <PortalCard key={rec.id}>
              <div className="mb-2 flex items-start justify-between gap-2">
                <span
                  className="min-w-0 text-[0.875rem] text-[var(--journey-ink)]"
                  style={{ fontWeight: 600 }}
                >
                  {rec.title}
                </span>
                <PortalBadge tone={recordTone(rec.status)}>
                  {rec.status}
                </PortalBadge>
              </div>

              <KvRow label="Type" value={rec.type} />
              <KvRow label="Clinic" value={rec.clinicName} />
              <KvRow
                label="Date"
                value={new Date(rec.date).toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })}
              />
              {rec.doctorName ? (
                <KvRow label="Reviewed by" value={rec.doctorName} />
              ) : null}

              {rec.result ? (
                <p className="mt-1.5 text-[0.78125rem] leading-[1.5] text-[var(--journey-ink-soft)]">
                  {rec.result}
                </p>
              ) : null}

              <button
                type="button"
                className="mt-3 w-full rounded-[12px] border-[1.5px] border-[var(--brand-primary)] py-2.5 text-[0.8125rem] text-[var(--brand-primary)]"
                style={{ fontWeight: 600 }}
                onClick={() => handleDownloadRecord(rec)}
              >
                View report
              </button>
            </PortalCard>
          ))}
        </PortalBody>
      </div>

      {/* ══ Desktop — the portal's shared shell, register and chips ══ */}
      <PortalDesktopShell
        eyebrow="Medical records"
        actions={
          <button
            className="whitespace-nowrap rounded-[20px] border border-white/40 bg-white/14 px-2.5 py-1 text-[0.6875rem] text-white transition-colors hover:bg-white/25 disabled:opacity-50"
            style={{ fontWeight: 500 }}
            disabled={filtered.length === 0 || exporting}
            onClick={() => void handleExportAll()}
          >
            <Download className="mr-0.5 inline h-3 w-3 align-[-2px]" />
            Export all
          </button>
        }
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <PortalChips
            chips={types.map((type) => ({
              id: type,
              label: type === "all" ? "All" : type,
              count:
                type === "all"
                  ? records.length
                  : records.filter((record) => record.type === type).length,
            }))}
            activeId={typeFilter}
            onSelect={setTypeFilter}
            className="flex flex-wrap gap-[7px]"
          />
          <PortalSearch
            value={search}
            onChange={setSearch}
            placeholder="Search records…"
          />
        </div>

        <PortalRegister>
          {filtered.length === 0 && (
            <PortalRegisterEmpty>
              {records.length === 0
                ? "Reports, prescriptions and documents from your visits will appear here."
                : "No records under this filter."}
            </PortalRegisterEmpty>
          )}

          {filtered.map((rec) => {
            const TypeIcon = typeIcons[rec.type] || FileText;
            const open = openId === rec.id;
            return (
              <PortalRegisterRow
                key={rec.id}
                date={new Date(rec.date).toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                })}
                category={
                  <PortalCategoryTag tone="report" icon={TypeIcon}>
                    {rec.type}
                  </PortalCategoryTag>
                }
                title={rec.title}
                marker={
                  <span
                    className={
                      resultMarkTone[rec.status] ?? PORTAL_MARK_TONE.neutral
                    }
                    style={{ fontWeight: 600 }}
                  >
                    {rec.result || rec.status}
                  </span>
                }
                open={open}
                expandable
                onClick={() => setOpenId(open ? null : rec.id)}
              >
                <p className="text-[0.71875rem] text-gray-500 dark:text-zinc-400">
                  {[rec.doctorName, rec.clinicName, rec.fileType]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <button
                  className="mt-2 text-[0.6875rem] text-[var(--brand-primary)] hover:underline"
                  style={{ fontWeight: 600 }}
                  onClick={() => handleDownloadRecord(rec)}
                >
                  <Download className="mr-1 inline h-3 w-3 align-[-2px]" />
                  Download
                </button>
              </PortalRegisterRow>
            );
          })}
        </PortalRegister>
      </PortalDesktopShell>
    </>
  );
}
