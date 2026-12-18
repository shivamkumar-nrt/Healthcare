"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { useState, useMemo, useEffect } from "react";
import {
  Search,
  UserPlus,
  MoreHorizontal,
  Eye,
  Edit,
  LogOut,
  ArrowRightLeft,
  AlertTriangle,
  Droplets,
  BedDouble,
  CheckCircle,
  Ban,
  Clock,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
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
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { ColumnDef, Table } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { EditAdmissionDialog } from "./EditAdmissionDialog";
import {
  TransferBedDialog,
  transferTargetFromAdmission,
  type TransferTarget,
} from "./beds/TransferBedDialog";
import {
  DischargeAdmissionDialog,
  dischargeTargetFromAdmission,
  type DischargeTarget,
} from "./beds/DischargeAdmissionDialog";
import {
  ipdAdmissionsService,
  calculateAdmissionStayDays,
  type AdmissionResponseDto,
} from "@/services/ipd-admissions.service";

/** The mock row shape the table was built on, plus the real IPD number and MLC flag. */
/** What the list's table works with: the admission, shaped for display. */
interface IPDAdmission {
  id: string;
  patientId: string;
  patientName: string;
  age: number;
  gender: string;
  uhid: string;
  phone: string;
  department: string;
  admittingDoctor: string;
  ward: string;
  bedNumber: string;
  admissionType: "Emergency" | "Planned" | "Referral";
  admittedOn: string;
  dischargedOn: string | null;
  durationDays: number;
  status: "Active" | "Discharged" | "Transferred" | "LAMA" | "Expired";
  provisionalDiagnosis: string;
}

type AdmissionRow = IPDAdmission & { admissionNumber: string; isMlc: boolean };

function MlcBadge() {
  return (
    <Badge
      variant="outline"
      className="text-[0.5625rem] px-1 py-0 border-red-200 dark:border-red-800 text-red-600 dark:text-red-400"
    >
      MLC
    </Badge>
  );
}

function toAdmissionRow(a: AdmissionResponseDto): AdmissionRow {
  return {
    ...a,
    age: a.patientAge ?? 0,
    gender: a.patientGender ?? "—",
    uhid: a.patientUhid ?? "—",
    admittingDoctor: a.doctorName,
    durationDays: calculateAdmissionStayDays(a.admittedOn, a.dischargedOn),
    department: a.departmentName ?? "",
    phone: a.patientPhone ?? "",
  } as unknown as AdmissionRow;
}

export function AdmissionsListPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } = useTenantDashboardContext();
  const { openPatientDetail } = usePatientDetailModal();

  const { permissionSlugs, permissionsLoading } = useAuth();
  const canAdmit =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:ipd.admission:create");
  const canEditAdmission =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:ipd.admission:update");
  const canTransfer =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:ipd.admission:transfer");
  const canDischarge =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:ipd.admission:discharge");
  const [editingAdmission, setEditingAdmission] = useState<AdmissionResponseDto | null>(null);
  const [transferTarget, setTransferTarget] = useState<TransferTarget | null>(null);
  const [dischargeTarget, setDischargeTarget] = useState<DischargeTarget | null>(null);

  const [admissions, setAdmissions] = useState<AdmissionResponseDto[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [wardFilter, setWardFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [table, setTable] = useState<Table<IPDAdmission> | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setIsLoading(true);
        // The branch also travels on every request; naming it here makes the
        // list reload, and never show another branch's rows, when it changes.
        const data = await ipdAdmissionsService.listAdmissions(
          activeBranch?.id ? { branchId: activeBranch.id } : {},
        );
        if (!cancelled) setAdmissions(data);
      } catch (error) {
        console.error("Failed to load admissions", error);
        if (!cancelled) setAdmissions([]);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeBranch?.id]);

  // A ward filter picked in one branch means nothing in another.
  useEffect(() => {
    setWardFilter("all");
  }, [activeBranch?.id]);

  const admissionsData = useMemo(() => admissions.map(toAdmissionRow), [admissions]);
  const wardNames = useMemo(
    () => [...new Set(admissions.map((a) => a.ward).filter(Boolean))].sort(),
    [admissions],
  );
  const replaceAdmission = (updated: AdmissionResponseDto) =>
    setAdmissions((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));

  const filteredData = useMemo(() => {
    return admissionsData.filter((a) => {
      const matchesSearch =
        !searchQuery ||
        a.patientName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        a.admissionNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
        a.uhid.toLowerCase().includes(searchQuery.toLowerCase()) ||
        a.admittingDoctor.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesStatus = statusFilter === "all" || a.status === statusFilter;
      const matchesWard = wardFilter === "all" || a.ward === wardFilter;
      const matchesType = typeFilter === "all" || a.admissionType === typeFilter;
      return matchesSearch && matchesStatus && matchesWard && matchesType;
    });
  }, [admissionsData, searchQuery, statusFilter, wardFilter, typeFilter]);

  const activeCount = admissionsData.filter((a) => a.status === "Active").length;
  const dischargedCount = admissionsData.filter((a) => a.status === "Discharged").length;

  const columns: ColumnDef<IPDAdmission, any>[] = useMemo(
    () => [
      {
        accessorKey: "patientName",
        header: "Patient",
        cell: ({ row }) => {
          const a = row.original;
          const initials = a.patientName.split(" ").map((n) => n[0]).join("").slice(0, 2);
          return (
            <div className="flex items-center gap-2.5">
              <Avatar className="h-8 w-8 shrink-0">
                <AvatarFallback
                  className="text-white text-[0.625rem]"
                  style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}
                >
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <div
                  className="text-sm text-gray-900 dark:text-white whitespace-nowrap hover:text-[var(--brand-primary)] hover:underline cursor-pointer"
                  style={{ fontWeight: 500 }}
                  onClick={(e) => { e.stopPropagation(); openPatientDetail(a.patientId, a.patientName); }}
                >
                  {a.patientName}
                </div>
                <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-zinc-400 whitespace-nowrap">
                  {a.uhid}
                  {(a as AdmissionRow).isMlc && <MlcBadge />}
                </div>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "age",
        header: "Age / Gender",
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <span className="text-sm text-gray-700 dark:text-zinc-300">{row.original.age}y</span>
            <span className="text-sm text-gray-400 dark:text-zinc-500 mx-1">/</span>
            <span className="text-sm text-gray-500 dark:text-zinc-400">{row.original.gender.charAt(0)}</span>
          </div>
        ),
      },
      {
        accessorKey: "admittingDoctor",
        header: "Doctor",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap">{row.original.admittingDoctor}</span>
        ),
      },
      {
        accessorKey: "ward",
        header: "Ward / Bed",
        cell: ({ row }) => (
          <div className="whitespace-nowrap">
            <span className="text-sm text-gray-700 dark:text-zinc-300">{row.original.ward}</span>
            <span className="text-sm text-gray-400 dark:text-zinc-500 mx-1">/</span>
            <span className="text-sm text-gray-500 dark:text-zinc-400">{row.original.bedNumber}</span>
          </div>
        ),
      },
      {
        accessorKey: "admittedOn",
        header: "Admitted On",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap">
            {new Date(row.original.admittedOn).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
          </span>
        ),
      },
      {
        accessorKey: "durationDays",
        header: "Stay",
        cell: ({ row }) => (
          <span className="text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap">{row.original.durationDays}d</span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const s = row.original.status;
          return (
            <Badge
              variant="outline"
              className={`text-[0.625rem] px-1.5 py-0 whitespace-nowrap ${
                s === "Active"
                  ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800"
                  : s === "Discharged"
                  ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800"
                  : s === "Transferred"
                  ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-200 dark:border-purple-800"
                  : "bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800"
              }`}
            >
              {s === "Active" ? <CheckCircle className="w-3 h-3 mr-0.5" /> : s === "Discharged" ? <LogOut className="w-3 h-3 mr-0.5" /> : <Ban className="w-3 h-3 mr-0.5" />}
              {s}
            </Badge>
          );
        },
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const a = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-gray-400 dark:text-zinc-500"
                  onClick={(e) => e.stopPropagation()}
                >
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
                <DropdownMenuItem
                  className="text-sm text-gray-700 dark:text-zinc-300"
                  onClick={(e) => {
                    e.stopPropagation();
                    navigateTo(`/ipd/admissions/${a.id}`);
                  }}
                >
                  <Eye className="w-4 h-4 mr-2" />
                  View Details
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="text-sm text-gray-700 dark:text-zinc-300"
                  onClick={(e) => {
                    e.stopPropagation();
                    openPatientDetail(a.patientId, a.patientName);
                  }}
                >
                  <User className="w-4 h-4 mr-2" />
                  View Patient
                </DropdownMenuItem>
                {a.status === "Active" && canEditAdmission && (
                  <DropdownMenuItem
                    className="text-sm text-gray-700 dark:text-zinc-300"
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditingAdmission(admissions.find((x) => x.id === a.id) ?? null);
                    }}
                  >
                    <Edit className="w-4 h-4 mr-2" />
                    Edit Admission
                  </DropdownMenuItem>
                )}
                {a.status === "Active" && canTransfer && (
                  <DropdownMenuItem
                    className="text-sm text-gray-700 dark:text-zinc-300"
                    onClick={(e) => {
                      e.stopPropagation();
                      const admission = admissions.find((x) => x.id === a.id);
                      if (admission) setTransferTarget(transferTargetFromAdmission(admission));
                    }}
                  >
                    <ArrowRightLeft className="w-4 h-4 mr-2" />
                    Transfer Bed
                  </DropdownMenuItem>
                )}
                {a.status === "Active" && canDischarge && (
                  <DropdownMenuItem
                    className="text-sm text-gray-700 dark:text-zinc-300"
                    onClick={(e) => {
                      e.stopPropagation();
                      const admission = admissions.find((x) => x.id === a.id);
                      if (admission) setDischargeTarget(dischargeTargetFromAdmission(admission));
                    }}
                  >
                    <LogOut className="w-4 h-4 mr-2" />
                    Discharge
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [navigateTo, openPatientDetail, canEditAdmission, canTransfer, canDischarge, admissions]
  );

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1 relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by patient, UHID, doctor..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>

        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="All Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="Active">Active ({activeCount})</SelectItem>
            <SelectItem value="Discharged">Discharged ({dischargedCount})</SelectItem>
            <SelectItem value="Transferred">Transferred</SelectItem>
            <SelectItem value="LAMA">LAMA</SelectItem>
            <SelectItem value="Expired">Expired</SelectItem>
          </SelectContent>
        </Select>

        <Select value={wardFilter} onValueChange={setWardFilter}>
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="All Wards" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Wards</SelectItem>
            {wardNames.map((ward) => (
              <SelectItem key={ward} value={ward}>
                {ward}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="All Types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            <SelectItem value="Emergency">Emergency</SelectItem>
            <SelectItem value="Planned">Planned</SelectItem>
            <SelectItem value="Referral">Referral</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  return (
    <>
      <PageHeader
        title="Admissions"
        breadcrumbs={[
          { label: "IPD", onClick: () => navigateTo("/ipd/dashboard") },
          { label: "Admissions" },
        ]}
        actions={[
          ...(canAdmit
            ? [
                {
                  label: "New Admission",
                  icon: UserPlus,
                  onClick: () => navigateTo("/ipd/admissions/new"),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        description={`${filteredData.length} admission${filteredData.length !== 1 ? "s" : ""} found`}
      />

      <div className="p-4">
        <DataTable
          columns={columns}
          data={filteredData}
          loading={isLoading}
          loadingText="Loading admissions..."
          onTableReady={setTable}
          onRowClick={(row) => navigateTo(`/ipd/admissions/${row.id}`)}
          getRowId={(row) => row.id}
          mobileCard={(adm) => {
            const initials = adm.patientName.split(" ").map((n) => n[0]).join("").slice(0, 2);
            return (
              <div className="p-3 border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <Avatar className="h-9 w-9">
                      <AvatarFallback
                        className="text-white text-[0.625rem]"
                        style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}
                      >
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <div className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                        {adm.patientName}
                      </div>
                      <div className="text-xs text-gray-500 dark:text-zinc-400">
                        {adm.uhid} &middot; {adm.age}y / {adm.gender.charAt(0)}
                      </div>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className={`text-[0.5625rem] px-1.5 py-0 ${
                      adm.status === "Active"
                        ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800"
                        : adm.status === "Discharged"
                        ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800"
                        : "bg-gray-500/10 text-gray-500 border-gray-200 dark:border-zinc-700"
                    }`}
                  >
                    {adm.status}
                  </Badge>
                </div>
                <div className="mt-2 flex items-center gap-3 text-xs text-gray-500 dark:text-zinc-400">
                  <span className="flex items-center gap-1">
                    <BedDouble className="w-3 h-3" />
                    {adm.ward} / {adm.bedNumber}
                  </span>
                  <span>&middot;</span>
                  <span>{adm.durationDays}d</span>
                  <span>&middot;</span>
                  <Badge
                    variant="outline"
                    className={`text-[0.5625rem] px-1 py-0 ${
                      adm.admissionType === "Emergency"
                        ? "border-red-200 dark:border-red-800 text-red-600 dark:text-red-400"
                        : "border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400"
                    }`}
                  >
                    {adm.admissionType}
                  </Badge>
                  {(adm as AdmissionRow).isMlc && <MlcBadge />}
                </div>
              </div>
            );
          }}
        />
      </div>
      <EditAdmissionDialog
        admission={editingAdmission}
        onClose={() => setEditingAdmission(null)}
        onSaved={(updated) => {
          replaceAdmission(updated);
          setEditingAdmission(null);
        }}
      />
      <TransferBedDialog
        target={transferTarget}
        onClose={() => setTransferTarget(null)}
        onTransferred={(updated) => {
          replaceAdmission(updated);
          setTransferTarget(null);
        }}
      />
      <DischargeAdmissionDialog
        target={dischargeTarget}
        onClose={() => setDischargeTarget(null)}
        onDischarged={(updated) => {
          replaceAdmission(updated);
          setDischargeTarget(null);
        }}
      />
    </>
  );
}





