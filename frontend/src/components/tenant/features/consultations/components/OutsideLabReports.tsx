"use client";

import { useEffect, useState } from "react";
import { Building2, ExternalLink, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { labService, type ExternalLabReport } from "@/services/lab.service";
import { formatPatientSidebarDate } from "../start-consultation-patient-sidebar.helpers";
import { LabResultsTable } from "./LabReportsHistory";

const LABEL =
  "text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500";

/**
 * Lab reports the patient had done outside — uploaded from the portal or by
 * the clinic — beside the clinic's own in the consultation's Lab Reports.
 *
 * "Generate outside report" has AI read every test on the report into the
 * same table as the clinic's results (kept on the report, so it is read
 * once). Marked unverified: the original report opens beside it.
 */
export function OutsideLabReports({ patientId }: { patientId: string }) {
  const [reports, setReports] = useState<ExternalLabReport[] | null>(null);
  const [generating, setGenerating] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    labService
      .listPatientExternalReports(patientId)
      .then((next) => {
        if (active) setReports(next);
      })
      .catch(() => {
        // No permission or no reports: the section stays out of the way.
        if (active) setReports([]);
      });
    return () => {
      active = false;
    };
  }, [patientId]);

  if (!reports || reports.length === 0) {
    return null;
  }

  const generate = async (report: ExternalLabReport) => {
    setGenerating(report.id);
    try {
      const updated = await labService.generateExternalReportTable(
        patientId,
        report.id,
      );
      setReports((current) =>
        (current ?? []).map((item) => (item.id === updated.id ? updated : item)),
      );
      const count = updated.aiExtraction?.fullReport?.tests.length ?? 0;
      toast.success(`Read ${count} test${count === 1 ? "" : "s"} from the outside report`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not read the report");
    } finally {
      setGenerating(null);
    }
  };

  return (
    <div className="mb-2">
      <p className={`${LABEL} mb-1.5`}>Outside lab reports</p>
      <Accordion
        type="multiple"
        defaultValue={[reports[0].id]}
        className="overflow-hidden rounded-lg border border-violet-200 bg-white dark:border-violet-900/50 dark:bg-black"
      >
        {reports.map((report) => {
          const table = report.aiExtraction?.fullReport ?? null;
          const date = report.reportDate ?? report.createdAt;
          return (
            <AccordionItem
              key={report.id}
              value={report.id}
              className="border-gray-200 dark:border-zinc-800"
            >
              <AccordionTrigger className="items-center gap-3 rounded-none px-3 py-2.5 hover:bg-gray-50 hover:no-underline dark:hover:bg-zinc-900/50 [&>svg]:translate-y-0">
                <Building2 className="h-4 w-4 shrink-0 text-violet-500" aria-hidden="true" />
                <div className="min-w-0 flex-1 text-left">
                  <p className="truncate text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {report.externalLabName || "Outside lab"}
                    {date ? (
                      <span className="ml-1.5 font-normal text-gray-500 dark:text-zinc-400">
                        {formatPatientSidebarDate(String(date).slice(0, 10))}
                      </span>
                    ) : null}
                  </p>
                  <p className="truncate text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    {[
                      report.uploadedByPatient ? "Patient upload" : "Clinic upload",
                      table
                        ? `${table.tests.length} test${table.tests.length === 1 ? "" : "s"} read`
                        : "Not read yet",
                      report.labOrderId ? `linked to ${report.labOrderId}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              </AccordionTrigger>
              <AccordionContent className="space-y-3 px-3 pt-1 pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={table ? "outline" : "default"}
                    className={`h-7 gap-1.5 text-xs ${table ? "" : "bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"}`}
                    disabled={generating === report.id}
                    onClick={() => void generate(report)}
                  >
                    {generating === report.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : table ? (
                      <RefreshCw className="h-3.5 w-3.5" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {generating === report.id
                      ? "Reading report…"
                      : table
                        ? "Read again"
                        : "Generate outside report"}
                  </Button>
                  {report.fileUrl ? (
                    <a
                      href={report.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-[var(--brand-primary)] hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" /> View original report
                    </a>
                  ) : null}
                </div>

                {table ? (
                  <>
                    <p className="text-[0.6875rem] text-violet-700 dark:text-violet-300">
                      Read by AI from the outside report — unverified; check it
                      against the original.
                    </p>
                    {table.tests.map((test, index) => (
                      <div key={`${test.testName}-${index}`}>
                        <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                          {test.testName}
                        </p>
                        <LabResultsTable results={test.results} />
                      </div>
                    ))}
                  </>
                ) : null}
              </AccordionContent>
            </AccordionItem>
          );
        })}
      </Accordion>
    </div>
  );
}
