"use client";

import { useEffect, useState } from "react";
import { Loader2, RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LabResultsTable } from "@/components/tenant/features/consultations/components/LabReportsHistory";
import { labService, type ExternalLabFullReport } from "@/services/lab.service";
import { pickReportTests } from "./lab-test-result.helpers";

/**
 * The results of a test done at an outside lab, read from that lab's report
 * into the clinic's own results table. Read once by AI on request, kept on
 * the report, and always marked unverified beside the original.
 */
export function OutsideReportResults({
  patientId,
  documentId,
  testName,
  shortName,
}: {
  patientId: string;
  documentId: string;
  testName: string;
  shortName: string;
}) {
  const [report, setReport] = useState<ExternalLabFullReport | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    let active = true;
    labService
      .listPatientExternalReports(patientId)
      .then((reports) => {
        if (!active) return;
        const document = reports.find((candidate) => candidate.id === documentId);
        setReport(document?.aiExtraction?.fullReport ?? null);
      })
      .catch(() => {
        // Without the list the button still reads the report.
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [patientId, documentId]);

  const generate = async () => {
    setGenerating(true);
    try {
      const updated = await labService.generateExternalReportTable(patientId, documentId);
      const next = updated.aiExtraction?.fullReport ?? null;
      setReport(next);
      const count = next?.tests.length ?? 0;
      toast.success(`Read ${count} test${count === 1 ? "" : "s"} from the outside report`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not read the report");
    } finally {
      setGenerating(false);
    }
  };

  const tests = report ? pickReportTests(report.tests, testName, shortName) : [];

  return (
    <div className="px-4 py-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[0.6875rem] text-violet-700 dark:text-violet-300">
          {report
            ? "Read by AI from the outside report — unverified; check it against the original."
            : "The result is in the outside lab's report. AI can read it into this format."}
        </p>
        <Button
          type="button"
          size="sm"
          variant={report ? "outline" : "default"}
          className={`h-7 gap-1.5 text-xs ${report ? "" : "bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"}`}
          disabled={generating || !loaded}
          onClick={() => void generate()}
        >
          {generating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : report ? (
            <RefreshCw className="h-3.5 w-3.5" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {generating ? "Reading report…" : report ? "Read again" : "Generate from report"}
        </Button>
      </div>
      {tests.map((test, index) => (
        <div key={`${test.testName}-${index}`}>
          {tests.length > 1 || test.testName !== testName ? (
            <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              {test.testName}
            </p>
          ) : null}
          <LabResultsTable results={test.results} />
        </div>
      ))}
    </div>
  );
}
