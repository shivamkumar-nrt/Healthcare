"use client";

import { Building2, Users, HardDrive, Calendar, Mail, Phone, Globe, Briefcase, MapPin, CreditCard } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription } from "@/components/ui/sheet";

interface Tenant {
  id: string;
  name: string;
  domain: string;
  status: string;
  plan: string;
  users: number;
  storage: string;
  createdDate: string;
  lastActive: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  industry: string;
  country: string;
  billingEmail: string;
}

interface QuickViewTenantProps {
  tenant: Tenant | null;
  open: boolean;
  onClose: () => void;
  onViewFull: (tenantId: string) => void;
}

export function QuickViewTenant({ tenant, open, onClose, onViewFull }: QuickViewTenantProps) {
  if (!tenant) return null;

  const getStatusBadge = (status: string) => {
    const variants: Record<string, { variant: "default" | "secondary" | "destructive" | "outline"; className: string }> = {
      active: { variant: "default", className: "bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20" },
      trial: { variant: "secondary", className: "bg-blue-500/10 text-blue-600 dark:text-blue-400 hover:bg-blue-500/20" },
      suspended: { variant: "destructive", className: "bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20" },
    };
    return variants[status] || variants.active;
  };

  const badgeConfig = getStatusBadge(tenant.status);

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen">
        {/* Fixed Header */}
        <SheetHeader variant="brand">
          <div className="flex items-start justify-between">
            <SheetTitle>
              {tenant.name}
            </SheetTitle>
          </div>
          <SheetDescription className="sr-only">
            Quick view of tenant details
          </SheetDescription>
        </SheetHeader>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto">
          <div className="p-6 space-y-6">
            {/* Tenant Profile - Centered */}
            <div className="flex flex-col items-center text-center pb-6 border-b border-gray-200 dark:border-zinc-800">
              <div className="w-20 h-20 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center mb-3">
                <Building2 className="w-10 h-10 text-[var(--brand-primary)]" />
              </div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                {tenant.name}
              </h3>
              <p className="text-sm text-gray-600 dark:text-zinc-400 mb-3">
                {tenant.domain}
              </p>
              <Badge variant={badgeConfig.variant} className={badgeConfig.className}>
                {tenant.status.charAt(0).toUpperCase() + tenant.status.slice(1)}
              </Badge>
            </div>

            {/* Stats Cards */}
            <div className="grid grid-cols-2 gap-3 pb-6 border-b border-gray-200 dark:border-zinc-800">
              <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                <div className="flex items-center gap-2 mb-1">
                  <Users className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  <span className="text-xs text-gray-600 dark:text-zinc-400">Users</span>
                </div>
                <p className="text-xl font-semibold text-gray-900 dark:text-white">
                  {tenant.users}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                <div className="flex items-center gap-2 mb-1">
                  <HardDrive className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  <span className="text-xs text-gray-600 dark:text-zinc-400">Storage</span>
                </div>
                <p className="text-xl font-semibold text-gray-900 dark:text-white">
                  {tenant.storage}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                <div className="flex items-center gap-2 mb-1">
                  <CreditCard className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  <span className="text-xs text-gray-600 dark:text-zinc-400">Plan</span>
                </div>
                <p className="text-base font-semibold text-gray-900 dark:text-white">
                  {tenant.plan}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                <div className="flex items-center gap-2 mb-1">
                  <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  <span className="text-xs text-gray-600 dark:text-zinc-400">Last Active</span>
                </div>
                <p className="text-base font-semibold text-gray-900 dark:text-white">
                  {tenant.lastActive}
                </p>
              </div>
            </div>

            {/* Information Sections */}
            <div className="space-y-4">
              {/* Contact Name */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Users className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Contact Name
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {tenant.contactName}
                  </p>
                </div>
              </div>

              {/* Contact Email */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Mail className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Contact Email
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white break-all">
                    {tenant.contactEmail}
                  </p>
                </div>
              </div>

              {/* Phone */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Phone className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Phone Number
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {tenant.contactPhone}
                  </p>
                </div>
              </div>

              {/* Billing Email */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <CreditCard className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Billing Email
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white break-all">
                    {tenant.billingEmail}
                  </p>
                </div>
              </div>

              {/* Industry */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Briefcase className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Industry
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {tenant.industry}
                  </p>
                </div>
              </div>

              {/* Country */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <MapPin className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Country
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {tenant.country}
                  </p>
                </div>
              </div>

              {/* Created Date */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Created Date
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {tenant.createdDate}
                  </p>
                </div>
              </div>

              {/* Domain */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Globe className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Domain
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white break-all">
                    {tenant.domain}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Fixed Bottom Button */}
        <div className="flex-shrink-0 px-6 py-4 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
          <Button
            className="w-full"
            variant="outline"
            onClick={() => onViewFull(tenant.id)}
          >
            View Full Details
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
