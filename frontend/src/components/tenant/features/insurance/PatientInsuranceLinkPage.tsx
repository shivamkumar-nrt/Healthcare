"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import {
  CreditCard,
  Edit,
  Eye,
  Loader2,
  MoreHorizontal,
  Plus,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import {
  MODAL_HEADER_BAND_CLASS,
  MODAL_HEADER_CLOSE_CLASS,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { displayRef } from "@/lib/display-ref";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import type { MedicalMasterStatusFilter } from "@/components/tenant/features/medical-masters/medical-masters.helpers";
import {
  insuranceMastersService,
  type PolicyItem,
  type TpaItem,
  type ClaimTypeItem,
  type PmjayBisSearchType,
  type PmjayBisBeneficiary,
  type PmjayBisSearchResponse,
  type PmjayBeneficiarySnapshot,
  type PmjayPatientMatch,
  type PmjayLinkExtras,
  pmjaySearchPlaceholder,
} from "@/services/insurance-masters.service";
import { branchesService, type BranchItem } from "@/services/branches.service";
import { getPatients, type PatientListItem } from "@/services/patients.service";
import { appointmentsService } from "@/services/appointments.service";
import { PmjayBeneficiaryCard } from "./PmjayBeneficiaryCard";
import { Textarea } from "@/components/ui/textarea";
import {
  PmjayCompactBadges,
  PmjayLinkStatusPanel,
  kycRequired,
} from "./PmjayLinkStatusPanel";

const MANAGE_PERMISSION = "tenant:insurance.patient-link:update";

type StatusValue = "Active" | "Inactive";

const VERIFICATION_STATUSES = ["PENDING", "VERIFIED", "REJECTED"] as const;
const VERIFICATION_LABELS: Record<(typeof VERIFICATION_STATUSES)[number], string> = {
  PENDING: "Pending",
  VERIFIED: "Verified",
  REJECTED: "Rejected",
};

type AppointmentOption = {
  id: string;
  label: string;
};

type LinkRow = {
  id: string;
  branchId: string;
  branchName: string;
  patientId: string;
  patientName: string;
  patientNumber: string;
  appointmentId: string;
  policyId: string;
  policyPlanName: string;
  insurerId: string;
  insurerName: string;
  insurerIntegrationStatus: string | null;
  tpaId: string;
  tpaName: string;
  claimTypeId: string;
  claimTypeName: string;
  memberId: string;
  policyNumberSnapshot: string;
  cardReference: string;
  verificationStatus: (typeof VERIFICATION_STATUSES)[number];
  verificationRemarks: string | null;
  verifiedAt: string | null;
  status: StatusValue;
  createdAt: string;
  updatedAt: string;
  isPmjay: boolean;
  pmjayFamilyId: string | null;
  pmjayBeneficiaryName: string | null;
  pmjayGender: string | null;
  pmjayAge: number | null;
  pmjayState: string | null;
  pmjayDistrict: string | null;
  pmjayCategory: string | null;
  pmjayCardStatus: string | null;
  pmjayValidTill: string | null;
  patientMatchStatus: string | null;
  patientMatchRemarks: string | null;
  kycStatus: string | null;
  kycVerifiedAt: string | null;
  consentGiven: boolean;
  consentMode: string | null;
  consentCapturedAt: string | null;
};

function isPmjayPolicy(policy: PolicyItem | undefined | null) {
  if (!policy) return false;
  // The backend decides PM-JAY by the insurer code, so match on it exactly.
  return policy.insurerCode === "AYUSHMAN";
}

function toSnapshot(b: PmjayBisBeneficiary): PmjayBeneficiarySnapshot {
  const g = (b.gender ?? "O").trim().charAt(0).toUpperCase();
  return {
    pmjayId: b.pmjayId,
    familyId: b.familyId,
    beneficiaryName: b.beneficiaryName,
    gender: g === "M" || g === "F" ? g : "O",
    age: b.age,
    cardStatus: b.cardStatus,
    state: b.state,
    district: b.district,
    category: b.category,
    validTill: b.validTill,
  };
}

function rowToSnapshot(row: LinkRow): PmjayBeneficiarySnapshot | null {
  if (!row.isPmjay || !row.pmjayBeneficiaryName) return null;
  const g = (row.pmjayGender ?? "O").charAt(0).toUpperCase();
  return {
    pmjayId: row.memberId,
    familyId: row.pmjayFamilyId ?? "",
    beneficiaryName: row.pmjayBeneficiaryName,
    gender: g === "M" || g === "F" ? g : "O",
    age: row.pmjayAge ?? 0,
    cardStatus: row.pmjayCardStatus === "PENDING_EKYC" ? "PENDING_EKYC" : "ISSUED",
    state: row.pmjayState ?? "",
    district: row.pmjayDistrict ?? "",
    category: row.pmjayCategory === "URBAN" ? "URBAN" : "RURAL",
    validTill: row.pmjayValidTill ?? "",
  };
}

const formSchema = z.object({
  branchId: z.string().trim().min(1, "Branch is required"),
  patientId: z.string().trim().min(1, "Patient is required"),
  patientLabel: z.string().trim().optional(),
  appointmentId: z.string().trim().optional().or(z.literal("")),
  policyId: z.string().trim().min(1, "Policy is required"),
  tpaId: z.string().trim().optional().or(z.literal("")),
  claimTypeId: z.string().trim().min(1, "Claim type is required"),
  memberId: z.string().trim().min(1, "Member/card ID is required").max(60),
  cardReference: z.string().trim().max(100).optional().or(z.literal("")),
  verificationStatus: z.enum(VERIFICATION_STATUSES),
  status: z.enum(["Active", "Inactive"]),
});

type FormValues = z.infer<typeof formSchema>;

const emptyValues: FormValues = {
  branchId: "",
  patientId: "",
  patientLabel: "",
  appointmentId: "",
  policyId: "",
  tpaId: "",
  claimTypeId: "",
  memberId: "",
  cardReference: "",
  verificationStatus: "PENDING",
  status: "Active",
};

function mapRow(item: {
  id: string;
  branchId: string;
  branchName?: string | null;
  patientId: string;
  patientName?: string | null;
  patientNumber?: string | null;
  appointmentId?: string | null;
  policyId: string;
  policyPlanName?: string | null;
  insurerId: string;
  insurerName?: string | null;
  insurerIntegrationStatus?: string | null;
  tpaId?: string | null;
  tpaName?: string | null;
  claimTypeId: string;
  claimTypeName?: string | null;
  memberId: string;
  policyNumberSnapshot: string;
  cardReference?: string | null;
  verificationStatus: string;
  verificationRemarks?: string | null;
  verifiedAt?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
} & PmjayLinkExtras): LinkRow {
  return {
    id: item.id,
    branchId: item.branchId,
    branchName: item.branchName ?? "—",
    patientId: item.patientId,
    patientName: item.patientName ?? "—",
    patientNumber: item.patientNumber ?? "—",
    appointmentId: item.appointmentId ?? "",
    policyId: item.policyId,
    policyPlanName: item.policyPlanName ?? "—",
    insurerId: item.insurerId,
    insurerName: item.insurerName ?? "—",
    insurerIntegrationStatus: item.insurerIntegrationStatus ?? null,
    tpaId: item.tpaId ?? "",
    tpaName: item.tpaName ?? "—",
    claimTypeId: item.claimTypeId,
    claimTypeName: item.claimTypeName ?? "—",
    memberId: item.memberId,
    policyNumberSnapshot: item.policyNumberSnapshot,
    cardReference: item.cardReference ?? "—",
    verificationStatus:
      (item.verificationStatus as LinkRow["verificationStatus"]) ?? "PENDING",
    verificationRemarks: item.verificationRemarks ?? null,
    verifiedAt: item.verifiedAt ?? null,
    status: item.isActive ? "Active" : "Inactive",
    createdAt: new Date(item.createdAt).toISOString().slice(0, 10),
    updatedAt: new Date(item.updatedAt).toISOString().slice(0, 10),
    isPmjay: Boolean(item.pmjayBeneficiaryName),
    pmjayFamilyId: item.pmjayFamilyId ?? null,
    pmjayBeneficiaryName: item.pmjayBeneficiaryName ?? null,
    pmjayGender: item.pmjayGender ?? null,
    pmjayAge: item.pmjayAge ?? null,
    pmjayState: item.pmjayState ?? null,
    pmjayDistrict: item.pmjayDistrict ?? null,
    pmjayCategory: item.pmjayCategory ?? null,
    pmjayCardStatus: item.pmjayCardStatus ?? null,
    pmjayValidTill: item.pmjayValidTill ?? null,
    patientMatchStatus: item.patientMatchStatus ?? null,
    patientMatchRemarks: item.patientMatchRemarks ?? null,
    kycStatus: item.kycStatus ?? null,
    kycVerifiedAt: item.kycVerifiedAt ?? null,
    consentGiven: Boolean(item.consentGiven),
    consentMode: item.consentMode ?? null,
    consentCapturedAt: item.consentCapturedAt ?? null,
  };
}

function mapRowToFormValues(row: LinkRow): FormValues {
  return {
    branchId: row.branchId,
    patientId: row.patientId,
    patientLabel: `${row.patientName} (${row.patientNumber})`,
    appointmentId: row.appointmentId,
    policyId: row.policyId,
    tpaId: row.tpaId,
    claimTypeId: row.claimTypeId,
    memberId: row.memberId,
    cardReference: row.cardReference === "—" ? "" : row.cardReference,
    verificationStatus: row.verificationStatus,
    status: row.status,
  };
}

export function PatientInsuranceLinkPage() {
  const { isHeaderPinned, setIsHeaderPinned, activeBranch } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canManage =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, MANAGE_PERMISSION);

  const [branches, setBranches] = useState<BranchItem[]>([]);
  const clinicBranches = useMemo(
    () =>
      branches.filter(
        (branch) =>
          branch.isActive &&
          (branch.type === "clinic" || branch.type === "branch"),
      ),
    [branches],
  );
  const [policies, setPolicies] = useState<PolicyItem[]>([]);
  const activePolicies = useMemo(
    () => policies.filter((item) => item.isActive),
    [policies],
  );
  const [tpas, setTpas] = useState<TpaItem[]>([]);
  const activeTpas = useMemo(() => tpas.filter((item) => item.isActive), [tpas]);
  const [claimTypes, setClaimTypes] = useState<ClaimTypeItem[]>([]);
  const activeClaimTypes = useMemo(
    () => claimTypes.filter((item) => item.isActive),
    [claimTypes],
  );

  const [patientQuery, setPatientQuery] = useState("");
  const [patientResults, setPatientResults] = useState<PatientListItem[]>([]);
  const [isSearchingPatients, setIsSearchingPatients] = useState(false);
  const [showPatientResults, setShowPatientResults] = useState(false);
  const [appointmentOptions, setAppointmentOptions] = useState<AppointmentOption[]>([]);

  const [rows, setRows] = useState<LinkRow[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<MedicalMasterStatusFilter>("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [editingRow, setEditingRow] = useState<LinkRow | null>(null);
  const [viewRow, setViewRow] = useState<LinkRow | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const [showPmjaySearch, setShowPmjaySearch] = useState(false);
  const [pmjaySearchType, setPmjaySearchType] = useState<PmjayBisSearchType>("FAMILY_ID");
  const [pmjaySearchValue, setPmjaySearchValue] = useState("");
  const [pmjaySearching, setPmjaySearching] = useState(false);
  const [pmjayResult, setPmjayResult] = useState<PmjayBisSearchResponse | null>(null);
  const [pmjayBeneficiary, setPmjayBeneficiary] =
    useState<PmjayBeneficiarySnapshot | null>(null);
  const [pmjayFromRow, setPmjayFromRow] = useState(false);
  const [pmjayMatch, setPmjayMatch] = useState<PmjayPatientMatch | null>(null);
  const [pmjayMatchLoading, setPmjayMatchLoading] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    setValue,
    getValues,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: emptyValues,
  });
  const selectedBranchId = watch("branchId");
  const selectedPatientId = watch("patientId");
  const patientLabel = watch("patientLabel");
  const selectedPolicyId = watch("policyId");
  const selectedPolicy = useMemo(
    () => policies.find((item) => item.id === selectedPolicyId),
    [policies, selectedPolicyId],
  );
  const isPmjayForm = isPmjayPolicy(selectedPolicy);
  const pmjayExpired = Boolean(
    pmjayBeneficiary?.validTill &&
    pmjayBeneficiary.validTill < new Date().toISOString().slice(0, 10),
  );
  const reuseExistingSnapshot =
    pmjayFromRow && editingRow !== null && selectedPatientId === editingRow.patientId;
  const pmjayMismatchBlocked =
    isPmjayForm &&
    !reuseExistingSnapshot &&
    pmjayMatch?.status === "MISMATCH" &&
    overrideReason.trim().length < 5;

  useEffect(() => {
    void branchesService
      .listBranches({}, { page: 1, pageSize: 500 })
      .then((response) => setBranches(response.data))
      .catch(() => toast.error("Failed to load branches"));
  }, []);

  useEffect(() => {
    void insuranceMastersService
      .lookupActivePolicies(200)
      .then(setPolicies)
      .catch(() => toast.error("Failed to load policies"));
  }, []);

  useEffect(() => {
    void insuranceMastersService
      .lookupActiveTpas(200)
      .then(setTpas)
      .catch(() => toast.error("Failed to load TPAs"));
  }, []);

  useEffect(() => {
    void insuranceMastersService
      .lookupActiveClaimTypes(200)
      .then(setClaimTypes)
      .catch(() => toast.error("Failed to load claim types"));
  }, []);

  useEffect(() => {
    if (isDialogOpen && editingRow === null && !selectedBranchId && activeBranch?.id) {
      const match = clinicBranches.find((branch) => branch.id === activeBranch.id);
      if (match) {
        setValue("branchId", match.id, { shouldValidate: true });
      }
    }
  }, [activeBranch?.id, clinicBranches, editingRow, isDialogOpen, selectedBranchId, setValue]);

  useEffect(() => {
    const query = patientQuery.trim();
    if (!showPatientResults || query.length < 2) {
      setPatientResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        setIsSearchingPatients(true);
        const response = await getPatients({ search: query }, { page: 1, pageSize: 10 });
        setPatientResults(response.data);
      } catch {
        toast.error("Failed to search patients");
      } finally {
        setIsSearchingPatients(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [patientQuery, showPatientResults]);

  useEffect(() => {
    if (!selectedPatientId || !selectedBranchId) {
      setAppointmentOptions([]);
      return;
    }
    void appointmentsService
      .getAppointments(
        { patientId: selectedPatientId, branchId: selectedBranchId },
        { page: 1, pageSize: 20 },
      )
      .then((response) => {
        setAppointmentOptions(
          response.data.map((item) => ({
            id: item.id,
            label: `${item.appointmentDate} ${item.startTime ?? ""} · ${item.visitType ?? "Visit"}`.trim(),
          })),
        );
      })
      .catch(() => setAppointmentOptions([]));
  }, [selectedPatientId, selectedBranchId]);

  useEffect(() => {
    if (!isPmjayForm) return;
    setValue("tpaId", "");
    const cashless = activeClaimTypes.find((item) => item.code === "CASHLESS");
    if (cashless && !getValues("claimTypeId")) {
      setValue("claimTypeId", cashless.id, { shouldValidate: true });
    }
  }, [isPmjayForm, activeClaimTypes, setValue, getValues]);

  useEffect(() => {
    setOverrideReason("");
    setPmjayMatch(null);
    if (!pmjayBeneficiary || !selectedPatientId || reuseExistingSnapshot) {
      setPmjayMatchLoading(false);
      return;
    }
    let cancelled = false;
    setPmjayMatchLoading(true);
    void insuranceMastersService
      .matchPmjayPatient({ patientId: selectedPatientId, beneficiary: pmjayBeneficiary })
      .then((result) => {
        if (!cancelled) setPmjayMatch(result);
      })
      .catch((error) => {
        if (!cancelled) {
          toast.error(error instanceof Error ? error.message : "Patient match check failed");
        }
      })
      .finally(() => {
        if (!cancelled) setPmjayMatchLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pmjayBeneficiary, selectedPatientId, reuseExistingSnapshot]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 400);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, statusFilter, sorting]);

  const loadRows = useCallback(async () => {
    try {
      setLoading(true);
      const response = await insuranceMastersService.listPatientInsuranceLinks({
        search: debouncedSearch,
        status: statusFilter,
        page: currentPage,
        pageSize,
      });
      setRows(response.data.map((item) => mapRow(item)));
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load patient insurance links",
      );
    } finally {
      setLoading(false);
    }
  }, [currentPage, debouncedSearch, pageSize, statusFilter]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  const openAdd = () => {
    setEditingRow(null);
    reset(emptyValues);
    setPatientQuery("");
    setShowPatientResults(false);
    setShowPmjaySearch(false);
    setPmjayResult(null);
    setPmjaySearchValue("");
    setPmjayBeneficiary(null);
    setPmjayFromRow(false);
    setIsDialogOpen(true);
  };

  const openEdit = useCallback(
    (row: LinkRow) => {
      if (!canManage) return;
      setEditingRow(row);
      reset(mapRowToFormValues(row));
      setPatientQuery("");
      setShowPatientResults(false);
      setShowPmjaySearch(false);
      setPmjayResult(null);
      setPmjaySearchValue("");
      const snapshot = rowToSnapshot(row);
      setPmjayBeneficiary(snapshot);
      setPmjayFromRow(Boolean(snapshot));
      setIsDialogOpen(true);
    },
    [canManage, reset],
  );

  const handlePmjaySearch = async () => {
    const value = pmjaySearchValue.trim();
    if (!value) {
      toast.error("Enter a value to search");
      return;
    }
    setPmjaySearching(true);
    setPmjayResult(null);
    try {
      const result = await insuranceMastersService.searchPmjayBeneficiary({
        searchType: pmjaySearchType,
        searchValue: value,
        branchId: selectedBranchId || undefined,
      });
      setPmjayResult(result);
      if (!result.found) {
        toast.error("No beneficiary found for this identifier");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "PM-JAY search failed");
    } finally {
      setPmjaySearching(false);
    }
  };

  const handleUsePmjayBeneficiary = (beneficiary: PmjayBisBeneficiary) => {
    setValue("memberId", beneficiary.pmjayId, { shouldValidate: true });
    setValue("cardReference", beneficiary.familyId);
    setPmjayBeneficiary(toSnapshot(beneficiary));
    setPmjayFromRow(false);
    const pmjayPolicy = activePolicies.find((item) => isPmjayPolicy(item));
    if (pmjayPolicy) setValue("policyId", pmjayPolicy.id, { shouldValidate: true });
    setShowPmjaySearch(false);
    toast.success(`Prefilled from ${beneficiary.beneficiaryName}'s PM-JAY record`);
  };

  const handleDelete = useCallback(async (row: LinkRow) => {
    if (!canManage) return;
    const confirmed = await confirmAction({
      title: `Delete ${row.patientName}'s insurance link?`,
      description: "The insurance link will be permanently removed. This cannot be undone.",
      confirmLabel: "Delete Insurance Link",
    });
    if (!confirmed) return;
    const loadingToast = toast.loading("Deleting link...");
    try {
      await insuranceMastersService.deletePatientInsuranceLink(row.id);
      toast.success("Link deleted successfully", { id: loadingToast });
      if (viewRow?.id === row.id) setViewRow(null);
      await loadRows();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to delete link",
        { id: loadingToast },
      );
    }
  }, [canManage, loadRows, viewRow?.id]);

  const handleVerify = useCallback(
    async (row: LinkRow) => {
      if (!canManage) return;
      const loadingToast = toast.loading("Checking eligibility...");
      try {
        const updated = row.isPmjay
          ? await insuranceMastersService.autoVerifyPatientInsuranceLinkEligibility(row.id)
          : await insuranceMastersService.verifyPatientInsuranceLinkEligibility(row.id);
        const mapped = mapRow(updated);
        if (mapped.verificationStatus === "VERIFIED") {
          toast.success(mapped.verificationRemarks || "Card verified", {
            id: loadingToast,
          });
        } else {
          toast.error(mapped.verificationRemarks || "Card failed eligibility check", {
            id: loadingToast,
          });
        }
        if (viewRow?.id === row.id) setViewRow(mapped);
        await loadRows();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to check eligibility",
          { id: loadingToast },
        );
      }
    },
    [canManage, loadRows, viewRow?.id],
  );

  const handleAutoVerify = useCallback(
    async (row: LinkRow) => {
      const isVidal = row.tpaName?.toLowerCase().includes("vidal");
      if (!canManage || (!isVidal && row.insurerIntegrationStatus !== "MOCK_INTEGRATION")) return;
      const loadingToast = toast.loading(
        isVidal
          ? "Verifying policy with Vidal VINGS gateway..."
          : "Checking eligibility via integration..."
      );
      try {
        const updated =
          await insuranceMastersService.autoVerifyPatientInsuranceLinkEligibility(row.id);
        const mapped = mapRow(updated);
        if (mapped.verificationStatus === "VERIFIED") {
          toast.success(
            isVidal
              ? `Vidal VINGS: Policy Active & Verified (${mapped.verificationRemarks || "Eligible"})`
              : mapped.verificationRemarks || "Card verified",
            { id: loadingToast },
          );
        } else {
          toast.error(mapped.verificationRemarks || "Card failed eligibility check", {
            id: loadingToast,
          });
        }
        if (viewRow?.id === row.id) setViewRow(mapped);
        await loadRows();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to check eligibility",
          { id: loadingToast },
        );
      }
    },
    [canManage, loadRows, viewRow?.id],
  );

  const handleSave = async (values: FormValues) => {
    if (isPmjayForm) {
      if (!pmjayBeneficiary) {
        toast.error("Search PM-JAY (BIS) and select the beneficiary first");
        return;
      }
      if (pmjayExpired) {
        toast.error("This PM-JAY card's validity has ended");
        return;
      }
      if (pmjayMatchLoading) {
        toast.error("Patient match check is still running");
        return;
      }
      if (pmjayMismatchBlocked) {
        toast.error("Provide an override reason (min 5 characters) for the patient mismatch");
        return;
      }
    }
    const payload = {
      branchId: values.branchId,
      patientId: values.patientId,
      appointmentId: values.appointmentId?.trim() || undefined,
      policyId: values.policyId,
      tpaId: values.tpaId?.trim() || undefined,
      claimTypeId: values.claimTypeId,
      memberId: values.memberId.trim(),
      cardReference: values.cardReference?.trim() || undefined,
      ...(isPmjayForm ? {} : { verificationStatus: values.verificationStatus }),
      ...(isPmjayForm && pmjayBeneficiary && !reuseExistingSnapshot
        ? {
          pmjayBeneficiary,
          matchOverrideReason:
            pmjayMatch?.status === "MISMATCH" ? overrideReason.trim() : undefined,
        }
        : {}),
      isActive: values.status === "Active",
    } as Parameters<typeof insuranceMastersService.createPatientInsuranceLink>[0];

    const loadingToast = toast.loading(
      editingRow ? "Updating link..." : "Creating link...",
    );

    try {
      setSaving(true);
      if (editingRow) {
        await insuranceMastersService.updatePatientInsuranceLink(
          editingRow.id,
          payload,
        );
      } else {
        await insuranceMastersService.createPatientInsuranceLink(payload);
      }
      toast.success(
        editingRow ? "Link updated successfully" : "Link created successfully",
        { id: loadingToast },
      );
      setIsDialogOpen(false);
      setEditingRow(null);
      reset(emptyValues);
      await loadRows();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save link";
      if (message.toLowerCase().includes("appointment")) {
        setError("appointmentId", { type: "server", message });
      } else if (message.toLowerCase().includes("patient")) {
        setError("patientId", { type: "server", message });
      }
      toast.error(message, { id: loadingToast });
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<LinkRow>[] = useMemo(
    () => [
      {
        accessorKey: "patientName",
        header: "Patient",
        cell: ({ row }) => (
          <div>
            <span
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              {row.original.patientName}
            </span>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              {row.original.patientNumber}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "insurerName",
        header: "Insurer",
        enableSorting: false,
        cell: ({ row }) => (
          <div>
            <span className="text-sm text-gray-700 dark:text-zinc-300">
              {row.original.insurerName}
            </span>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              {displayRef(row.original.memberId)}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "claimTypeName",
        header: "Claim Type",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300">
            {row.original.claimTypeName}
          </span>
        ),
      },
      {
        id: "pmjay",
        header: "PM-JAY",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.isPmjay ? (
            <PmjayCompactBadges row={row.original} />
          ) : (
            <span className="text-xs text-gray-400">—</span>
          ),
      },
      {
        accessorKey: "verificationStatus",
        header: "Verification",
        cell: ({ row }) => {
          const value = row.original.verificationStatus;
          const classes =
            value === "VERIFIED"
              ? "bg-green-500/10 text-green-600 border-green-200 dark:border-green-900"
              : value === "REJECTED"
                ? "bg-red-500/10 text-red-600 border-red-200 dark:border-red-900"
                : "bg-amber-500/10 text-amber-600 border-amber-200 dark:border-amber-900";
          const isVings = row.original.verificationRemarks?.includes("VINGS");
          return (
            <div className="flex items-center gap-1.5 flex-wrap">
              <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 ${classes}`}>
                {VERIFICATION_LABELS[value]}
              </Badge>
              {isVings && (
                <span className="inline-flex items-center text-[0.625rem] px-1.5 py-0 rounded border font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800">
                  VINGS
                </span>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge
            variant="outline"
            className={`text-[0.625rem] px-1.5 py-0 ${row.original.status === "Active"
              ? "bg-green-500/10 text-green-600 border-green-200 dark:border-green-900"
              : "bg-gray-500/10 text-gray-600 border-gray-200 dark:border-zinc-700"
              }`}
          >
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7 text-gray-400">
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={() => setViewRow(row.original)}>
                <Eye className="w-4 h-4 mr-2" />
                View Details
              </DropdownMenuItem>
              {canManage && (
                <DropdownMenuItem onClick={() => openEdit(row.original)}>
                  <Edit className="w-4 h-4 mr-2" />
                  Edit
                </DropdownMenuItem>
              )}
              {canManage && (
                <DropdownMenuItem
                  disabled={row.original.isPmjay && !row.original.consentGiven}
                  onClick={() => void handleVerify(row.original)}
                >
                  <ShieldCheck className="w-4 h-4 mr-2" />
                  Verify Eligibility
                </DropdownMenuItem>
              )}
              {canManage &&
                !row.original.isPmjay &&
                (row.original.insurerIntegrationStatus === "MOCK_INTEGRATION" ||
                  row.original.tpaName?.toLowerCase().includes("vidal")) && (
                  <DropdownMenuItem onClick={() => void handleAutoVerify(row.original)}>
                    <Zap className="w-4 h-4 mr-2" />
                    {row.original.tpaName?.toLowerCase().includes("vidal")
                      ? "Verify Policy (Vidal VINGS)"
                      : "Auto-Verify (Integration)"}
                  </DropdownMenuItem>
                )}
              {canManage && (
                <DropdownMenuItem
                  className="text-red-600 dark:text-red-400"
                  onClick={() => void handleDelete(row.original)}
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [canManage, handleAutoVerify, handleDelete, handleVerify, openEdit],
  );

  return (
    <>
      <PageHeader
        title="Patient Insurance"
        breadcrumbs={[
          { label: "Insurance & TPA" },
          { label: "Patient Insurance" },
        ]}
        actions={
          canManage
            ? [
              {
                label: "Link Patient",
                icon: Plus,
                onClick: openAdd,
                variant: "primary" as const,
              },
            ]
            : []
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="grid grid-cols-12 gap-3">
              <div className="col-span-12 md:col-span-8 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search by patient name or number..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="pl-9 h-9 text-sm w-full"
                />
              </div>
              <div className="col-span-12 md:col-span-4">
                <Select
                  value={statusFilter}
                  onValueChange={(value) =>
                    setStatusFilter(value as MedicalMasterStatusFilter)
                  }
                >
                  <SelectTrigger className="h-9 text-sm w-full">
                    <SelectValue placeholder="All Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    <SelectItem value="Active">Active</SelectItem>
                    <SelectItem value="Inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </Card>
        }
      />

      <div className={`px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable
          columns={columns}
          data={rows}
          onRowClick={(row) => setViewRow(row)}
          loading={loading}
          loadingText="Refreshing patient insurance links..."
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          emptyState={
            <div className="text-center py-12">
              <CreditCard className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-gray-600 dark:text-zinc-400">
                No patient insurance links found
              </p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {rows.length} of {totalRows} links
            </div>
          }
        />
      </div>

      {isDialogOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setIsDialogOpen(false)}
          />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                {editingRow ? "Edit Patient Insurance Link" : "Link Patient to Insurance"}
              </h2>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setIsDialogOpen(false)}
              >
                <X />
              </button>
            </div>
            <form onSubmit={handleSubmit(handleSave)}>
              <div className="px-6 py-4 space-y-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Branch *
                  </Label>
                  <Controller
                    control={control}
                    name="branchId"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue placeholder="Select branch" />
                        </SelectTrigger>
                        <SelectContent>
                          {clinicBranches.map((branch) => (
                            <SelectItem key={branch.id} value={branch.id}>
                              {branch.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.branchId?.message && (
                    <p className="mt-1 text-xs text-red-500">{errors.branchId.message}</p>
                  )}
                </div>

                <div className="relative">
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Patient *
                  </Label>
                  {selectedPatientId && patientLabel ? (
                    <div className="flex items-center justify-between h-9 px-3 rounded-md border border-gray-200 dark:border-zinc-800 text-sm">
                      <span>{patientLabel}</span>
                      <button
                        type="button"
                        className="text-xs text-gray-500 hover:text-gray-800 dark:hover:text-white"
                        onClick={() => {
                          setValue("patientId", "", { shouldValidate: true });
                          setValue("patientLabel", "");
                          setValue("appointmentId", "");
                        }}
                      >
                        Change
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="relative">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                        <Input
                          value={patientQuery}
                          onChange={(event) => {
                            setPatientQuery(event.target.value);
                            setShowPatientResults(true);
                          }}
                          onFocus={() => setShowPatientResults(true)}
                          placeholder="Search by name, phone or patient number..."
                          className="pl-9 h-9 text-sm"
                        />
                      </div>
                      {showPatientResults && patientQuery.trim().length >= 2 && (
                        <div className="absolute z-10 mt-1 w-full max-h-56 overflow-y-auto rounded-md border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-lg">
                          {isSearchingPatients ? (
                            <div className="px-3 py-2 text-xs text-gray-500">Searching...</div>
                          ) : patientResults.length === 0 ? (
                            <div className="px-3 py-2 text-xs text-gray-500">No patients found</div>
                          ) : (
                            patientResults.map((patient) => (
                              <button
                                type="button"
                                key={patient.id}
                                className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 dark:hover:bg-zinc-900"
                                onClick={() => {
                                  setValue("patientId", patient.id, { shouldValidate: true });
                                  setValue(
                                    "patientLabel",
                                    `${patient.name} (${patient.patientNumber})`,
                                  );
                                  setValue("appointmentId", "");
                                  setShowPatientResults(false);
                                  setPatientQuery("");
                                }}
                              >
                                <span className="block text-gray-900 dark:text-white">
                                  {patient.name}
                                </span>
                                <span className="block text-[0.6875rem] text-gray-500">
                                  {patient.patientNumber} · {patient.phone}
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </>
                  )}
                  {errors.patientId?.message && (
                    <p className="mt-1 text-xs text-red-500">{errors.patientId.message}</p>
                  )}
                </div>

                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Appointment / Encounter
                  </Label>
                  <Controller
                    control={control}
                    name="appointmentId"
                    render={({ field }) => (
                      <Select
                        value={field.value || "none"}
                        onValueChange={(value) =>
                          field.onChange(value === "none" ? "" : value)
                        }
                        disabled={!selectedPatientId}
                      >
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue placeholder="None" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          {appointmentOptions.map((option) => (
                            <SelectItem key={option.id} value={option.id}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>

                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Policy *
                  </Label>
                  <Controller
                    control={control}
                    name="policyId"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue placeholder="Select policy" />
                        </SelectTrigger>
                        <SelectContent>
                          {activePolicies.map((item) => (
                            <SelectItem key={item.id} value={item.id}>
                              {item.insurerName} · {item.planName}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.policyId?.message && (
                    <p className="mt-1 text-xs text-red-500">{errors.policyId.message}</p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className={isPmjayForm ? "opacity-50" : undefined}>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      TPA{isPmjayForm ? " (n/a for PM-JAY)" : ""}
                    </Label>
                    <Controller
                      control={control}
                      name="tpaId"
                      render={({ field }) => (
                        <Select
                          value={field.value || "none"}
                          onValueChange={(value) =>
                            field.onChange(value === "none" ? "" : value)
                          }
                          disabled={isPmjayForm}
                        >
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue placeholder="None" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">None</SelectItem>
                            {activeTpas.map((item) => (
                              <SelectItem key={item.id} value={item.id}>
                                {item.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Claim Type *
                    </Label>
                    <Controller
                      control={control}
                      name="claimTypeId"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue placeholder="Select" />
                          </SelectTrigger>
                          <SelectContent>
                            {activeClaimTypes.map((item) => (
                              <SelectItem key={item.id} value={item.id}>
                                {item.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                    {errors.claimTypeId?.message && (
                      <p className="mt-1 text-xs text-red-500">{errors.claimTypeId.message}</p>
                    )}
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                    onClick={() => setShowPmjaySearch((value) => !value)}
                  >
                    {showPmjaySearch ? "Hide" : "Check PM-JAY Eligibility (Ayushman Bharat)"}
                  </button>
                  {showPmjaySearch && (
                    <div className="mt-2 p-3 rounded-md border border-gray-200 dark:border-zinc-800 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[0.6875rem] text-amber-600 dark:text-amber-400">
                          Simulation Mode — no live NHA/BIS connection
                        </span>
                      </div>
                      <div className="grid grid-cols-[140px_1fr] gap-2">
                        <Select
                          value={pmjaySearchType}
                          onValueChange={(value) => setPmjaySearchType(value as PmjayBisSearchType)}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="FAMILY_ID">Family ID</SelectItem>
                            <SelectItem value="AADHAAR">Aadhaar Number</SelectItem>
                            <SelectItem value="PMJAY_ID">PMJAY ID</SelectItem>
                          </SelectContent>
                        </Select>
                        <Input
                          className="h-8 text-xs"
                          placeholder={pmjaySearchPlaceholder(pmjaySearchType)}
                          value={pmjaySearchValue}
                          onChange={(event) => setPmjaySearchValue(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              void handlePmjaySearch();
                            }
                          }}
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        className="w-full h-8"
                        onClick={() => void handlePmjaySearch()}
                        disabled={pmjaySearching}
                      >
                        {pmjaySearching ? (
                          <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                        ) : (
                          <Search className="w-3.5 h-3.5 mr-1.5" />
                        )}
                        Search BIS
                      </Button>
                      {pmjayResult && (
                        <div className="space-y-2 pt-2 border-t border-gray-200 dark:border-zinc-800">
                          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                            <span
                              className={
                                pmjayResult.mode === "LIVE"
                                  ? "mr-2 rounded px-1.5 py-0.5 text-[0.625rem] font-medium bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
                                  : "mr-2 rounded px-1.5 py-0.5 text-[0.625rem] font-medium bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                              }
                            >
                              {pmjayResult.mode === "LIVE"
                                ? "Live – NHA"
                                : "Simulation – demo data"}
                            </span>
                            {pmjayResult.remarks}
                          </p>
                          {pmjayResult.beneficiaries.map((beneficiary) => (
                            <PmjayBeneficiaryCard
                              key={beneficiary.pmjayId}
                              beneficiary={beneficiary}
                              onUse={() => handleUsePmjayBeneficiary(beneficiary)}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {isPmjayForm && (
                  <div className="space-y-2">
                    {!pmjayBeneficiary ? (
                      <p className="text-xs text-red-500">
                        PM-JAY policy selected: search PM-JAY (BIS) above and select the beneficiary.
                      </p>
                    ) : (
                      <div className="rounded-md border border-gray-200 dark:border-zinc-800 p-2 text-xs">
                        <span style={{ fontWeight: 600 }}>{pmjayBeneficiary.beneficiaryName}</span>{" "}
                        · {displayRef(pmjayBeneficiary.pmjayId)} · {pmjayBeneficiary.gender}/{pmjayBeneficiary.age} · valid till{" "}
                        {pmjayBeneficiary.validTill}
                      </div>
                    )}
                    {pmjayBeneficiary?.cardStatus === "PENDING_EKYC" && (
                      <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                        Card is pending e-KYC. It can be linked, but cannot be verified until e-KYC is completed.
                      </div>
                    )}
                    {pmjayExpired && (
                      <div className="rounded-md border border-red-300 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-600">
                        This card's validity ended on {pmjayBeneficiary?.validTill}. It cannot be linked.
                      </div>
                    )}
                    {pmjayBeneficiary && !selectedPatientId && !reuseExistingSnapshot && (
                      <p className="text-xs text-gray-500">Select a patient to check the beneficiary match.</p>
                    )}
                    {pmjayMatchLoading && (
                      <p className="text-xs text-gray-500 flex items-center gap-1">
                        <Loader2 className="w-3 h-3 animate-spin" /> Checking patient match...
                      </p>
                    )}
                    {pmjayMatch?.status === "MATCHED" && (
                      <div className="rounded-md border border-green-300 bg-green-50 dark:bg-green-950/40 px-3 py-2 text-xs text-green-700 dark:text-green-400">
                        Matches registered patient ({pmjayMatch.patientName}).
                      </div>
                    )}
                    {pmjayMatch?.status === "MISMATCH" && (
                      <div className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-700 dark:text-amber-400 space-y-2">
                        <p style={{ fontWeight: 600 }}>
                          Beneficiary does not match registered patient ({pmjayMatch.patientName})
                        </p>
                        <ul className="list-disc pl-4">
                          {pmjayMatch.reasons.map((reason) => (
                            <li key={reason}>{reason}</li>
                          ))}
                        </ul>
                        <div>
                          <Label className="text-xs mb-1 block">Override reason * (min 5 characters)</Label>
                          <Textarea
                            value={overrideReason}
                            onChange={(event) => setOverrideReason(event.target.value)}
                            maxLength={500}
                            rows={2}
                            className="text-xs bg-white dark:bg-zinc-950"
                            placeholder="Why is this the correct beneficiary for the patient?"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Member / Card ID *
                    </Label>
                    <Input
                      {...register("memberId")}
                      className="h-9 text-sm"
                      placeholder={
                        isPmjayForm ? "Select a PM-JAY beneficiary above" : "e.g. MEM-00123456"
                      }
                      readOnly={isPmjayForm}
                    />
                    {errors.memberId?.message && (
                      <p className="mt-1 text-xs text-red-500">{errors.memberId.message}</p>
                    )}
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Card Reference
                    </Label>
                    <Input
                      {...register("cardReference")}
                      className="h-9 text-sm"
                      placeholder="Scan/photo reference"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Verification Status
                    </Label>
                    <Controller
                      control={control}
                      name="verificationStatus"
                      render={({ field }) => (
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                          disabled={isPmjayForm}
                        >
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {VERIFICATION_STATUSES.map((value) => (
                              <SelectItem key={value} value={value}>
                                {VERIFICATION_LABELS[value]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Status
                    </Label>
                    <Controller
                      control={control}
                      name="status"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger className="h-9 text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Active">Active</SelectItem>
                            <SelectItem value="Inactive">Inactive</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
                <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={
                    saving ||
                    (isPmjayForm &&
                      (!pmjayBeneficiary ||
                        pmjayExpired ||
                        pmjayMatchLoading ||
                        pmjayMismatchBlocked))
                  }
                  style={{ backgroundColor: "var(--brand-primary)" }}
                  className="text-white hover:opacity-90"
                >
                  {saving ? (
                    <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4 mr-1.5" />
                  )}
                  {editingRow ? "Update" : "Create"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {viewRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="fixed inset-0 bg-black/50" onClick={() => setViewRow(null)} />
          <div className="relative bg-white dark:bg-zinc-950 rounded-lg border border-gray-200 dark:border-zinc-800 w-full max-w-lg mx-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className={`m-5 mb-0 ${MODAL_HEADER_BAND_CLASS}`}>
              <div className="min-w-0">
                <h2 className="text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                  {viewRow.patientName}
                </h2>
                <span className="text-xs text-white/85">
                  {viewRow.patientNumber}
                </span>
              </div>
              <button
                type="button"
                aria-label="Close"
                className={MODAL_HEADER_CLOSE_CLASS}
                onClick={() => setViewRow(null)}
              >
                <X />
              </button>
            </div>
            <div className="px-6 py-4 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                {[
                  { label: "Branch", value: viewRow.branchName },
                  { label: "Insurer", value: viewRow.insurerName },
                  { label: "Policy", value: viewRow.policyPlanName },
                  { label: "Policy Number", value: viewRow.policyNumberSnapshot },
                  { label: "TPA", value: viewRow.tpaName },
                  { label: "Claim Type", value: viewRow.claimTypeName },
                  { label: "Member/Card ID", value: viewRow.memberId },
                  { label: "Card Reference", value: viewRow.cardReference },
                  {
                    label: "Verification",
                    value: VERIFICATION_LABELS[viewRow.verificationStatus],
                  },
                  { label: "Status", value: viewRow.status },
                ].map((item) => (
                  <div key={item.label}>
                    <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
                      {item.label}
                    </span>
                    <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
              {viewRow.isPmjay && (
                <PmjayLinkStatusPanel
                  row={viewRow}
                  canManage={canManage}
                  onUpdated={async (item) => {
                    setViewRow(mapRow(item));
                    await loadRows();
                  }}
                />
              )}
              {viewRow.verificationRemarks && (
                <div>
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
                    Eligibility Check Result
                  </span>
                  <p className="text-sm text-gray-700 dark:text-zinc-300">
                    {viewRow.verificationRemarks}
                  </p>
                  {viewRow.verifiedAt && (
                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500 mt-1">
                      Checked {new Date(viewRow.verifiedAt).toLocaleString()}
                    </p>
                  )}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              {canManage && (
                <Button
                  variant="outline"
                  disabled={
                    viewRow.isPmjay &&
                    (!viewRow.consentGiven ||
                      (kycRequired(viewRow) && viewRow.kycStatus !== "VERIFIED"))
                  }
                  title={
                    viewRow.isPmjay && !viewRow.consentGiven
                      ? "Record the patient's consent first"
                      : viewRow.isPmjay &&
                        kycRequired(viewRow) &&
                        viewRow.kycStatus !== "VERIFIED"
                        ? "Complete e-KYC first (card is pending e-KYC)"
                        : undefined
                  }
                  onClick={() => void handleVerify(viewRow)}
                >
                  <ShieldCheck className="w-4 h-4 mr-1.5" />
                  Verify
                </Button>
              )}
              {canManage &&
                !viewRow.isPmjay &&
                viewRow.insurerIntegrationStatus === "MOCK_INTEGRATION" && (
                  <Button
                    variant="outline"
                    onClick={() => void handleAutoVerify(viewRow)}
                  >
                    <Zap className="w-4 h-4 mr-1.5" />
                    Auto-Verify
                  </Button>
                )}
              {canManage && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setViewRow(null);
                    openEdit(viewRow);
                  }}
                >
                  <Edit className="w-4 h-4 mr-1.5" />
                  Edit
                </Button>
              )}
              <Button variant="outline" onClick={() => setViewRow(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
