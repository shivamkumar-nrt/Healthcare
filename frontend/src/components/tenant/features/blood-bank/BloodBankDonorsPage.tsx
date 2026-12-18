"use client";

import { useMemo, useState } from "react";
import {
  Edit,
  Eye,
  MoreHorizontal,
  Plus,
  Power,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import {
  bloodBankDonorsService,
  type BloodBankDonor,
} from "@/services/blood-bank-donors.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { BLOOD_GROUPS, formatDate, humanizeStatus } from "./blood-bank.helpers";
import { useBloodBankList } from "./use-blood-bank-list";
import {
  BloodBankDateRangeFilter,
  type DateRangeValue,
} from "./BloodBankDateRangeFilter";

const ELIGIBILITY_STATUSES = [
  "ELIGIBLE",
  "TEMPORARILY_DEFERRED",
  "PERMANENTLY_DEFERRED",
  "PENDING_REVIEW",
] as const;
const EMPTY_RANGE: DateRangeValue = { from: "", to: "" };
const ALL = "all";

export function BloodBankDonorsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const can = useBloodBankCan();
  const canCreate = can("tenant:blood_bank.donor:create");
  const canUpdate = can("tenant:blood_bank.donor:update");
  const canDelete = can("tenant:blood_bank.donor:delete");

  const [bloodGroup, setBloodGroup] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [eligibility, setEligibility] = useState(ALL);
  const [nextEligible, setNextEligible] = useState(EMPTY_RANGE);
  const [lastDonation, setLastDonation] = useState(EMPTY_RANGE);
  const [pendingDelete, setPendingDelete] = useState<BloodBankDonor | null>(null);
  const [pendingToggle, setPendingToggle] = useState<BloodBankDonor | null>(null);
  const [busy, setBusy] = useState(false);

  const list = useBloodBankList<BloodBankDonor>({
    fetcher: bloodBankDonorsService.list,
    defaultSort: "createdAt:DESC",
    errorMessage: "Failed to load donors",
    filters: { bloodGroup, status, eligibilityStatus: eligibility },
    ranges: { nextEligibleDate: nextEligible, lastDonationDate: lastDonation },
  });

  const resetFilters = () => {
    setBloodGroup(ALL);
    setStatus(ALL);
    setEligibility(ALL);
    setNextEligible(EMPTY_RANGE);
    setLastDonation(EMPTY_RANGE);
    list.resetCriteria();
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setBusy(true);
    try {
      await bloodBankDonorsService.remove(pendingDelete.id);
      toast.success(`Donor ${pendingDelete.donorNumber} deleted`);
      setPendingDelete(null);
      await list.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete donor");
      setPendingDelete(null);
    } finally {
      setBusy(false);
    }
  };

  const confirmToggle = async () => {
    if (!pendingToggle) return;
    const next = pendingToggle.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
    setBusy(true);
    try {
      await bloodBankDonorsService.setStatus(pendingToggle.id, next);
      toast.success(
        `Donor ${pendingToggle.donorNumber} ${next === "ACTIVE" ? "activated" : "deactivated"}`,
      );
      setPendingToggle(null);
      await list.reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update donor");
      setPendingToggle(null);
    } finally {
      setBusy(false);
    }
  };

  const columns = useMemo<ColumnDef<BloodBankDonor>[]>(
    () => [
      {
        accessorKey: "donorNumber",
        header: "Donor No.",
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => navigateTo(`/blood-bank/donors/${row.original.id}`)}
            className="text-sm text-gray-900 dark:text-white hover:underline"
            style={{ fontWeight: 600 }}
          >
            {row.original.donorNumber}
          </button>
        ),
      },
      {
        accessorKey: "fullName",
        header: "Name",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.fullName}
          </span>
        ),
      },
      {
        accessorKey: "bloodGroup",
        header: "Blood Group",
        cell: ({ row }) => <BloodGroupBadge group={row.original.bloodGroup} />,
      },
      {
        id: "eligibilityStatus",
        header: "Eligibility",
        enableSorting: false,
        cell: ({ row }) => (
          <BloodBankStatusBadge status={row.original.eligibilityStatus} />
        ),
      },
      {
        accessorKey: "lastDonationDate",
        header: "Last Donation",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {formatDate(row.original.lastDonationDate)}
          </span>
        ),
      },
      {
        accessorKey: "nextEligibleDate",
        header: "Next Eligible",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {formatDate(row.original.nextEligibleDate)}
          </span>
        ),
      },
      {
        accessorKey: "totalDonations",
        header: "Donations",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.totalDonations}
          </span>
        ),
      },
      {
        id: "status",
        header: "Status",
        enableSorting: false,
        cell: ({ row }) => <BloodBankStatusBadge status={row.original.status} />,
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row }) => (
          <DonorRowMenu
            donor={row.original}
            canUpdate={canUpdate}
            canDelete={canDelete}
            onView={() => navigateTo(`/blood-bank/donors/${row.original.id}`)}
            onEdit={() => navigateTo(`/blood-bank/donors/${row.original.id}/edit`)}
            onToggle={() => setPendingToggle(row.original)}
            onDelete={() => setPendingDelete(row.original)}
          />
        ),
      },
    ],
    [canDelete, canUpdate, navigateTo],
  );

  return (
    <>
      <PageHeader
        title="Donors"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Donors" },
        ]}
        actions={
          canCreate
            ? [
                {
                  label: "Add donor",
                  icon: Plus,
                  onClick: () => navigateTo("/blood-bank/donors/add"),
                  variant: "primary" as const,
                },
              ]
            : []
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={() => void list.reload()}
        isReloading={list.loading}
        reloadTooltip="Refresh donors"
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col gap-3">
              <div className="flex flex-col md:flex-row gap-3">
                <div className="flex-1 relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <Input
                    aria-label="Search donors"
                    placeholder="Search by donor number, name or contact..."
                    value={list.search}
                    onChange={(event) => list.setSearch(event.target.value)}
                    className="pl-9 h-9 text-sm"
                  />
                </div>
                <Select value={bloodGroup} onValueChange={setBloodGroup}>
                  <SelectTrigger className="h-9 text-sm w-full md:w-[150px]">
                    <SelectValue placeholder="Blood group" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All blood groups</SelectItem>
                    {BLOOD_GROUPS.map((group) => (
                      <SelectItem key={group} value={group}>
                        {group}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger className="h-9 text-sm w-full md:w-[140px]">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All status</SelectItem>
                    <SelectItem value="ACTIVE">Active</SelectItem>
                    <SelectItem value="INACTIVE">Inactive</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={eligibility} onValueChange={setEligibility}>
                  <SelectTrigger className="h-9 text-sm w-full md:w-[190px]">
                    <SelectValue placeholder="Eligibility" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All eligibility</SelectItem>
                    {ELIGIBILITY_STATUSES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {humanizeStatus(value)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col md:flex-row md:items-end gap-3">
                <BloodBankDateRangeFilter
                  label="Next eligible date"
                  value={nextEligible}
                  onChange={setNextEligible}
                />
                <BloodBankDateRangeFilter
                  label="Last donation"
                  value={lastDonation}
                  onChange={setLastDonation}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 md:ml-auto"
                  onClick={resetFilters}
                >
                  <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Reset
                </Button>
              </div>
            </div>
          </Card>
        }
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        <DataTable
          columns={columns}
          data={list.rows}
          loading={list.loading}
          manualPagination
          manualSorting
          pageIndex={list.page - 1}
          pageSize={list.pageSize}
          pageCount={list.totalPages}
          totalRows={list.totalRows}
          onPageChange={(index) => list.setPage(index + 1)}
          onPageSizeChange={list.setPageSize}
          onSortingChange={list.setSorting}
          emptyState={
            <BloodBankEmptyState
              title="No donors found"
              description="Try different filters, or register a new donor."
            />
          }
          mobileCard={(donor) => (
            <div
              className="rounded-lg border border-gray-200 dark:border-zinc-800 p-3 space-y-2"
              onClick={() => navigateTo(`/blood-bank/donors/${donor.id}`)}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {donor.fullName}
                  </div>
                  <div className="text-xs text-gray-500 dark:text-zinc-400">
                    {donor.donorNumber}
                  </div>
                </div>
                <BloodGroupBadge group={donor.bloodGroup} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <BloodBankStatusBadge status={donor.eligibilityStatus} />
                <BloodBankStatusBadge status={donor.status} />
              </div>
              <div className="text-xs text-gray-500 dark:text-zinc-400">
                Last donation {formatDate(donor.lastDonationDate)} · Next eligible{" "}
                {formatDate(donor.nextEligibleDate)} · {donor.totalDonations} donations
              </div>
            </div>
          )}
        />
      </div>

      <AlertDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && !busy && setPendingDelete(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete donor?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete
                ? `${pendingDelete.donorNumber} · ${pendingDelete.fullName} will be removed. Donors with collections cannot be deleted.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                void confirmDelete();
              }}
              className="bg-red-600 hover:bg-red-700"
            >
              {busy ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingToggle !== null}
        onOpenChange={(open) => !open && !busy && setPendingToggle(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingToggle?.status === "ACTIVE" ? "Deactivate" : "Activate"} donor?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingToggle?.status === "ACTIVE"
                ? "An inactive donor cannot be collected from until reactivated."
                : "The donor will be available for screening and collection again."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={(event) => {
                event.preventDefault();
                void confirmToggle();
              }}
            >
              {busy ? "Saving..." : "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function DonorRowMenu({
  donor,
  canUpdate,
  canDelete,
  onView,
  onEdit,
  onToggle,
  onDelete,
}: {
  donor: BloodBankDonor;
  canUpdate: boolean;
  canDelete: boolean;
  onView: () => void;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0"
          aria-label={`Actions for ${donor.donorNumber}`}
        >
          <MoreHorizontal className="w-4 h-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem onClick={onView}>
          <Eye className="w-3.5 h-3.5 mr-2" /> View
        </DropdownMenuItem>
        {canUpdate ? (
          <>
            <DropdownMenuItem onClick={onEdit}>
              <Edit className="w-3.5 h-3.5 mr-2" /> Edit
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onToggle}>
              <Power className="w-3.5 h-3.5 mr-2" />
              {donor.status === "ACTIVE" ? "Deactivate" : "Activate"}
            </DropdownMenuItem>
          </>
        ) : null}
        {canDelete ? (
          <DropdownMenuItem
            onClick={onDelete}
            className="text-red-600 focus:text-red-600"
          >
            <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
