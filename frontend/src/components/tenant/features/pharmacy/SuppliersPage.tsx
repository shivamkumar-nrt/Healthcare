"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { useState, useMemo, useEffect, useCallback } from "react";
import {
  Search,
  MoreHorizontal,
  Eye,
  Plus,
  Edit,
  Trash2,
  Truck,
  Star,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Download,
  Phone,
  Mail,
  MapPin,
  Hash,
  FileText,
  Calendar,
  Package,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog-classic";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_CHIP_CLASS,
  SHEET_BRAND_HEADER_TILE_CLASS,
} from "@/components/ui/sheet-styles";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";

import { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  pharmacyService,
  PharmacySupplier,
} from "@/services/pharmacy.service";
import { displayRef } from "@/lib/display-ref";
import { confirmAction } from "@/components/ui/confirm-dialog";

export function SuppliersPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canStock = !permissionsLoading && hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:stock");
  const canPurchase = !permissionsLoading && hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:purchase");

  const [suppliers, setSuppliers] = useState<PharmacySupplier[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [isLoading, setIsLoading] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [deletingSupplier, setDeletingSupplier] = useState<PharmacySupplier | null>(null);
  const [quickViewSupplier, setQuickViewSupplier] = useState<PharmacySupplier | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);

  const handleQuickView = useCallback((supplier: PharmacySupplier) => {
    setQuickViewSupplier(supplier);
    setIsQuickViewOpen(true);
  }, []);

  const handleDelete = useCallback((supplier: PharmacySupplier) => {
    setDeletingSupplier(supplier);
    setIsDeleteDialogOpen(true);
  }, []);

  useEffect(() => {
    const loadSuppliers = async () => {
      try {
        setIsLoading(true);
        const response = await pharmacyService.listSuppliers({
          search: searchQuery,
          status: statusFilter,
          page: 1,
          limit: 100,
        });
        setSuppliers(response.data);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load suppliers");
      } finally {
        setIsLoading(false);
      }
    };

    void loadSuppliers();
  }, [searchQuery, statusFilter]);

  const confirmDelete = async () => {
    if (deletingSupplier) {
      try {
        await pharmacyService.deleteSupplier(deletingSupplier.id);
        setSuppliers((prev) => prev.filter((s) => s.id !== deletingSupplier.id));
        toast.success(`${deletingSupplier.name} deleted`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to delete supplier");
      }
    }
    setIsDeleteDialogOpen(false);
    setDeletingSupplier(null);
  };

  const toggleStatus = useCallback(async (supplier: PharmacySupplier) => {
    if (supplier.status === "Active") {
      const confirmed = await confirmAction({
        title: `Deactivate supplier ${supplier.name}?`,
        description: "New purchase orders can no longer be raised against this supplier until it is activated again.",
        confirmLabel: "Deactivate",
        destructive: false,
      });
      if (!confirmed) return;
    }
    try {
      const nextStatus = supplier.status === "Active" ? "Inactive" : "Active";
      const updated = await pharmacyService.updateSupplier(supplier.id, {
        name: supplier.name,
        contactPerson: supplier.contactPerson,
        phone: supplier.phone,
        email: supplier.email,
        address: supplier.address,
        gstin: supplier.gstin || undefined,
        drugLicense: supplier.drugLicense || undefined,
        paymentTerms: supplier.paymentTerms || undefined,
        status: nextStatus,
        isActive: nextStatus === "Active",
      });
      setSuppliers((prev) => prev.map((s) => (s.id === supplier.id ? updated : s)));
      toast.success(`${supplier.name} ${supplier.status === "Active" ? "deactivated" : "activated"}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update supplier");
    }
  }, []);

  const filteredSuppliers = suppliers;

  const formatDate = useCallback((d: string) => {
    const normalized = d?.trim();
    if (!normalized) {
      return "—";
    }

    const parsed = new Date(`${normalized}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) {
      return "—";
    }

    return parsed.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }, []);

  const renderStars = useCallback((rating: number) => (
    <div className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className="w-3 h-3"
          fill={star <= Math.floor(rating) ? "#f59e0b" : "none"}
          stroke={star <= Math.ceil(rating) ? "#f59e0b" : "#d1d5db"}
        />
      ))}
      <span className="text-[0.625rem] text-gray-500 ml-1">{rating}</span>
    </div>
  ), []);

  const columns: ColumnDef<PharmacySupplier, any>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Supplier",
        cell: ({ row }) => {
          const s = row.original;
          return (
            <div className="min-w-0">
              <button
                onClick={(e) => { e.stopPropagation(); navigateTo(`/pharmacy/suppliers/${s.id}`); }}
                className="text-sm text-gray-900 dark:text-white hover:underline text-left whitespace-nowrap"
                style={{ fontWeight: 500 }}
              >
                {s.name}
              </button>
              <div className="text-xs text-gray-500 dark:text-zinc-400">{s.code}</div>
            </div>
          );
        },
      },
      {
        accessorKey: "contactPerson",
        header: "Contact",
        cell: ({ row }) => {
          const s = row.original;
          return (
            <div>
              <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{s.contactPerson}</p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">{s.phone}</p>
            </div>
          );
        },
      },
      {
        accessorKey: "rating",
        header: "Rating",
        cell: ({ row }) => renderStars(row.original.rating),
      },
      {
        accessorKey: "totalOrders",
        header: "Orders",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
            {row.original.totalOrders}
          </span>
        ),
      },
      {
        accessorKey: "lastOrderDate",
        header: "Last Order",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">{formatDate(row.original.lastOrderDate)}</span>
        ),
      },
      {
        accessorKey: "paymentTerms",
        header: "Terms",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">{row.original.paymentTerms}</span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const isActive = row.original.status === "Active";
          return (
            <Badge
              variant="outline"
              className="text-[0.6875rem] border-0 gap-1 px-2"
              style={{
                backgroundColor: isActive ? "rgba(16,185,129,0.12)" : "rgba(107,114,128,0.12)",
                color: isActive ? "#10b981" : "#6b7280",
                fontWeight: 500,
              }}
            >
              {row.original.status}
            </Badge>
          );
        },
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const s = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem onClick={() => handleQuickView(s)}>
                  <Eye className="w-3.5 h-3.5 mr-2" /> Quick View
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigateTo(`/pharmacy/suppliers/${s.id}`)}>
                  <ExternalLink className="w-3.5 h-3.5 mr-2" /> Full Details
                </DropdownMenuItem>
                {canStock && (
                  <>
                    <DropdownMenuItem onClick={() => navigateTo(`/pharmacy/suppliers/${s.id}/edit`)}>
                      <Edit className="w-3.5 h-3.5 mr-2" /> Edit
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => toggleStatus(s)}>
                      {s.status === "Active" ? (
                        <><XCircle className="w-3.5 h-3.5 mr-2" /> Deactivate</>
                      ) : (
                        <><CheckCircle className="w-3.5 h-3.5 mr-2" /> Activate</>
                      )}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => handleDelete(s)}
                      className="text-red-600 focus:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-2" /> Delete
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [canStock, formatDate, handleDelete, handleQuickView, navigateTo, renderStars, toggleStatus]
  );

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search suppliers, contacts..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 text-sm"
            />
          </div>
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="Active">Active</SelectItem>
            <SelectItem value="Inactive">Inactive</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  const pageActions: Array<{
    label: string;
    icon: typeof Download;
    onClick: () => Promise<void> | void;
    variant: "outline" | "primary";
  }> = [];

  if (canStock || canPurchase) {
    pageActions.push({
      label: "Export",
      icon: Download,
      onClick: async () => {
        try {
          await pharmacyService.exportSuppliers({
            search: searchQuery,
            status: statusFilter,
            page: 1,
            limit: 1000,
          });
          toast.success("Suppliers exported!");
        } catch (error) {
          toast.error(
            error instanceof Error ? error.message : "Failed to export suppliers",
          );
        }
      },
      variant: "outline",
    });
  }

  if (canStock) {
    pageActions.push({
      label: "Add Supplier",
      icon: Plus,
      onClick: () => navigateTo("/pharmacy/suppliers/create"),
      variant: "primary",
    });
  }

  return (
    <>
      <PageHeader
        title="Suppliers"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/medicines") },
          { label: "Suppliers" },
        ]}
        actions={pageActions}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4">
        <DataTable
          columns={columns}
          data={filteredSuppliers}
          loading={isLoading}
          onRowClick={handleQuickView}
          mobileCard={(s) => {
            const isActive = s.status === "Active";
            return (
              <Card
                className="p-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                onClick={() => handleQuickView(s)}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{s.name}</p>
                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{s.contactPerson} · {s.phone}</p>
                  </div>
                  <Badge
                    className="text-[0.625rem] border-0 px-1.5 py-0 shrink-0"
                    style={{
                      backgroundColor: isActive ? "rgba(16,185,129,0.12)" : "rgba(107,114,128,0.12)",
                      color: isActive ? "#10b981" : "#6b7280", fontWeight: 500,
                    }}
                  >
                    {s.status}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    {renderStars(s.rating)}
                    <span>{s.totalOrders} orders</span>
                    <span>{s.paymentTerms}</span>
                  </div>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{s.code}</span>
                </div>
              </Card>
            );
          }}
          emptyState={
            <div className="text-center py-12">
              <Truck className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">No suppliers found</p>
            </div>
          }
        />
      </div>

      {/* ═══════════ Quick View Sheet ═══════════ */}
      <Sheet open={isQuickViewOpen} onOpenChange={setIsQuickViewOpen}>
        <SheetContent className="w-full sm:max-w-md !gap-0 !p-0 overflow-hidden">
          {!quickViewSupplier && (
            <SheetHeader variant="brand">
              <SheetTitle>Supplier quick view</SheetTitle>
            </SheetHeader>
          )}

          {quickViewSupplier && (
            <div className="flex flex-col h-full overflow-hidden">
              {/* Header */}
              <SheetHeader variant="brand">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 text-sm font-bold ${SHEET_BRAND_HEADER_TILE_CLASS}`}>
                      {quickViewSupplier.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}
                    </div>
                    <div className="min-w-0">
                      <SheetTitle className="truncate">
                        {quickViewSupplier.name}
                      </SheetTitle>
                      <SheetDescription>{displayRef(quickViewSupplier.id)}</SheetDescription>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className={`text-[0.6875rem] border-0 shrink-0 ${SHEET_BRAND_HEADER_CHIP_CLASS}`}
                    style={{
                      color: quickViewSupplier.status === "Active" ? "#10b981" : "#6b7280",
                      fontWeight: 500,
                    }}
                  >
                    {quickViewSupplier.status}
                  </Badge>
                </div>
              </SheetHeader>

              {/* Scrollable Body */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {/* Rating */}
                <div className="flex items-center justify-center p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className="w-4 h-4"
                        fill={star <= Math.floor(quickViewSupplier.rating) ? "#f59e0b" : "none"}
                        stroke={star <= Math.ceil(quickViewSupplier.rating) ? "#f59e0b" : "#d1d5db"}
                      />
                    ))}
                    <span className="text-sm text-gray-900 dark:text-white ml-2" style={{ fontWeight: 600 }}>
                      {quickViewSupplier.rating} / 5
                    </span>
                  </div>
                </div>

                {/* Stats Grid */}
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: "Orders", value: String(quickViewSupplier.totalOrders) },
                    { label: "Terms", value: quickViewSupplier.paymentTerms },
                    { label: "Last Order", value: formatDate(quickViewSupplier.lastOrderDate).replace(/ \d{4}$/, "") },
                  ].map((s) => (
                    <div key={s.label} className="text-center p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                      <div className="text-base text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{s.value}</div>
                      <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>{s.label}</div>
                    </div>
                  ))}
                </div>

                {/* Contact */}
                <div className="space-y-2">
                  <h4 className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500" style={{ fontWeight: 600 }}>
                    Contact Information
                  </h4>
                  {[
                    { icon: Truck, label: "Contact Person", value: quickViewSupplier.contactPerson },
                    { icon: Phone, label: "Phone", value: quickViewSupplier.phone },
                    { icon: Mail, label: "Email", value: quickViewSupplier.email },
                    { icon: MapPin, label: "Address", value: quickViewSupplier.address },
                  ].map((item) => (
                    <div key={item.label} className="flex items-start gap-2.5 p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900">
                      <item.icon className="w-3.5 h-3.5 text-gray-400 mt-0.5 shrink-0" />
                      <div>
                        <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{item.label}</p>
                        <p
                          className="text-xs text-gray-900 dark:text-white break-words [overflow-wrap:anywhere]"
                          style={{ fontWeight: 500 }}
                        >
                          {item.value || "—"}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Business Details */}
                <div className="space-y-2">
                  <h4 className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500" style={{ fontWeight: 600 }}>
                    Business Details
                  </h4>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { icon: Hash, label: "GSTIN", value: quickViewSupplier.gstin },
                      { icon: FileText, label: "Drug License", value: quickViewSupplier.drugLicense },
                      { icon: Package, label: "Total Orders", value: String(quickViewSupplier.totalOrders) },
                      { icon: Calendar, label: "Since", value: formatDate(quickViewSupplier.createdDate) },
                    ].map((item) => (
                      <div key={item.label} className="p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <item.icon className="w-3 h-3 text-gray-400" />
                          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{item.label}</p>
                        </div>
                        <p
                          className="text-xs text-gray-900 dark:text-white break-words [overflow-wrap:anywhere]"
                          style={{ fontWeight: 500 }}
                        >
                          {item.value || "—"}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Payment Terms */}
                <div className="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                  <span className="text-xs text-gray-500 dark:text-zinc-400">Payment Terms</span>
                  <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {quickViewSupplier.paymentTerms}
                  </span>
                </div>
              </div>

              {/* Footer Actions */}
              <div className="shrink-0 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-3">
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1 gap-1.5"
                    onClick={() => {
                      setIsQuickViewOpen(false);
                      navigateTo(`/pharmacy/suppliers/${quickViewSupplier.id}`);
                    }}
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Full Details
                  </Button>
                  {canStock && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 gap-1.5"
                      onClick={() => {
                        setIsQuickViewOpen(false);
                        navigateTo(`/pharmacy/suppliers/${quickViewSupplier.id}/edit`);
                      }}
                    >
                      <Edit className="w-3.5 h-3.5" /> Edit
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* Delete Dialog */}
      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5" /> Delete Supplier
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to delete <strong>{deletingSupplier?.name}</strong>?
              This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setIsDeleteDialogOpen(false)}>Cancel</Button>
            <Button onClick={confirmDelete} className="bg-red-600 hover:bg-red-700 text-white">
              <Trash2 className="w-4 h-4 mr-1.5" /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}





