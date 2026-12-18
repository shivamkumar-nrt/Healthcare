"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { ColumnDef, Table } from "@tanstack/react-table";
import {
  CheckCircle,
  Edit,
  Eye,
  MoreVertical,
  PackagePlus,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  XCircle,
} from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { useAuth } from "@/contexts/AuthContext";
import { useDashboard } from "@/contexts/DashboardContext";
import { useTheme } from "@/contexts/ThemeContext";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { DataTable } from "@/components/admin/ui/DataTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  subscriptionAddOnsService,
  type SubscriptionAddOnCatalogEntity,
} from "@/services/subscription-add-ons.service";
import { confirmAction } from "@/components/ui/confirm-dialog";

const addOnSchema = z.object({
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase kebab-case")
    .optional()
    .or(z.literal("")),
  name: z.string().trim().min(2, "Name is required").max(120),
  description: z.string().trim().min(2, "Description is required").max(255),
  category: z.string().trim().min(2, "Category is required").max(80),
  icon: z.string().trim().min(2, "Icon is required").max(80),
  pricePerMonth: z.number().min(0, "Price cannot be negative"),
  billingCycle: z.string().trim().min(1, "Billing cycle is required").max(30),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0),
});

type AddOnFormValues = z.infer<typeof addOnSchema>;

const defaultFormValues: AddOnFormValues = {
  slug: "",
  name: "",
  description: "",
  category: "",
  icon: "package-plus",
  pricePerMonth: 0,
  billingCycle: "monthly",
  isActive: true,
  sortOrder: 0,
};

function mapAddOnToForm(addOn: SubscriptionAddOnCatalogEntity): AddOnFormValues {
  return {
    slug: addOn.slug,
    name: addOn.name,
    description: addOn.description,
    category: addOn.category,
    icon: addOn.icon,
    pricePerMonth: addOn.pricePerMonth,
    billingCycle: addOn.billingCycle,
    isActive: addOn.isActive,
    sortOrder: addOn.sortOrder,
  };
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function normalizeApiFieldName(field: string): keyof AddOnFormValues | null {
  const allowed = new Set<keyof AddOnFormValues>([
    "slug",
    "name",
    "description",
    "category",
    "icon",
    "pricePerMonth",
    "billingCycle",
    "isActive",
    "sortOrder",
  ]);
  return allowed.has(field as keyof AddOnFormValues)
    ? (field as keyof AddOnFormValues)
    : null;
}

export function SubscriptionAddOnsPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { currencySymbol } = useTheme();
  const { can } = useAuth();
  const canCreate = can("add_on", "create");
  const canUpdate = can("add_on", "update");
  const canDelete = can("add_on", "delete");

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [table, setTable] = useState<Table<SubscriptionAddOnCatalogEntity> | null>(
    null,
  );
  const [addOns, setAddOns] = useState<SubscriptionAddOnCatalogEntity[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [selectedAddOn, setSelectedAddOn] =
    useState<SubscriptionAddOnCatalogEntity | null>(null);
  const [quickViewAddOn, setQuickViewAddOn] =
    useState<SubscriptionAddOnCatalogEntity | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<AddOnFormValues>({
    resolver: zodResolver(addOnSchema),
    defaultValues: defaultFormValues,
  });

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const loadAddOns = useCallback(async () => {
    try {
      setLoading(true);
      const rows = await subscriptionAddOnsService.getCatalog({
        search: debouncedSearch,
        status: statusFilter,
      });
      setAddOns(rows);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load add-ons",
      );
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter]);

  useEffect(() => {
    void loadAddOns();
  }, [loadAddOns]);

  const openCreateForm = useCallback(() => {
    setSelectedAddOn(null);
    reset(defaultFormValues);
    setFormOpen(true);
  }, [reset]);

  const openEditForm = useCallback(
    (addOn: SubscriptionAddOnCatalogEntity) => {
    setSelectedAddOn(addOn);
    reset(mapAddOnToForm(addOn));
    setFormOpen(true);
    },
    [reset],
  );

  const resetFilters = () => {
    setSearchQuery("");
    setDebouncedSearch("");
    setStatusFilter("all");
  };

  const mapBackendErrors = (error: unknown) => {
    if (!(error instanceof Error)) return false;
    const match = error.message.match(/^([a-zA-Z]+):\s*(.+)$/);
    if (!match) return false;
    const field = normalizeApiFieldName(match[1]);
    if (!field) return false;
    setError(field, { type: "server", message: match[2] });
    return true;
  };

  const onSubmit = async (values: AddOnFormValues) => {
    try {
      const payload = {
        name: values.name.trim(),
        description: values.description.trim(),
        category: values.category.trim(),
        icon: values.icon.trim(),
        pricePerMonth: values.pricePerMonth,
        billingCycle: values.billingCycle.trim(),
        isActive: values.isActive,
        sortOrder: values.sortOrder,
      };

      if (selectedAddOn) {
        await subscriptionAddOnsService.updateCatalogItem(selectedAddOn.id, payload);
        toast.success("Add-on updated");
      } else {
        await subscriptionAddOnsService.createCatalogItem({
          ...payload,
          slug: values.slug?.trim(),
        });
        toast.success("Add-on created");
      }

      setFormOpen(false);
      await loadAddOns();
    } catch (error) {
      if (!mapBackendErrors(error)) {
        toast.error(
          error instanceof Error ? error.message : "Failed to save add-on",
        );
      }
    }
  };

  const handleDeactivate = useCallback(async (addOn: SubscriptionAddOnCatalogEntity) => {
    if (
      !(await confirmAction({
        title: `Deactivate add-on "${addOn.name}"?`,
        description: "Clinics can no longer buy this add-on.",
        confirmLabel: "Deactivate",
      }))
    )
      return;
    try {
      await subscriptionAddOnsService.deactivateCatalogItem(addOn.id);
      toast.success("Add-on deactivated");
      await loadAddOns();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to deactivate add-on",
      );
    }
  }, [loadAddOns]);

  const columns: ColumnDef<SubscriptionAddOnCatalogEntity>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Name",
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center text-[var(--brand-primary)] flex-shrink-0">
              <PackagePlus className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-white">
                {row.original.name}
              </p>
              <p className="text-xs text-gray-600 dark:text-zinc-400 line-clamp-1">
                {row.original.description}
              </p>
            </div>
          </div>
        ),
      },
      {
        accessorKey: "slug",
        header: "Slug",
        cell: ({ row }) => (
          <span className="text-xs font-mono text-gray-700 dark:text-zinc-300">
            {row.original.slug}
          </span>
        ),
      },
      {
        accessorKey: "category",
        header: "Category",
        cell: ({ row }) => (
          <Badge variant="secondary">{row.original.category}</Badge>
        ),
      },
      {
        accessorKey: "pricePerMonth",
        header: "Price",
        cell: ({ row }) => (
          <span className="text-sm font-medium text-gray-900 dark:text-white">
            {currencySymbol}
            {Number(row.original.pricePerMonth || 0).toFixed(2)}
          </span>
        ),
      },
      {
        accessorKey: "billingCycle",
        header: "Billing Cycle",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400 capitalize">
            {row.original.billingCycle}
          </span>
        ),
      },
      {
        accessorKey: "isActive",
        header: "Active",
        cell: ({ row }) => (
          <Badge
            variant="secondary"
            className={
              row.original.isActive
                ? "bg-green-500/10 text-green-600 dark:text-green-400"
                : "bg-gray-500/10 text-gray-600 dark:text-gray-400"
            }
          >
            {row.original.isActive ? (
              <CheckCircle className="w-3 h-3 mr-1" />
            ) : (
              <XCircle className="w-3 h-3 mr-1" />
            )}
            {row.original.isActive ? "Active" : "Inactive"}
          </Badge>
        ),
      },
      {
        accessorKey: "sortOrder",
        header: "Sort Order",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.sortOrder}
          </span>
        ),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => (
          <div onClick={(event) => event.stopPropagation()}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8">
                  <MoreVertical className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setQuickViewAddOn(row.original)}>
                  <Eye className="w-4 h-4 mr-2" />
                  Quick View
                </DropdownMenuItem>
                {canUpdate && (
                  <DropdownMenuItem onClick={() => openEditForm(row.original)}>
                    <Edit className="w-4 h-4 mr-2" />
                    Edit Add-on
                  </DropdownMenuItem>
                )}
                {canDelete && row.original.isActive && (
                  <DropdownMenuItem
                    className="text-red-600 dark:text-red-400"
                    onClick={() => void handleDeactivate(row.original)}
                  >
                    <Power className="w-4 h-4 mr-2" />
                    Deactivate
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ),
        enableHiding: false,
      },
    ],
    [canDelete, canUpdate, currencySymbol, handleDeactivate, openEditForm],
  );

  return (
    <>
      <PageHeader
        title="Add-ons"
        breadcrumbs={[
          { label: "Subscriptions", onClick: () => undefined },
          { label: "Add-ons" },
        ]}
        actions={[
          {
            label: "Refresh",
            icon: RefreshCw,
            onClick: () => void loadAddOns(),
            variant: "outline",
            iconOnly: true,
            tooltip: "Refresh add-ons",
            disabled: loading,
          },
          ...(canCreate
            ? [
                {
                  label: "Add Add-on",
                  icon: Plus,
                  onClick: openCreateForm,
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        filterTooltip="Filter add-ons"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search add-ons..."
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  className="pl-10"
                />
              </div>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-full md:w-[180px] h-9">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>
              <Button variant="outline" className="h-9" onClick={resetFilters}>
                <RotateCcw className="w-4 h-4 mr-2" />
                Reset
              </Button>
              {table && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="h-9">
                      <Settings2 className="w-4 h-4 mr-2" />
                      View
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-[200px]">
                    {table
                      .getAllColumns()
                      .filter((column) => column.getCanHide())
                      .map((column) => (
                        <DropdownMenuCheckboxItem
                          key={column.id}
                          className="capitalize"
                          checked={column.getIsVisible()}
                          onCheckedChange={(value) =>
                            column.toggleVisibility(!!value)
                          }
                        >
                          {column.id}
                        </DropdownMenuCheckboxItem>
                      ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </Card>
        }
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable
          columns={columns}
          data={addOns}
          onRowClick={setQuickViewAddOn}
          onTableReady={(nextTable) => setTable(nextTable)}
          loading={loading}
          loadingText="Loading add-ons..."
          mobileCard={(addOn) => (
            <Card className="p-3 cursor-pointer" onClick={() => setQuickViewAddOn(addOn)}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 dark:text-white">
                    {addOn.name}
                  </p>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 truncate">
                    {addOn.slug}
                  </p>
                </div>
                <Badge
                  variant="secondary"
                  className={
                    addOn.isActive
                      ? "bg-green-500/10 text-green-600 dark:text-green-400"
                      : "bg-gray-500/10 text-gray-600 dark:text-gray-400"
                  }
                >
                  {addOn.isActive ? "Active" : "Inactive"}
                </Badge>
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-gray-600 dark:text-zinc-400">
                <span>{addOn.category}</span>
                <span>
                  {currencySymbol}
                  {Number(addOn.pricePerMonth || 0).toFixed(2)}
                </span>
              </div>
            </Card>
          )}
          emptyState={
            <div className="p-12 text-center">
              <PackagePlus className="w-12 h-12 mx-auto mb-3 text-gray-400" />
              <p className="text-gray-600 dark:text-zinc-400">
                {loading ? "Loading add-ons..." : "No add-ons found"}
              </p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {addOns.length} add-ons
            </div>
          }
        />
      </div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="!max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {selectedAddOn ? "Edit Add-on" : "Create Add-on"}
            </DialogTitle>
            <DialogDescription>
              Configure the add-on catalog entry used by tenant subscriptions.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <Label htmlFor="name">Name</Label>
                <Input id="name" {...register("name")} />
                {errors.name && (
                  <p className="text-xs text-red-600">{errors.name.message}</p>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor="slug">Slug</Label>
                <Input
                  id="slug"
                  disabled={Boolean(selectedAddOn)}
                  {...register("slug")}
                />
                {errors.slug && (
                  <p className="text-xs text-red-600">{errors.slug.message}</p>
                )}
              </div>
              <div className="space-y-1 md:col-span-2">
                <Label htmlFor="description">Description</Label>
                <Input id="description" {...register("description")} />
                {errors.description && (
                  <p className="text-xs text-red-600">
                    {errors.description.message}
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor="category">Category</Label>
                <Input id="category" {...register("category")} />
                {errors.category && (
                  <p className="text-xs text-red-600">
                    {errors.category.message}
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor="icon">Icon</Label>
                <Input id="icon" {...register("icon")} />
                {errors.icon && (
                  <p className="text-xs text-red-600">{errors.icon.message}</p>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor="pricePerMonth">Price</Label>
                <Input
                  id="pricePerMonth"
                  type="number"
                  step="0.01"
                  {...register("pricePerMonth", { valueAsNumber: true })}
                />
                {errors.pricePerMonth && (
                  <p className="text-xs text-red-600">
                    {errors.pricePerMonth.message}
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor="billingCycle">Billing Cycle</Label>
                <Input id="billingCycle" {...register("billingCycle")} />
                {errors.billingCycle && (
                  <p className="text-xs text-red-600">
                    {errors.billingCycle.message}
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor="sortOrder">Sort Order</Label>
                <Input
                  id="sortOrder"
                  type="number"
                  {...register("sortOrder", { valueAsNumber: true })}
                />
                {errors.sortOrder && (
                  <p className="text-xs text-red-600">
                    {errors.sortOrder.message}
                  </p>
                )}
              </div>
              <div className="flex items-center justify-between rounded-md border border-gray-200 dark:border-zinc-800 px-3 py-2">
                <Label htmlFor="isActive">Active</Label>
                <Switch
                  id="isActive"
                  checked={watch("isActive")}
                  onCheckedChange={(checked) => setValue("isActive", checked)}
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setFormOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? "Saving..." : "Save Add-on"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Sheet open={Boolean(quickViewAddOn)} onOpenChange={() => setQuickViewAddOn(null)}>
        <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen">
          <SheetHeader variant="brand">
            <SheetTitle>
              {quickViewAddOn?.name ?? "Add-on"}
            </SheetTitle>
            <SheetDescription className="sr-only">
              Subscription add-on quick view
            </SheetDescription>
          </SheetHeader>
          {quickViewAddOn && (
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {[
                ["Slug", quickViewAddOn.slug],
                ["Category", quickViewAddOn.category],
                ["Description", quickViewAddOn.description],
                ["Icon", quickViewAddOn.icon],
                [
                  "Price",
                  `${currencySymbol}${Number(quickViewAddOn.pricePerMonth || 0).toFixed(2)}`,
                ],
                ["Billing Cycle", quickViewAddOn.billingCycle],
                ["Sort Order", String(quickViewAddOn.sortOrder)],
                ["Status", quickViewAddOn.isActive ? "Active" : "Inactive"],
                ["Created", formatDate(quickViewAddOn.createdAt)],
                ["Updated", formatDate(quickViewAddOn.updatedAt)],
              ].map(([label, value]) => (
                <div key={label}>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    {label}
                  </p>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">
                    {value}
                  </p>
                </div>
              ))}
              {canUpdate && (
                <Button
                  className="w-full"
                  onClick={() => {
                    openEditForm(quickViewAddOn);
                    setQuickViewAddOn(null);
                  }}
                >
                  <Edit className="w-4 h-4 mr-2" />
                  Edit Add-on
                </Button>
              )}
            </div>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}
