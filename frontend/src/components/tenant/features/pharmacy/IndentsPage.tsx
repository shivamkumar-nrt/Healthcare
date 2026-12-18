"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  createIndentColumns,
  IndentDetailPanel,
  IndentEmptyState,
  IndentMobileCard,
  IssueIndentPanel,
  outstandingQty,
} from "@/components/tenant/features/pharmacy/pharmacy-indent-ui";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
  PharmacyDepartmentStore,
  PharmacyIndent,
  PharmacyIndentStatus,
} from "@/services/pharmacy.service";
import { toast } from "sonner";

export function IndentsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canIssue =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.dispensing:issue");

  const [indents, setIndents] = useState<PharmacyIndent[]>([]);
  const [stores, setStores] = useState<PharmacyDepartmentStore[]>([]);
  const [statusFilter, setStatusFilter] = useState<PharmacyIndentStatus | "all">(
    "all",
  );
  const [storeFilter, setStoreFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [issuingIndent, setIssuingIndent] = useState<PharmacyIndent | null>(
    null,
  );
  const [isIssuing, setIsIssuing] = useState(false);

  const loadIndents = useCallback(async () => {
    setIsLoading(true);
    try {
      setIndents(
        await pharmacyService.listIndents({
          status: statusFilter === "all" ? undefined : statusFilter,
          departmentStoreId: storeFilter === "all" ? undefined : storeFilter,
          branchId: activeBranch?.id,
          limit: 200,
        }),
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load indents",
      );
      setIndents([]);
    } finally {
      setIsLoading(false);
    }
  }, [activeBranch?.id, statusFilter, storeFilter]);

  useEffect(() => {
    void loadIndents();
  }, [loadIndents]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await pharmacyService.listDepartmentStores();
        if (active) setStores(response);
      } catch {
        // The filter simply stays on "all" — a store list that cannot be read
        // is no reason to withhold the indents themselves.
        if (active) setStores([]);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  /**
   * Searched in the browser rather than the server: the list is capped at 200
   * rows and the endpoint takes no search parameter, so filtering here is
   * honest about what it covers rather than pretending to search everything.
   */
  const visibleIndents = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return indents;
    return indents.filter(
      (indent) =>
        indent.code.toLowerCase().includes(term) ||
        (indent.purpose ?? "").toLowerCase().includes(term) ||
        (indent.departmentStore?.name ?? "").toLowerCase().includes(term) ||
        indent.items.some((item) =>
          item.medicineName.toLowerCase().includes(term),
        ),
    );
  }, [indents, searchQuery]);

  const awaitingIssue = useMemo(
    () =>
      indents.filter(
        (indent) =>
          indent.status === "Submitted" ||
          indent.status === "Approved" ||
          indent.status === "Partially Issued",
      ).length,
    [indents],
  );

  /**
   * An indent can be issued against while anything is still outstanding and it
   * has not been cancelled. Draft is excluded deliberately: a draft has not
   * been submitted, so issuing against it would skip the request itself.
   */
  const canIssueAgainst = (indent: PharmacyIndent) =>
    indent.status !== "Draft" &&
    indent.status !== "Cancelled" &&
    indent.items.some((item) => outstandingQty(item) > 0);

  const handleIssue = async (payload: {
    notes?: string;
    items: Array<{ indentItemId: string; qty: number }>;
  }) => {
    if (!issuingIndent) return;

    setIsIssuing(true);
    try {
      const updated = await pharmacyService.issueIndent(
        issuingIndent.id,
        payload,
      );
      const issuedUnits = payload.items.reduce(
        (sum, line) => sum + line.qty,
        0,
      );
      toast.success(
        `${issuedUnits} unit${issuedUnits === 1 ? "" : "s"} issued against ${
          updated.code
        } — now ${updated.status.toLowerCase()}`,
      );
      setIssuingIndent(null);
      await loadIndents();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to issue against this indent",
      );
    } finally {
      setIsIssuing(false);
    }
  };

  const handleCancel = async (indent: PharmacyIndent) => {
    const reason = window.prompt(
      `Why is ${indent.code} being cancelled? The reason is stored on the record.`,
    );
    if (reason === null) return;
    if (!reason.trim()) {
      toast.error("A cancellation needs a reason");
      return;
    }

    try {
      await pharmacyService.cancelIndent(indent.id, { reason: reason.trim() });
      toast.success(`${indent.code} cancelled`);
      await loadIndents();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to cancel the indent",
      );
    }
  };

  const columns = useMemo(
    () =>
      createIndentColumns({
        expandedId,
        onToggle: (id) => setExpandedId((current) => (current === id ? null : id)),
      }),
    [expandedId],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by reference, purpose, store or medicine..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <Select
        value={statusFilter}
        onValueChange={(value) =>
          setStatusFilter(value as PharmacyIndentStatus | "all")
        }
      >
        <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
          <SelectValue placeholder="Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Statuses</SelectItem>
          <SelectItem value="Draft">Draft</SelectItem>
          <SelectItem value="Submitted">Submitted</SelectItem>
          <SelectItem value="Approved">Approved</SelectItem>
          <SelectItem value="Partially Issued">Partially Issued</SelectItem>
          <SelectItem value="Issued">Issued</SelectItem>
          <SelectItem value="Cancelled">Cancelled</SelectItem>
        </SelectContent>
      </Select>
      <Select value={storeFilter} onValueChange={setStoreFilter}>
        <SelectTrigger className="w-full md:w-[220px] h-9 text-sm">
          <SelectValue placeholder="Department store" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Stores</SelectItem>
          {stores.map((store) => (
            <SelectItem key={store.id} value={store.id}>
              {store.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Indents"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Indents" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Indents" value={indents.length} />
          <StatCard
            label="Awaiting issue"
            value={awaitingIssue}
            color={awaitingIssue > 0 ? "#f59e0b" : undefined}
          />
          <StatCard label="Department stores" value={stores.length} />
        </div>

        {!canIssue ? (
          <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              You can review indents but not issue against them &mdash; issuing
              needs the pharmacy dispensing permission.
            </p>
          </div>
        ) : null}

        <DataTable
          columns={columns}
          data={visibleIndents}
          loading={isLoading}
          mobileCard={(indent) => (
            <IndentMobileCard
              indent={indent}
              expanded={expandedId === indent.id}
              onToggle={() =>
                setExpandedId((current) =>
                  current === indent.id ? null : indent.id,
                )
              }
            />
          )}
          emptyState={
            <IndentEmptyState
              filtered={
                searchQuery.trim() !== "" ||
                statusFilter !== "all" ||
                storeFilter !== "all"
              }
            />
          }
        />

        {issuingIndent ? (
          <IssueIndentPanel
            indent={issuingIndent}
            onCancel={() => setIssuingIndent(null)}
            onSubmit={handleIssue}
            submitting={isIssuing}
          />
        ) : null}

        {expandedId
          ? (() => {
              const indent = visibleIndents.find(
                (candidate) => candidate.id === expandedId,
              );
              if (!indent) return null;
              return (
                <div className="space-y-3">
                  <IndentDetailPanel
                    indent={indent}
                    onClose={() => setExpandedId(null)}
                  />
                  {canIssue ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {canIssueAgainst(indent) ? (
                        <button
                          type="button"
                          onClick={() => setIssuingIndent(indent)}
                          className="h-8 px-3 text-xs rounded-md bg-[var(--brand-primary)] text-white hover:opacity-90 transition-opacity"
                        >
                          Issue against this indent
                        </button>
                      ) : null}
                      {indent.status !== "Cancelled" &&
                      indent.status !== "Issued" ? (
                        <button
                          type="button"
                          onClick={() => handleCancel(indent)}
                          className="h-8 px-3 text-xs rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors"
                        >
                          Cancel indent
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })()
          : null}
      </div>
    </>
  );
}

function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: string | number;
  color?: string;
}) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div
        className="text-lg text-gray-900 dark:text-white"
        style={{ fontWeight: 600, color }}
      >
        {value}
      </div>
      <div
        className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
        style={{ fontWeight: 500 }}
      >
        {label}
      </div>
    </div>
  );
}
