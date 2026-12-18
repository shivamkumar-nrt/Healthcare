"use client";

import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import {
  ArrowLeft,
  Calendar,
  Edit,
  Loader2,
  Mail,
  Package,
  Phone,
  User,
  Warehouse,
} from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
  type PharmacyWarehouse,
} from "@/services/pharmacy.service";

const emptyValue = "-";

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

function statusBadge(warehouse: PharmacyWarehouse) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge
        variant="outline"
        className="border-0 px-2.5 py-0.5 text-xs"
        style={{
          backgroundColor: warehouse.isActive
            ? "rgba(16,185,129,0.12)"
            : "rgba(107,114,128,0.12)",
          color: warehouse.isActive ? "#10b981" : "#6b7280",
          fontWeight: 600,
        }}
      >
        {warehouse.isActive ? "Active" : "Inactive"}
      </Badge>
      {warehouse.isDefault ? (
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

export function ViewWarehousePage({ warehouseId }: { warehouseId: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canManage = can("pharmacy", "multi-location");
  const [warehouseItem, setWarehouseItem] = useState<PharmacyWarehouse | null>(
    null,
  );
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        setWarehouseItem(await pharmacyService.getWarehouseById(warehouseId));
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load warehouse",
        );
        navigateTo("/pharmacy/warehouses", { replace: true });
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [navigateTo, warehouseId]);

  if (loading || !warehouseItem) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--brand-primary)]" />
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Warehouse Details"
        breadcrumbs={[
          { label: "Pharmacy" },
          {
            label: "Warehouses",
            onClick: () => navigateTo("/pharmacy/warehouses"),
          },
          { label: warehouseItem.name },
        ]}
        actions={[
          {
            label: "Back",
            icon: ArrowLeft,
            onClick: () => navigateTo("/pharmacy/warehouses"),
            variant: "outline",
          },
          ...(canManage
            ? [
                {
                  label: "Edit Warehouse",
                  icon: Edit,
                  onClick: () =>
                    navigateTo(`/pharmacy/warehouses/${warehouseItem.id}/edit`),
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
                  {initials(warehouseItem.name)}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="mb-2 flex flex-col gap-2 md:flex-row md:items-center md:gap-3">
                  <h2
                    className="text-xl text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {warehouseItem.name}
                  </h2>
                  {statusBadge(warehouseItem)}
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  {warehouseItem.contactPerson || emptyValue} -{" "}
                  {warehouseItem.phone || warehouseItem.email || emptyValue}
                </p>
                <p className="mt-1 text-xs text-gray-500 dark:text-zinc-500">
                  {warehouseItem.code || emptyValue}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-3">
                <StatCard
                  label="Stock"
                  value={warehouseItem.totalStockQty}
                  color="var(--brand-primary)"
                />
                <StatCard label="Items" value={warehouseItem.stockItemCount} />
                <StatCard
                  label="Default"
                  value={warehouseItem.isDefault ? "Yes" : "No"}
                  color={warehouseItem.isDefault ? "#10b981" : undefined}
                />
              </div>
            </div>
          </div>

          <Section
            title="Warehouse Profile"
            description="Core warehouse identity and internal reference details."
          >
            <div className="grid gap-4 md:grid-cols-3">
              <Field
                icon={Warehouse}
                label="Warehouse"
                value={warehouseItem.name}
              />
              <Field icon={Package} label="Code" value={warehouseItem.code} />
              <Field
                icon={Warehouse}
                label="Branch"
                value={warehouseItem.branchName ?? "Central (no branch)"}
              />
              <Field
                icon={Warehouse}
                label="Warehouse ID"
                value={warehouseItem.id}
              />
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
                value={warehouseItem.contactPerson}
              />
              <Field icon={Phone} label="Phone" value={warehouseItem.phone} />
              <Field icon={Mail} label="Email" value={warehouseItem.email} />
            </div>
          </Section>

          <Section
            title="Manager Details"
            description="Manager assignment and escalation contact details."
          >
            <div className="grid gap-4 md:grid-cols-3">
              <Field
                icon={User}
                label="Manager"
                value={warehouseItem.managerName}
              />
              <Field
                icon={Mail}
                label="Manager Email"
                value={warehouseItem.managerEmail}
              />
              <Field
                icon={Phone}
                label="Manager Phone"
                value={warehouseItem.managerPhone}
              />
            </div>
          </Section>

          <Section
            title="Inventory Summary"
            description="Current central stock quantity and item count."
          >
            <div className="grid gap-4 md:grid-cols-3">
              <Field
                icon={Package}
                label="Total Stock"
                value={warehouseItem.totalStockQty}
              />
              <Field
                icon={Package}
                label="Stock Items"
                value={warehouseItem.stockItemCount}
              />
              <Field
                icon={Calendar}
                label="Last Updated"
                value={formatDateTime(warehouseItem.updatedAt)}
              />
            </div>
          </Section>

          <Section
            title="Record Details"
            description="Audit timestamps for this warehouse."
          >
            <div className="grid gap-4 md:grid-cols-2">
              <Field
                icon={Calendar}
                label="Created"
                value={formatDateTime(warehouseItem.createdAt)}
              />
              <Field
                icon={Calendar}
                label="Updated"
                value={formatDateTime(warehouseItem.updatedAt)}
              />
            </div>
          </Section>
        </div>
      </div>
    </>
  );
}
