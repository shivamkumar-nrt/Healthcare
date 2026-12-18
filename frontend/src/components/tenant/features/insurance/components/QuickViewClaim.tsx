"use client";

import { useEffect, useState } from "react";
import {
  Shield,
  FileText,
  Calendar,
  IndianRupee,
  User as UserIcon,
  Building2,
  Clock,
  CheckCircle,
  CircleDollarSign,
  X,
  Stethoscope,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_ICON_BUTTON_CLASS,
  SHEET_BRAND_HEADER_TILE_CLASS,
} from "@/components/ui/sheet-styles";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  insuranceClaimsService,
  type InsuranceClaim,
  type InsuranceClaimDocument,
} from "@/services/insurance-claims.service";
import { ClaimStatusBadge } from "./ClaimStatusBadge";
import {
  CLAIM_DOCUMENT_TYPE_LABELS,
  formatClaimDate,
  formatClaimType,
  formatRupeesCompact,
  initialsOf,
} from "../insurance-claims.helpers";

interface QuickViewClaimProps {
  claim: InsuranceClaim | null;
  open: boolean;
  onClose: () => void;
  onViewFull?: (id: string) => void;
}

export function QuickViewClaim({ claim, open, onClose, onViewFull }: QuickViewClaimProps) {
  const [loaded, setLoaded] = useState<{
    claimId: string;
    documents: InsuranceClaimDocument[];
  } | null>(null);

  // The list row carries a document count only; the names come with the detail.
  useEffect(() => {
    if (!open || !claim) return;
    let cancelled = false;
    insuranceClaimsService
      .get(claim.id)
      .then((detail) => {
        if (!cancelled) setLoaded({ claimId: claim.id, documents: detail.documents });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ claimId: claim.id, documents: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [open, claim]);

  const documents = claim && loaded?.claimId === claim.id ? loaded.documents : null;

  if (!claim) return null;

  const diagnosis = [claim.diagnosisCode, claim.diagnosis].filter(Boolean).join(" - ") || "N/A";

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen [&>button:last-child]:hidden">
        {/* Header */}
        <SheetHeader variant="brand" className="pr-5">
          <div className="flex items-center gap-3">
            <Avatar className="w-10 h-10 shrink-0">
              <AvatarFallback className={`text-sm ${SHEET_BRAND_HEADER_TILE_CLASS}`} style={{ fontWeight: 600 }}>
                {initialsOf(claim.patientName)}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <SheetTitle className="truncate">
                  {claim.claimNumber}
                </SheetTitle>
                <ClaimStatusBadge status={claim.status} className="shrink-0 text-[0.625rem] px-1.5 py-0 !border-transparent !bg-white" iconClassName="w-3 h-3 mr-0.5" />
              </div>
              <p className="text-xs text-white/80 truncate">
                {claim.patientName} &middot; {formatClaimType(claim.claimType)}
              </p>
            </div>
            <Button variant="ghost" size="icon" className={`h-8 w-8 shrink-0 ${SHEET_BRAND_HEADER_ICON_BUTTON_CLASS}`} onClick={onClose}>
              <X className="w-4 h-4" />
            </Button>
          </div>
          <SheetDescription className="sr-only">Claim quick view</SheetDescription>
        </SheetHeader>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {/* Amount Cards */}
          <div className="px-6 pt-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-center">
                <div className="flex items-center justify-center gap-1.5 mb-1">
                  <IndianRupee className="w-3.5 h-3.5 text-gray-600 dark:text-zinc-400" />
                  <span className="text-[0.625rem] text-gray-600 dark:text-zinc-400">Claimed</span>
                </div>
                <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {formatRupeesCompact(claim.claimedAmount)}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-center">
                <div className="flex items-center justify-center gap-1.5 mb-1">
                  <CheckCircle className="w-3.5 h-3.5 text-gray-600 dark:text-zinc-400" />
                  <span className="text-[0.625rem] text-gray-600 dark:text-zinc-400">Approved</span>
                </div>
                <p className="text-sm text-green-600 dark:text-green-400" style={{ fontWeight: 600 }}>
                  {formatRupeesCompact(claim.approvedAmount)}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-center">
                <div className="flex items-center justify-center gap-1.5 mb-1">
                  <CircleDollarSign className="w-3.5 h-3.5 text-gray-600 dark:text-zinc-400" />
                  <span className="text-[0.625rem] text-gray-600 dark:text-zinc-400">Settled</span>
                </div>
                <p className="text-sm text-emerald-600 dark:text-emerald-400" style={{ fontWeight: 600 }}>
                  {formatRupeesCompact(claim.settledAmount)}
                </p>
              </div>
            </div>
          </div>

          <div className="border-b border-gray-200 dark:border-zinc-800 mt-4" />

          {/* Details */}
          <div className="px-6 py-4 space-y-4">
            {[
              { icon: UserIcon, label: "Patient", value: claim.patientName },
              { icon: FileText, label: "Policy Number", value: claim.policyNumber },
              { icon: Shield, label: "Insurance Provider", value: claim.insurerName },
              { icon: Building2, label: "TPA", value: claim.tpaName ?? "N/A" },
              { icon: Stethoscope, label: "Diagnosis", value: diagnosis },
              { icon: UserIcon, label: "Doctor", value: claim.doctorName ?? "N/A" },
            ].map((item) => (
              <div key={item.label} className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <item.icon className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">{item.label}</p>
                  <p className="text-sm font-medium text-black dark:text-white">{item.value}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          {/* Dates */}
          <div className="px-6 py-4 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Submitted</p>
                <p className="text-sm font-medium text-black dark:text-white">{formatClaimDate(claim.submittedAt)}</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Clock className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Last Updated</p>
                <p className="text-sm font-medium text-black dark:text-white">{formatClaimDate(claim.updatedAt)}</p>
              </div>
            </div>
          </div>

          {/* Remarks */}
          {claim.remarks && (
            <>
              <div className="border-t border-gray-200 dark:border-zinc-800" />
              <div className="px-6 py-4">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <FileText className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Remarks</p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400 whitespace-pre-wrap">{claim.remarks}</p>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Documents */}
          <div className="border-t border-gray-200 dark:border-zinc-800" />
          <div className="px-6 py-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                <FileText className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">Documents</p>
                <div className="flex flex-wrap gap-1">
                  {documents === null ? (
                    <span className="text-xs text-gray-400 dark:text-zinc-500">
                      {claim.documentCount} document{claim.documentCount === 1 ? "" : "s"}
                    </span>
                  ) : documents.length === 0 ? (
                    <span className="text-xs text-gray-400 dark:text-zinc-500">No documents</span>
                  ) : (
                    documents.map((document) => (
                      <Badge
                        key={document.id}
                        variant="outline"
                        className="text-[0.625rem] px-1.5 py-0 border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-400"
                        title={document.fileName}
                      >
                        {CLAIM_DOCUMENT_TYPE_LABELS[document.documentType] ?? document.fileName}
                      </Badge>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex-shrink-0 px-6 py-4 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
          <Button variant="outline" className="w-full border-gray-200 dark:border-zinc-700" onClick={() => onViewFull?.(claim.id)}>
            View Full Details
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
