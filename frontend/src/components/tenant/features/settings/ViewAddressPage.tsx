"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Activity,
  ArrowLeft,
  Calendar,
  DollarSign,
  Edit,
  Mail,
  MapPin,
  Phone,
  Star,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { useAuth } from "@/contexts/AuthContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { branchesService } from "@/services/branches.service";
import { hasPermissionSlug } from "@/lib/tenant-permissions";
import {
  buildAddressActivities,
  mapBranchToAddress,
  type Address,
  type AddressActivity,
} from "./addressData";

const activityTypeConfig: Record<string, { className: string }> = {
  user: { className: "bg-blue-500/10 text-blue-600 dark:text-blue-400 hover:bg-blue-500/20" },
  system: { className: "bg-gray-500/10 text-gray-600 dark:text-gray-400 hover:bg-gray-500/20" },
  patient: { className: "bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20" },
  appointment: { className: "bg-purple-500/10 text-purple-600 dark:text-purple-400 hover:bg-purple-500/20" },
};

const tabTriggerBase =
  "rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 px-4 py-2.5 shadow-none data-[state=active]:mb-[-1px] data-[state=active]:pb-[calc(0.625rem+1px)]";

/**
 * `id` is passed when this screen is opened inside the branches route modal,
 * where the URL belongs to the list and there is no route param to read.
 * Reached as a page it keeps taking the id from the route, so a bookmark, a
 * refresh and a link shared with a colleague all still land on the record.
 */
export function ViewAddressPage({ id }: { id?: string } = {}) {
  const { permissionSlugs, permissionsLoading } = useAuth();
  const params = useParams<{ id: string }>();
  const routeId = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const branchId = id ?? routeId;
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const [activeTab, setActiveTab] = useState("overview");
  const [address, setAddress] = useState<Address | null>(null);
  const [loading, setLoading] = useState(true);
  const canUpdateBranches =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:branches:update");

  useEffect(() => {
    if (!branchId) {
      return;
    }

    const loadBranch = async () => {
      try {
        setLoading(true);
        const branch = await branchesService.getBranchById(branchId);
        setAddress(mapBranchToAddress(branch));
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load branch",
        );
        setAddress(null);
      } finally {
        setLoading(false);
      }
    };

    void loadBranch();
  }, [branchId]);

  const activities = useMemo<AddressActivity[]>(
    () => (address ? buildAddressActivities(address) : []),
    [address],
  );

  const activityColumns: ColumnDef<AddressActivity>[] = useMemo(
    () => [
      {
        accessorKey: "timestamp",
        header: "Timestamp",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.timestamp}
          </span>
        ),
      },
      {
        accessorKey: "action",
        header: "Action",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.action}
          </span>
        ),
      },
      {
        accessorKey: "type",
        header: "Type",
        cell: ({ row }) => (
          <Badge className={activityTypeConfig[row.original.type]?.className}>
            {row.original.type.charAt(0).toUpperCase() + row.original.type.slice(1)}
          </Badge>
        ),
      },
      {
        accessorKey: "description",
        header: "Description",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.description}
          </span>
        ),
      },
      {
        accessorKey: "user",
        header: "By",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.user}
          </span>
        ),
      },
    ],
    [],
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <Activity className="w-6 h-6 animate-pulse text-[var(--brand-primary)]" />
      </div>
    );
  }

  if (!address) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">
            Address Not Found
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
            The address you&apos;re looking for doesn&apos;t exist.
          </p>
          <Button onClick={() => navigateTo("/branches/branches")}>
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Branches
          </Button>
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Location Details"
        breadcrumbs={[
          { label: "Branches" },
          { label: "Branches", onClick: () => navigateTo("/branches/branches") },
          { label: address.label },
        ]}
        actions={
          canUpdateBranches
            ? [
                {
                  label: "Edit Location",
                  icon: Edit,
                  onClick: () =>
                    navigateTo(`/branches/branches/${address.id}/edit`),
                  variant: "primary" as const,
                },
              ]
            : []
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <div className="w-20 h-20 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center flex-shrink-0">
                <MapPin className="w-10 h-10 text-[var(--brand-primary)]" />
              </div>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {address.label}
                  </h2>
                  {address.isPrimary && (
                    <Badge className="bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 hover:bg-yellow-500/20 w-fit">
                      <Star className="w-3 h-3 mr-1 fill-current" />
                      Primary
                    </Badge>
                  )}
                  <Badge
                    className={`${address.isActive ? "bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20" : "bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20"} w-fit`}
                  >
                    {address.isActive ? "Active" : "Inactive"}
                  </Badge>
                </div>
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-4 text-sm text-gray-600 dark:text-zinc-400">
                  <span className="flex items-center gap-2">
                    <MapPin className="w-4 h-4" />
                    {address.street}, {address.city}, {address.state} {address.zip}
                  </span>
                  <span className="flex items-center gap-2">
                    <Phone className="w-4 h-4" />
                    {address.phone || "—"}
                  </span>
                  <span className="flex items-center gap-2">
                    <Mail className="w-4 h-4" />
                    {address.email || "—"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full gap-0">
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto border-b border-gray-200 dark:border-zinc-800">
              <TabsTrigger
                value="overview"
                className={`${tabTriggerBase} data-[state=active]:first:border-l-0`}
              >
                Overview
              </TabsTrigger>
              <TabsTrigger value="activity" className={`${tabTriggerBase} -ml-[1px]`}>
                Activity
              </TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  {[
                    { icon: Users, label: "Total Users", value: String(address.totalUsers) },
                    { icon: Activity, label: "Total Patients", value: address.totalPatients.toLocaleString() },
                    { icon: Calendar, label: "Appointments (Month)", value: String(address.totalAppointmentsThisMonth) },
                    { icon: DollarSign, label: "Revenue (Month)", value: address.revenue },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800"
                    >
                      <div className="flex items-center gap-2 mb-2">
                        <stat.icon className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                        <span className="text-xs text-gray-600 dark:text-zinc-400">
                          {stat.label}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-gray-900 dark:text-white">
                        {stat.value}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Location Details
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Physical address and operational information.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Street Address</p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {address.street}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">City & State</p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {address.city}, {address.state} {address.zip}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Country</p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {address.country}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Operating Hours</p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {address.operatingHours || "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Added On</p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {address.createdAt}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Contact Information
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Phone, email, and branch manager details.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Phone</p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {address.phone || "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Email</p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {address.email || "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Branch Manager</p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {address.manager || "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Manager Email</p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {address.managerEmail || "—"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Manager Phone</p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {address.managerPhone || "—"}
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Description
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    About this location.
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-700 dark:text-zinc-300 bg-gray-50 dark:bg-zinc-900 p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    {address.description || "No description added yet."}
                  </p>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="activity" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6">
                <DataTable columns={activityColumns} data={activities} noBorder />
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </>
  );
}
