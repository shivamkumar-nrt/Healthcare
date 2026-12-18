"use client";

import { useRouter } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import {
  Edit,
  Mail,
  Phone,
  MapPin,
  Building2,
  Calendar,
  Clock,
  Shield,
  Key,
  Activity,
  Monitor,
  Smartphone,
  CheckCircle2,
  AlertCircle,
  Camera,
  CreditCard,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { useState, useMemo } from "react";
import { DataTable } from "@/components/admin/ui/DataTable";
import { ColumnDef } from "@tanstack/react-table";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useTheme } from "@/contexts/ThemeContext";

export function TenantProfilePage() {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { currencySymbol } = useTheme();

  const [activeTab, setActiveTab] = useState("overview");

  // Mock tenant/hospital data
  const tenant = {
    id: 1,
    name: "City General Hospital",
    email: "admin@citygeneralhospital.com",
    phone: "+1 (555) 987-6543",
    role: "Hospital Administrator",
    type: "Multi-Specialty Hospital",
    location: "123 Medical Center Dr, San Francisco, CA 94102",
    timezone: "PST (UTC-8)",
    joinDate: "Oct 1, 2025",
    lastActive: "Active now",
    status: "active",
    avatar: "CGH",
    licenseNumber: "HOSP-2025-CA-12345",
    totalStaff: 245,
    totalPatients: 12450,
  };

  // Subscription info
  const subscription = {
    plan: "Enterprise",
    status: "active",
    renewalDate: "Oct 1, 2026",
    billingCycle: "Annual",
    amount: "$2,499/year",
  };

  // Activity Log Data
  type ActivityLog = {
    id: number;
    timestamp: string;
    action: string;
    status: "success" | "failed" | "warning";
    details: string;
    ipAddress: string;
  };

  const activityLogData: ActivityLog[] = [
    {
      id: 1,
      timestamp: "Feb 17, 2026 10:30 AM",
      action: "User Login",
      status: "success",
      details: "Admin logged in from Chrome browser",
      ipAddress: "192.168.1.100",
    },
    {
      id: 2,
      timestamp: "Feb 17, 2026 08:15 AM",
      action: "Staff Added",
      status: "success",
      details: "New doctor onboarded: Dr. Sarah Johnson",
      ipAddress: "192.168.1.100",
    },
    {
      id: 3,
      timestamp: "Feb 16, 2026 04:30 PM",
      action: "Settings Updated",
      status: "success",
      details: "Updated notification preferences",
      ipAddress: "192.168.1.100",
    },
    {
      id: 4,
      timestamp: "Feb 16, 2026 11:20 AM",
      action: "Prescription Generated",
      status: "success",
      details: "AI prescription created for patient #12450",
      ipAddress: "192.168.1.100",
    },
    {
      id: 5,
      timestamp: "Feb 15, 2026 02:15 PM",
      action: "Backup Completed",
      status: "success",
      details: "Automatic database backup successful",
      ipAddress: "192.168.1.100",
    },
  ];

  // Active Sessions Data
  type ActiveSession = {
    id: number;
    device: string;
    location: string;
    ipAddress: string;
    browser: string;
    lastActive: string;
    status: "active" | "inactive";
  };

  const activeSessionsData: ActiveSession[] = [
    {
      id: 1,
      device: "MacBook Pro",
      location: "San Francisco, CA",
      ipAddress: "192.168.1.100",
      browser: "Chrome 120",
      lastActive: "Active now",
      status: "active",
    },
    {
      id: 2,
      device: "iPad Pro",
      location: "San Francisco, CA",
      ipAddress: "192.168.1.101",
      browser: "Safari",
      lastActive: "2 hours ago",
      status: "inactive",
    },
  ];

  // Activity Log Columns
  const activityColumns: ColumnDef<ActivityLog>[] = useMemo(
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
          <span className="text-sm font-medium text-gray-900 dark:text-white">
            {row.original.action}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const status = row.original.status;
          return (
            <Badge
              className={
                status === "success"
                  ? "bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20"
                  : status === "failed"
                    ? "bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20"
                    : "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 hover:bg-yellow-500/20"
              }
            >
              {status.charAt(0).toUpperCase() + status.slice(1)}
            </Badge>
          );
        },
      },
      {
        accessorKey: "details",
        header: "Details",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.details}
          </span>
        ),
      },
      {
        accessorKey: "ipAddress",
        header: "IP Address",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400 font-mono">
            {row.original.ipAddress}
          </span>
        ),
      },
    ],
    [],
  );

  // Active Sessions Columns
  const sessionsColumns: ColumnDef<ActiveSession>[] = useMemo(
    () => [
      {
        accessorKey: "device",
        header: "Device",
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            {row.original.device.includes("MacBook") ||
            row.original.device.includes("Windows") ? (
              <Monitor className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
            ) : (
              <Smartphone className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
            )}
            <span className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.device}
            </span>
          </div>
        ),
      },
      {
        accessorKey: "browser",
        header: "Browser",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.browser}
          </span>
        ),
      },
      {
        accessorKey: "location",
        header: "Location",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.location}
          </span>
        ),
      },
      {
        accessorKey: "ipAddress",
        header: "IP Address",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400 font-mono">
            {row.original.ipAddress}
          </span>
        ),
      },
      {
        accessorKey: "lastActive",
        header: "Last Active",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.lastActive}
          </span>
        ),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => console.log("Revoke session", row.original.id)}
            disabled={
              row.original.status === "active" &&
              row.original.lastActive === "Active now"
            }
            className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300"
          >
            Revoke
          </Button>
        ),
      },
    ],
    [],
  );

  return (
    <>
      {/* Header */}
      <PageHeader
        title="Organization Profile"
        breadcrumbs={[
          {
            label: "Account",
            onClick: () => console.log("Navigate to Account"),
          },
          { label: "Profile" },
        ]}
        actions={[
          {
            label: "Edit Profile",
            icon: Edit,
            onClick: () => router.push("/account/edit-profile"),
            variant: "primary",
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      {/* Content */}
      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        {/* Main Container with Border */}
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          {/* Profile Header */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <div className="relative">
                <Avatar className="w-20 h-20">
                  <AvatarFallback className="bg-[var(--brand-primary)] text-white text-2xl font-semibold">
                    {tenant.avatar}
                  </AvatarFallback>
                </Avatar>
                <button className="absolute bottom-0 right-0 w-7 h-7 rounded-full bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white flex items-center justify-center border-2 border-white dark:border-black transition-colors">
                  <Camera className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {tenant.name}
                  </h2>
                  <Badge className="bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20 w-fit">
                    <CheckCircle2 className="w-3 h-3 mr-1" />
                    {subscription.status.charAt(0).toUpperCase() +
                      subscription.status.slice(1)}
                  </Badge>
                  <Badge className="bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] dark:text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/20 w-fit">
                    {subscription.plan}
                  </Badge>
                </div>
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-4 text-sm text-gray-600 dark:text-zinc-400">
                  <span className="flex items-center gap-2">
                    <Mail className="w-4 h-4" />
                    {tenant.email}
                  </span>
                  <span className="flex items-center gap-2">
                    <Building2 className="w-4 h-4" />
                    {tenant.type}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Tabs Section */}
          <Tabs
            value={activeTab}
            onValueChange={setActiveTab}
            className="w-full"
          >
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto border-0">
              <TabsTrigger
                value="overview"
                className="flex-1 rounded-none border-0 data-[state=active]:bg-[var(--brand-primary)]/10 data-[state=active]:text-[var(--brand-primary)] px-4 py-3 shadow-none font-medium transition-colors"
              >
                Overview
              </TabsTrigger>
              <TabsTrigger
                value="subscription"
                className="flex-1 rounded-none border-0 data-[state=active]:bg-[var(--brand-primary)]/10 data-[state=active]:text-[var(--brand-primary)] px-4 py-3 shadow-none font-medium transition-colors"
              >
                Subscription
              </TabsTrigger>
              <TabsTrigger
                value="security"
                className="flex-1 rounded-none border-0 data-[state=active]:bg-[var(--brand-primary)]/10 data-[state=active]:text-[var(--brand-primary)] px-4 py-3 shadow-none font-medium transition-colors"
              >
                Security
              </TabsTrigger>
              <TabsTrigger
                value="sessions"
                className="flex-1 rounded-none border-0 data-[state=active]:bg-[var(--brand-primary)]/10 data-[state=active]:text-[var(--brand-primary)] px-4 py-3 shadow-none font-medium transition-colors"
              >
                Sessions
              </TabsTrigger>
              <TabsTrigger
                value="activity"
                className="flex-1 rounded-none border-0 data-[state=active]:bg-[var(--brand-primary)]/10 data-[state=active]:text-[var(--brand-primary)] px-4 py-3 shadow-none font-medium transition-colors"
              >
                Activity
              </TabsTrigger>
            </TabsList>

            {/* Overview Tab */}
            <TabsContent value="overview" className="mt-0 p-0">
              {/* Stats Section */}
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Users className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Total Staff
                      </span>
                    </div>
                    <p className="text-lg font-semibold text-gray-900 dark:text-white">
                      {tenant.totalStaff}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Activity className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Total Patients
                      </span>
                    </div>
                    <p className="text-lg font-semibold text-gray-900 dark:text-white">
                      {tenant.totalPatients.toLocaleString()}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Member Since
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-gray-900 dark:text-white">
                      {tenant.joinDate}
                    </p>
                  </div>
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Clock className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Last Active
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-gray-900 dark:text-white">
                      {tenant.lastActive}
                    </p>
                  </div>
                </div>
              </div>

              {/* Organization Information Section */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Organization Information
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Your hospital&apos;s basic details and contact information.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Organization Name
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {tenant.name}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Email Address
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {tenant.email}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Phone Number
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {tenant.phone}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Type
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {tenant.type}
                    </p>
                  </div>
                  <div className="md:col-span-2">
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Address
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {tenant.location}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      License Number
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {tenant.licenseNumber}
                    </p>
                  </div>
                </div>
              </div>

              {/* Admin Information Section */}
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Your Role
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Your position and access level in the organization.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Role
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {tenant.role}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Timezone
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {tenant.timezone}
                    </p>
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* Subscription Tab */}
            <TabsContent value="subscription" className="mt-0 p-0">
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Current Plan
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Your subscription plan details and billing information.
                  </p>
                </div>
                <div className="space-y-4">
                  <div className="p-4 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-start justify-between mb-4">
                      <div>
                        <h4 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                          {subscription.plan} Plan
                        </h4>
                        <p className="text-sm text-gray-600 dark:text-zinc-400">
                          {subscription.billingCycle} billing
                        </p>
                      </div>
                      <Badge className="bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20">
                        <CheckCircle2 className="w-3 h-3 mr-1" />
                        Active
                      </Badge>
                    </div>
                    <div className="grid md:grid-cols-2 gap-4">
                      <div>
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                          Amount
                        </p>
                        <p className="text-sm font-medium text-black dark:text-white">
                          {subscription.amount.replace("$", currencySymbol)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                          Next Renewal
                        </p>
                        <p className="text-sm font-medium text-black dark:text-white">
                          {subscription.renewalDate}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      className="border-gray-200 dark:border-zinc-800"
                    >
                      <CreditCard className="w-4 h-4 mr-2" />
                      Manage Billing
                    </Button>
                    <Button
                      variant="outline"
                      className="border-gray-200 dark:border-zinc-800"
                    >
                      Upgrade Plan
                    </Button>
                  </div>
                </div>
              </div>

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Plan Features
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Features included in your current plan.
                  </p>
                </div>
                <div className="space-y-2">
                  {[
                    "Unlimited AI Prescriptions",
                    "Advanced Analytics & Reports",
                    "Priority Support 24/7",
                    "Multi-location Support",
                    "Custom Branding",
                    "API Access",
                  ].map((feature, index) => (
                    <div
                      key={index}
                      className="flex items-center gap-2 text-sm text-gray-900 dark:text-white"
                    >
                      <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400" />
                      {feature}
                    </div>
                  ))}
                </div>
              </div>
            </TabsContent>

            {/* Security Tab */}
            <TabsContent value="security" className="mt-0 p-0">
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Security Features
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Manage your account security settings.
                  </p>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-3">
                      <Shield className="w-5 h-5 text-gray-600 dark:text-zinc-400" />
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          Two-Factor Authentication
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          Extra security for your account
                        </p>
                      </div>
                    </div>
                    <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
                  </div>

                  <div className="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-3">
                      <Key className="w-5 h-5 text-gray-600 dark:text-zinc-400" />
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          Password
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          Last changed 10 days ago
                        </p>
                      </div>
                    </div>
                    <Button variant="outline" size="sm">
                      Change
                    </Button>
                  </div>

                  <div className="flex items-center justify-between p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-3">
                      <Mail className="w-5 h-5 text-gray-600 dark:text-zinc-400" />
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          Email Verification
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          Email address verified
                        </p>
                      </div>
                    </div>
                    <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
                  </div>
                </div>
              </div>

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Recent Security Events
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Track recent security-related activities.
                  </p>
                </div>
                <div className="space-y-3">
                  <div className="p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-start gap-3">
                      <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400 mt-0.5" />
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          2FA Enabled
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          Oct 5, 2025 at 2:30 PM
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-start gap-3">
                      <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400 mt-0.5" />
                      <div>
                        <p className="text-sm font-medium text-black dark:text-white">
                          Organization Verified
                        </p>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          Oct 1, 2025 at 11:00 AM
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* Sessions Tab */}
            <TabsContent value="sessions" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6">
                <DataTable
                  columns={sessionsColumns}
                  data={activeSessionsData}
                  searchPlaceholder="Search sessions..."
                />
              </div>
            </TabsContent>

            {/* Activity Tab */}
            <TabsContent value="activity" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6">
                <DataTable
                  columns={activityColumns}
                  data={activityLogData}
                  searchPlaceholder="Search activity..."
                />
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </>
  );
}
