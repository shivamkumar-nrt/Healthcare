"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ChevronDown, Loader2, Printer, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  insuranceClaimsService,
  type InsuranceClaimDetail,
  type InsuranceClaimDocument,
} from "@/services/insurance-claims.service";
import { ClaimStatusBadge } from "./components/ClaimStatusBadge";
import { ClaimStatusDialog } from "./components/ClaimStatusDialog";
import {
  ClaimDocumentDropzone,
  StagedDocumentRow,
  StoredDocumentRow,
  type StagedDocument,
} from "./components/ClaimDocumentDropzone";
import {
  CLAIM_DOCUMENT_TYPE_LABELS,
  CLAIM_STATUS_ACTION_LABELS,
  formatClaimDate,
  formatClaimType,
  formatFileSize,
  formatRupees,
  guessClaimDocumentType,
  initialsOf,
  validateClaimDocumentFile,
  type ClaimStatus,
} from "./insurance-claims.helpers";
import { confirmAction } from "@/components/ui/confirm-dialog";

const DOCUMENT_LOCKED: ClaimStatus[] = ["rejected", "settled"];
const DOCUMENT_REMOVABLE: ClaimStatus[] = ["draft", "query_raised"];

export function ViewClaimPage() {
  const params = useParams<{ id: string }>();
  const id = typeof params?.id === "string" ? params.id : "";
  const [activeTab, setActiveTab] = useState("details");
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  const canCreate = can("insurance.claims", "create");
  const canUpdate = can("insurance.claims", "update");

  const [claim, setClaim] = useState<InsuranceClaimDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pendingStatus, setPendingStatus] = useState<ClaimStatus | null>(null);
  const [uploads, setUploads] = useState<StagedDocument[]>([]);
  const [busyDocumentId, setBusyDocumentId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setLoadError(null);
    try {
      setClaim(await insuranceClaimsService.get(id));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Failed to load claim");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const updateUpload = (key: string, patch: Partial<StagedDocument>) =>
    setUploads((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  const uploadFiles = async (files: File[]) => {
    if (!claim) return;
    const accepted: StagedDocument[] = [];
    for (const file of files) {
      const problem = validateClaimDocumentFile(file);
      if (problem) {
        toast.error(problem);
        continue;
      }
      accepted.push({
        key: `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`,
        file,
        documentType: guessClaimDocumentType(file.name),
        state: "uploading",
        progress: 0,
      });
    }
    if (accepted.length === 0) return;
    setUploads((current) => [...current, ...accepted]);

    let uploaded = 0;
    for (const item of accepted) {
      try {
        await insuranceClaimsService.uploadDocument(claim.id, item.file, item.documentType, (progress) =>
          updateUpload(item.key, { progress }),
        );
        uploaded += 1;
        setUploads((current) => current.filter((entry) => entry.key !== item.key));
      } catch (error) {
        updateUpload(item.key, {
          state: "error",
          error: error instanceof Error ? error.message : "Upload failed",
        });
      }
    }
    if (uploaded > 0) {
      toast.success(`${uploaded} document${uploaded === 1 ? "" : "s"} uploaded`);
      await load();
    }
  };

  const retryUpload = async (item: StagedDocument) => {
    if (!claim) return;
    updateUpload(item.key, { state: "uploading", progress: 0, error: undefined });
    try {
      await insuranceClaimsService.uploadDocument(claim.id, item.file, item.documentType, (progress) =>
        updateUpload(item.key, { progress }),
      );
      setUploads((current) => current.filter((entry) => entry.key !== item.key));
      toast.success("Document uploaded");
      await load();
    } catch (error) {
      updateUpload(item.key, {
        state: "error",
        error: error instanceof Error ? error.message : "Upload failed",
      });
    }
  };

  const download = async (document: InsuranceClaimDocument) => {
    if (!claim) return;
    setBusyDocumentId(document.id);
    try {
      await insuranceClaimsService.downloadDocument(claim.id, document);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Download failed");
    } finally {
      setBusyDocumentId(null);
    }
  };

  const remove = async (document: InsuranceClaimDocument) => {
    if (!claim) return;
    const confirmed = await confirmAction({
      title: `Remove ${document.fileName}?`,
      description: "The document is removed from this claim. This cannot be undone.",
      confirmLabel: "Remove",
    });
    if (!confirmed) return;
    setBusyDocumentId(document.id);
    try {
      await insuranceClaimsService.removeDocument(claim.id, document.id);
      toast.success("Document removed");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to remove document");
    } finally {
      setBusyDocumentId(null);
    }
  };

  if (loading && !claim) {
    return (
      <div className="flex items-center justify-center py-24 text-sm text-gray-500 dark:text-zinc-400">
        <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Loading claim...
      </div>
    );
  }

  if (!claim) {
    return (
      <div className="flex items-center justify-center py-24 px-4">
        <div className="text-center">
          <h2 className="text-xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Claim Not Found</h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
            {loadError ?? "The claim you're looking for doesn't exist."}
          </p>
          <Button onClick={() => navigateTo("/insurance/claims")}>Back to Claims</Button>
        </div>
      </div>
    );
  }

  const canAttach = (canCreate || canUpdate) && !DOCUMENT_LOCKED.includes(claim.status);
  const canRemove = canUpdate && DOCUMENT_REMOVABLE.includes(claim.status);
  const transitions = canUpdate ? claim.allowedTransitions : [];

  return (
    <>
      <PageHeader
        title="Claim Details"
        breadcrumbs={[
          { label: "Insurance & TPA", onClick: () => navigateTo("/insurance/claims") },
          { label: "Claims", onClick: () => navigateTo("/insurance/claims") },
          { label: claim.claimNumber },
        ]}
        actions={[
          { label: "Refresh", icon: RefreshCw, onClick: () => void load(), variant: "outline", disabled: loading },
          { label: "Print", icon: Printer, onClick: () => window.print(), variant: "outline" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          {/* Header */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <Avatar className="w-20 h-20">
                <AvatarFallback className="text-white text-2xl" style={{ backgroundColor: "var(--brand-primary)" }}>
                  {initialsOf(claim.patientName)}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2 className="text-xl text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {claim.claimNumber}
                  </h2>
                  <ClaimStatusBadge status={claim.status} className="text-xs px-2 py-0.5 w-fit" />
                  <Badge variant="outline" className="text-xs px-2 py-0.5 border-gray-200 dark:border-zinc-700 w-fit">
                    {formatClaimType(claim.claimType)}
                  </Badge>
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  {claim.patientName}
                  {claim.diagnosis ? <> &middot; {claim.diagnosis}</> : null}
                </p>
                {transitions.length > 0 ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="sm" className="mt-3 h-8">
                        Update Status <ChevronDown className="w-3.5 h-3.5 ml-1" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-56 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
                      {transitions.map((status) => (
                        <DropdownMenuItem
                          key={status}
                          className="text-sm text-gray-700 dark:text-zinc-300"
                          onClick={() => setPendingStatus(status)}
                        >
                          {CLAIM_STATUS_ACTION_LABELS[status]}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
              </div>
              <div className="flex gap-3">
                <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-center min-w-[100px]">
                  <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">Claimed</p>
                  <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {formatRupees(claim.claimedAmount)}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-center min-w-[100px]">
                  <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">Approved</p>
                  <p className="text-sm text-green-600 dark:text-green-400" style={{ fontWeight: 600 }}>
                    {formatRupees(claim.approvedAmount)}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-center min-w-[100px]">
                  <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">Settled</p>
                  <p className="text-sm text-emerald-600 dark:text-emerald-400" style={{ fontWeight: 600 }}>
                    {formatRupees(claim.settledAmount)}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Content */}
          <div className="px-4 md:px-6 py-6">
            <Tabs value={activeTab} onValueChange={setActiveTab}>
              <TabsList className="bg-gray-100 dark:bg-zinc-900 mb-6">
                <TabsTrigger value="details">Details</TabsTrigger>
                <TabsTrigger value="documents">Documents ({claim.documents.length})</TabsTrigger>
                <TabsTrigger value="timeline">Timeline</TabsTrigger>
              </TabsList>

              <TabsContent value="details" className="mt-0 space-y-0">
                {/* Patient Info */}
                <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 py-4 md:py-6 items-start">
                  <div>
                    <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Patient Information</h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Patient and policy details</p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {[
                      { label: "Patient Name", value: claim.patientName },
                      { label: "Patient ID", value: claim.patientNumber ?? "N/A" },
                      { label: "Policy Number", value: claim.policyNumber },
                      { label: "Insurance Provider", value: claim.insurerName },
                      { label: "TPA", value: claim.tpaName ?? "N/A" },
                      { label: "Doctor", value: claim.doctorName ?? "N/A" },
                    ].map((item) => (
                      <div key={item.label}>
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">{item.label}</p>
                        <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{item.value}</p>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="border-t border-gray-200 dark:border-zinc-800" />

                {/* Medical Info */}
                <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 py-4 md:py-6 items-start">
                  <div>
                    <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Medical Details</h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Diagnosis and treatment info</p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {[
                      { label: "Diagnosis Code", value: claim.diagnosisCode ?? "N/A" },
                      { label: "Diagnosis", value: claim.diagnosis ?? "N/A" },
                      { label: "Branch", value: claim.branchName ?? "N/A" },
                      { label: "Admission ID", value: claim.admissionReference || "N/A" },
                      { label: "Linked Invoice", value: claim.invoiceNumber ?? "N/A" },
                    ].map((item) => (
                      <div key={item.label}>
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">{item.label}</p>
                        <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{item.value}</p>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="border-t border-gray-200 dark:border-zinc-800" />

                {/* Financial Info */}
                <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 py-4 md:py-6 items-start">
                  <div>
                    <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Financial Summary</h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Amounts and dates</p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {[
                      { label: "Claim Amount", value: formatRupees(claim.claimedAmount) },
                      { label: "Approved Amount", value: claim.approvedAmount !== null ? formatRupees(claim.approvedAmount) : "Pending" },
                      { label: "Settled Amount", value: claim.settledAmount !== null ? formatRupees(claim.settledAmount) : "Pending" },
                      { label: "Submitted Date", value: formatClaimDate(claim.submittedAt) },
                      { label: "Last Updated", value: formatClaimDate(claim.updatedAt) },
                      { label: "Expected Settlement", value: formatClaimDate(claim.expectedSettlementDate) },
                      ...(claim.settlementReference
                        ? [{ label: "Settlement Reference", value: claim.settlementReference }]
                        : []),
                    ].map((item) => (
                      <div key={item.label}>
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">{item.label}</p>
                        <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{item.value}</p>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="border-t border-gray-200 dark:border-zinc-800" />

                {/* Remarks */}
                <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 py-4 md:py-6 items-start">
                  <div>
                    <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Remarks</h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">TPA / insurer notes</p>
                  </div>
                  <div>
                    <p className="text-sm text-gray-700 dark:text-zinc-300 whitespace-pre-wrap">{claim.remarks || "No remarks"}</p>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="documents" className="mt-0">
                <div className="py-6 space-y-3">
                  {canAttach ? (
                    <ClaimDocumentDropzone onFiles={(files) => void uploadFiles(files)} />
                  ) : null}
                  {uploads.map((item) => (
                    <div key={item.key} className="space-y-1">
                      <StagedDocumentRow
                        item={item}
                        locked={item.state === "uploading"}
                        onTypeChange={(documentType) => updateUpload(item.key, { documentType })}
                        onRemove={() => setUploads((current) => current.filter((entry) => entry.key !== item.key))}
                      />
                      {item.state === "error" ? (
                        <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => void retryUpload(item)}>
                          Retry upload
                        </Button>
                      ) : null}
                    </div>
                  ))}
                  {claim.documents.length === 0 && uploads.length === 0 ? (
                    <p className="text-sm text-gray-500 dark:text-zinc-400 text-center py-6">No documents uploaded yet</p>
                  ) : null}
                  {claim.documents.map((document) => (
                    <StoredDocumentRow
                      key={document.id}
                      name={document.fileName}
                      meta={`${CLAIM_DOCUMENT_TYPE_LABELS[document.documentType] ?? "Document"} · ${formatFileSize(document.size)} · Uploaded on ${formatClaimDate(document.uploadedAt)}${document.uploadedByName ? ` by ${document.uploadedByName}` : ""}`}
                      onDownload={() => void download(document)}
                      onRemove={canRemove ? () => void remove(document) : undefined}
                      downloading={busyDocumentId === document.id}
                      removing={busyDocumentId === document.id}
                    />
                  ))}
                </div>
              </TabsContent>

              <TabsContent value="timeline" className="mt-0">
                <div className="py-6">
                  {claim.timeline.length === 0 ? (
                    <p className="text-sm text-gray-500 dark:text-zinc-400">No activity yet</p>
                  ) : (
                    <div className="relative pl-6 space-y-6">
                      <div className="absolute left-2 top-2 bottom-2 w-px bg-gray-200 dark:bg-zinc-800" />
                      {claim.timeline.map((event) => (
                        <div key={event.id} className="relative">
                          <div className="absolute -left-[17px] w-3 h-3 rounded-full bg-gray-300 dark:bg-zinc-700 border-2 border-white dark:border-black" />
                          <div>
                            <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{event.action}</p>
                            {event.note ? (
                              <p className="text-xs text-gray-600 dark:text-zinc-400 mt-0.5 whitespace-pre-wrap">{event.note}</p>
                            ) : null}
                            <p className="text-xs text-gray-500 dark:text-zinc-500 mt-0.5">
                              {formatClaimDate(event.at)} &middot; {event.by ?? "System"}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </div>

      <ClaimStatusDialog
        claim={claim}
        status={pendingStatus}
        onClose={() => setPendingStatus(null)}
        onUpdated={(updated) => setClaim(updated)}
      />
    </>
  );
}
