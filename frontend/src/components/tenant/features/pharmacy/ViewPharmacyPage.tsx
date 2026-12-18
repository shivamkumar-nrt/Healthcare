"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import {
  ArrowLeftRight,
  ArrowLeft,
  Building2,
  Calendar,
  Edit,
  Loader2,
  Mail,
  Package,
  Phone,
  Store,
  User,
  Warehouse,
} from "lucide-react";
import { type RowSelectionState } from "@tanstack/react-table";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { PharmacyTransferDialog } from "@/components/tenant/features/pharmacy/PharmacyTransferDialog";
import {
  createStockMovementColumns,
  StockMovementEmptyState,
  StockMovementMobileCard,
} from "@/components/tenant/features/pharmacy/pharmacy-stock-movement-ui";
import {
  pharmacyService,
  type PharmacyLocation,
  type PharmacyStockTransaction,
} from "@/services/pharmacy.service";

import { describeStockSource } from "./pharmacy-location.validation";
import { useStockSupplyMode } from "@/components/tenant/features/pharmacy/use-stock-supply-mode";
const emptyValue = "-";
const tabFirst =
  "flex-1 rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 px-4 py-2.5 shadow-none data-[state=active]:mb-[-1px] data-[state=active]:pb-[calc(0.625rem+1px)]";
const tabMid =
  "flex-1 rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 px-4 py-2.5 shadow-none -ml-[1px] data-[state=active]:mb-[-1px] data-[state=active]:pb-[calc(0.625rem+1px)]";

function formatDateTime(value: string | null | undefined) {
  if (!value) {
    return emptyValue;
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return emptyValue;
  }

  return parsed.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function statusBadge(pharmacy: PharmacyLocation) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge
        variant="outline"
        className="border-0 px-2.5 py-0.5 text-xs"
        style={{
          backgroundColor: pharmacy.isActive
            ? "rgba(16,185,129,0.12)"
            : "rgba(107,114,128,0.12)",
          color: pharmacy.isActive ? "#10b981" : "#6b7280",
          fontWeight: 600,
        }}
      >
        {pharmacy.isActive ? "Active" : "Inactive"}
      </Badge>
      {pharmacy.isDefault ? (
        <Badge
          variant="outline"
          className="border-0 px-2.5 py-0.5 text-xs"
          style={{
            backgroundColor: "color-mix(in srgb, var(--brand-primary) 12%, transparent)",
            color: "var(--brand-primary)",
            fontWeight: 600,
          }}
        >
          Default
        </Badge>
      ) : null}
    </div>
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
    <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-2 text-center dark:border-zinc-800 dark:bg-zinc-900">
      <div
        className="text-lg text-gray-900 dark:text-white"
        style={{ color, fontWeight: 600 }}
      >
        {value}
      </div>
      <div className="text-[0.625rem] font-medium uppercase tracking-wider text-gray-500 dark:text-zinc-400">
        {label}
      </div>
    </div>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="grid items-start gap-4 border-b border-gray-200 px-4 py-4 last:border-b-0 dark:border-zinc-800 md:grid-cols-[280px_1fr] md:gap-8 md:px-6 md:py-6">
      <div>
        <h3
          className="mb-1 text-sm text-gray-900 dark:text-white"
          style={{ fontWeight: 600 }}
        >
          {title}
        </h3>
        <p className="text-xs leading-relaxed text-gray-600 dark:text-zinc-400">
          {description}
        </p>
      </div>
      <div>{children}</div>
    </div>
  );
}

function Field({
  icon: Icon,
  label,
  value,
}: {
  icon?: ComponentType<{ className?: string }>;
  label: string;
  value: string | number | null | undefined;
}) {
  return (
    <div>
      <p className="mb-1 text-xs text-gray-500 dark:text-zinc-500">{label}</p>
      <div className="flex min-w-0 items-center gap-2">
        {Icon ? (
          <Icon className="h-4 w-4 shrink-0 text-gray-400 dark:text-zinc-500" />
        ) : null}
        <p className="break-words text-sm text-black [overflow-wrap:anywhere] dark:text-white">
          {value || emptyValue}
        </p>
      </div>
    </div>
  );
}

export function ViewPharmacyPage({ pharmacyId }: { pharmacyId: string }) {
  // Godown figures and actions show only in godown mode.
  const { mode: supplyMode } = useStockSupplyMode();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canStock =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:stock");
  const canMultiLocation =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy:multi-location");
  const [pharmacy, setPharmacy] = useState<PharmacyLocation | null>(null);
  const [stockTransactions, setStockTransactions] = useState<
    PharmacyStockTransaction[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [stockLoading, setStockLoading] = useState(false);
  const [activeTab, setActiveTab] = useState("overview");
  const [stockRowSelection, setStockRowSelection] =
    useState<RowSelectionState>({});
  const [isTransferDialogOpen, setIsTransferDialogOpen] = useState(false);

  const loadDetails = useCallback(async () => {
    try {
      setLoading(true);
      const [pharmacyResponse, transactionsResponse] = await Promise.all([
        pharmacyService.getPharmacyById(pharmacyId),
        pharmacyService.listStockTransactions({
          pharmacyId,
          page: 1,
          limit: 100,
          sortBy: "transactionDate:DESC",
        }),
      ]);
      setPharmacy(pharmacyResponse);
      setStockTransactions(transactionsResponse.data);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load pharmacy",
      );
      navigateTo("/pharmacy/pharmacies", { replace: true });
    } finally {
      setLoading(false);
    }
  }, [navigateTo, pharmacyId]);

  const reloadStock = useCallback(async () => {
    try {
      setStockLoading(true);
      const [pharmacyResponse, transactionsResponse] = await Promise.all([
        pharmacyService.getPharmacyById(pharmacyId),
        pharmacyService.listStockTransactions({
          pharmacyId,
          page: 1,
          limit: 100,
          sortBy: "transactionDate:DESC",
        }),
      ]);
      setPharmacy(pharmacyResponse);
      setStockTransactions(transactionsResponse.data);
      setStockRowSelection({});
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to refresh stock",
      );
    } finally {
      setStockLoading(false);
    }
  }, [pharmacyId]);

  useEffect(() => {
    void loadDetails();
  }, [loadDetails]);

  useEffect(() => {
    setStockRowSelection((current) => {
      const visibleTransactionIds = new Set(
        stockTransactions.map((transaction) => transaction.id),
      );
      const next = Object.fromEntries(
        Object.entries(current).filter(([transactionId]) =>
          visibleTransactionIds.has(transactionId),
        ),
      );
      return Object.keys(next).length === Object.keys(current).length
        ? current
        : next;
    });
  }, [stockTransactions]);

  const selectedStockTransactions = useMemo(() => {
    const transactionById = new Map(
      stockTransactions.map((transaction) => [transaction.id, transaction]),
    );
    return Object.keys(stockRowSelection)
      .map((transactionId) => transactionById.get(transactionId))
      .filter(Boolean) as PharmacyStockTransaction[];
  }, [stockTransactions, stockRowSelection]);

  const selectedTransferMedicines = useMemo(() => {
    const medicinesById = new Map<string, { id: string; name: string; code?: string }>();
    for (const transaction of selectedStockTransactions) {
      medicinesById.set(transaction.medicineId, {
        id: transaction.medicineId,
        name: transaction.medicineName,
      });
    }
    return Array.from(medicinesById.values());
  }, [selectedStockTransactions]);

  const stockColumns = useMemo(
    () => createStockMovementColumns({ canSelect: canStock }),
    [canStock],
  );

  if (loading || !pharmacy) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--brand-primary)]" />
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Pharmacy Details"
        breadcrumbs={[
          { label: "Pharmacy" },
          {
            label: "Pharmacies",
            onClick: () => navigateTo("/pharmacy/pharmacies"),
          },
          { label: pharmacy.name },
        ]}
        actions={[
          {
            label: "Back",
            icon: ArrowLeft,
            onClick: () => navigateTo("/pharmacy/pharmacies"),
            variant: "outline",
          },
          ...(canMultiLocation
            ? [
                {
                  label: "Edit Pharmacy",
                  icon: Edit,
                  onClick: () =>
                    navigateTo(`/pharmacy/pharmacies/${pharmacy.id}/edit`),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black">
          <div className="border-b border-gray-200 px-4 py-4 dark:border-zinc-800 md:px-6 md:py-6">
            <div className="flex flex-col gap-4 md:flex-row md:items-center">
              <Avatar className="h-20 w-20">
                <AvatarFallback
                  className="text-2xl text-white"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  {initials(pharmacy.name)}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="mb-2 flex flex-col gap-2 md:flex-row md:items-center md:gap-3">
                  <h2
                    className="text-xl text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {pharmacy.name}
                  </h2>
                  {statusBadge(pharmacy)}
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  {pharmacy.branchName || emptyValue} -{" "}
                  {describeStockSource(pharmacy) || emptyValue}
                </p>
                <p className="mt-1 text-xs text-gray-500 dark:text-zinc-500">
                  {pharmacy.code || emptyValue}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-3">
                <StatCard
                  label="Stock"
                  value={pharmacy.totalStockQty}
                  color="var(--brand-primary)"
                />
                <StatCard label="Items" value={pharmacy.stockItemCount} />
                <StatCard
                  label="Default"
                  value={pharmacy.isDefault ? "Yes" : "No"}
                  color={pharmacy.isDefault ? "#10b981" : undefined}
                />
              </div>
            </div>
          </div>

          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full gap-0">
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto border-b border-gray-200 dark:border-zinc-800">
              <TabsTrigger value="overview" className={tabFirst}>
                Overview
              </TabsTrigger>
              <TabsTrigger value="stock" className={tabMid}>
                Stock
              </TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="mt-0 p-0">
              <Section
                title="Location Mapping"
                description="Clinic branch, and how this pharmacy gets its stock."
              >
                <div className="grid gap-4 md:grid-cols-2">
                  <Field
                    icon={Building2}
                    label="Clinic / Branch"
                    value={pharmacy.branchName}
                  />
                  <Field
                    icon={Warehouse}
                    label="Stock Source"
                    value={describeStockSource(pharmacy)}
                  />
                  {pharmacy.stockMode === "fed" ? (
                    <Field
                      icon={Package}
                      label="Emergency Purchase"
                      value={pharmacy.allowDirectPurchase ? "Allowed" : "Not allowed"}
                    />
                  ) : null}
                  <Field icon={Store} label="Pharmacy ID" value={pharmacy.id} />
                  <Field icon={Package} label="Code" value={pharmacy.code} />
                </div>
              </Section>

              <Section
                title="Contact Details"
                description="Primary contact person and communication channels."
              >
                <div className="grid gap-4 md:grid-cols-3">
                  <Field
                    icon={User}
                    label="Contact Person"
                    value={pharmacy.contactPerson}
                  />
                  <Field icon={Phone} label="Phone" value={pharmacy.phone} />
                  <Field icon={Mail} label="Email" value={pharmacy.email} />
                </div>
              </Section>

              <Section
                title="Manager Details"
                description="Manager assignment and escalation contact details."
              >
                <div className="grid gap-4 md:grid-cols-3">
                  <Field icon={User} label="Manager" value={pharmacy.managerName} />
                  <Field
                    icon={Mail}
                    label="Manager Email"
                    value={pharmacy.managerEmail}
                  />
                  <Field
                    icon={Phone}
                    label="Manager Phone"
                    value={pharmacy.managerPhone}
                  />
                </div>
              </Section>

              <Section
                title="Inventory Summary"
                description="Current stock quantity and item count for this pharmacy."
              >
                <div className="grid gap-4 md:grid-cols-3">
                  <Field
                    icon={Package}
                    label="Total Stock"
                    value={pharmacy.totalStockQty}
                  />
                  <Field
                    icon={Package}
                    label="Stock Items"
                    value={pharmacy.stockItemCount}
                  />
                  <Field
                    icon={Calendar}
                    label="Last Updated"
                    value={formatDateTime(pharmacy.updatedAt)}
                  />
                </div>
              </Section>

              <Section
                title="Record Details"
                description="Audit timestamps for this pharmacy location."
              >
                <div className="grid gap-4 md:grid-cols-2">
                  <Field
                    icon={Calendar}
                    label="Created"
                    value={formatDateTime(pharmacy.createdAt)}
                  />
                  <Field
                    icon={Calendar}
                    label="Updated"
                    value={formatDateTime(pharmacy.updatedAt)}
                  />
                </div>
              </Section>
            </TabsContent>

            <TabsContent value="stock" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 border-b border-gray-200 dark:border-zinc-800">
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <h3
                      className="text-sm text-gray-900 dark:text-white mb-1"
                      style={{ fontWeight: 600 }}
                    >
                      Pharmacy Stock
                    </h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                      Stock movements recorded for this pharmacy counter.
                    </p>
                  </div>
                  {canStock && canMultiLocation ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={
                        selectedStockTransactions.length === 0 ||
                        supplyMode !== "off"
                      }
                      title={
                        supplyMode !== "off"
                          ? "With warehouse management on, pharmacies get stock through Internal Supply."
                          : undefined
                      }
                      onClick={() => setIsTransferDialogOpen(true)}
                      className="w-full uppercase text-xs border-gray-200 dark:border-zinc-700 md:w-auto"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      Transfer
                    </Button>
                  ) : null}
                </div>
              </div>

              <div>
                <DataTable
                  columns={stockColumns}
                  data={stockTransactions}
                  loading={stockLoading}
                  loadingText="Refreshing movements..."
                  noBorder
                  enableRowSelection={canStock}
                  rowSelection={stockRowSelection}
                  onRowSelectionChange={setStockRowSelection}
                  getRowId={(row) => row.id}
                  mobileCard={(transaction) => {
                    const isSelected = Boolean(stockRowSelection[transaction.id]);
                    return (
                      <StockMovementMobileCard
                        transaction={transaction}
                        selected={isSelected}
                        selectable={canStock}
                        onSelectedChange={(selected) =>
                          setStockRowSelection((current) => {
                            const next = { ...current };
                            if (selected) {
                              next[transaction.id] = true;
                            } else {
                              delete next[transaction.id];
                            }
                            return next;
                          })
                        }
                      />
                    );
                  }}
                  emptyState={<StockMovementEmptyState />}
                />
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      <PharmacyTransferDialog
        open={isTransferDialogOpen}
        onOpenChange={setIsTransferDialogOpen}
        mode="pharmacy-to-pharmacy"
        sourcePharmacyId={pharmacy.id}
        sourcePharmacyName={pharmacy.name}
        excludedPharmacyIds={[pharmacy.id]}
        medicines={selectedTransferMedicines}
        onTransferred={reloadStock}
      />
    </>
  );
}
