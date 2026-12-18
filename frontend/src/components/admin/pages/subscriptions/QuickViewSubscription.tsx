"use client";

import { CheckCircle, Calendar, DollarSign, TrendingUp, Package, CreditCard, RefreshCw, XCircle, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription } from "@/components/ui/sheet";
import { formatCurrencyAmount } from "@/lib/currency-format";
import { displayRef } from "@/lib/display-ref";

interface Subscription {
  id: string;
  subscriptionId: string;
  tenantName: string;
  tenantId: string;
  planName: string;
  planId: string;
  planColor: string;
  startDate: string;
  endDate: string;
  status: string;
  amount: number;
  currency: string;
  billingCycle: string;
  paymentStatus: string;
  autoRenew: boolean;
  createdDate: string;
  nextBillingDate: string;
}

interface QuickViewSubscriptionProps {
  subscription: Subscription | null;
  open: boolean;
  onClose: () => void;
  onViewFull: (subscriptionId: string) => void;
}

export function QuickViewSubscription({ subscription, open, onClose, onViewFull }: QuickViewSubscriptionProps) {
  if (!subscription) return null;

  const formatDate = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };

  const getStatusBadge = (status: string) => {
    const variants: Record<string, { className: string }> = {
      active: { className: "bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20" },
      expired: { className: "bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20" },
      cancelled: { className: "bg-gray-500/10 text-gray-600 dark:text-gray-400 hover:bg-gray-500/20" },
      trial: { className: "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400 hover:bg-yellow-500/20" },
    };
    return variants[status] || variants.active;
  };

  const getPaymentStatusBadge = (status: string) => {
    const variants: Record<string, { className: string }> = {
      paid: { className: "bg-green-500/10 text-green-600 dark:text-green-400" },
      pending: { className: "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400" },
      failed: { className: "bg-red-500/10 text-red-600 dark:text-red-400" },
    };
    return variants[status] || variants.pending;
  };

  const statusBadge = getStatusBadge(subscription.status);
  const paymentBadge = getPaymentStatusBadge(subscription.paymentStatus);

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen">
        {/* Fixed Header */}
        <SheetHeader variant="brand">
          <div className="flex items-start justify-between">
            <SheetTitle>
              {displayRef(subscription.subscriptionId)}
            </SheetTitle>
          </div>
          <SheetDescription className="sr-only">
            Quick view of subscription details
          </SheetDescription>
        </SheetHeader>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto">
          <div className="p-6 space-y-6">
            {/* Subscription Header */}
            <div className="flex flex-col items-center text-center pb-6 border-b border-gray-200 dark:border-zinc-800">
              <div
                className="w-16 h-16 rounded-xl flex items-center justify-center mb-3 text-white font-bold text-2xl"
                style={{ backgroundColor: subscription.planColor }}
              >
                {subscription.planName.charAt(0)}
              </div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                {subscription.tenantName}
              </h3>
              <p className="text-sm text-gray-600 dark:text-zinc-400 mb-3">
                {subscription.planName} Plan
              </p>
              <div className="flex items-center gap-2">
                <Badge className={statusBadge.className}>
                  {subscription.status === "active" && <CheckCircle className="w-3 h-3 mr-1" />}
                  {subscription.status === "expired" && <XCircle className="w-3 h-3 mr-1" />}
                  {subscription.status === "trial" && <Clock className="w-3 h-3 mr-1" />}
                  {subscription.status.charAt(0).toUpperCase() + subscription.status.slice(1)}
                </Badge>
                <Badge className={paymentBadge.className}>
                  <CreditCard className="w-3 h-3 mr-1" />
                  {subscription.paymentStatus.charAt(0).toUpperCase() + subscription.paymentStatus.slice(1)}
                </Badge>
              </div>
            </div>

            {/* Key Information */}
            <div className="grid grid-cols-2 gap-4">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <DollarSign className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Amount
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {formatCurrencyAmount(subscription.amount, subscription.currency)} / {subscription.billingCycle}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <RefreshCw className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Auto Renew
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {subscription.autoRenew ? "Enabled" : "Disabled"}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Start Date
                  </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                    {formatDate(subscription.startDate)}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    End Date
                  </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                    {formatDate(subscription.endDate)}
                  </p>
                </div>
              </div>
            </div>

            {/* Additional Details */}
            <div className="pt-6 border-t border-gray-200 dark:border-zinc-800">
              <h4 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">
                Subscription Details
              </h4>

              <div className="grid grid-cols-2 gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Package className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Subscription ID
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {displayRef(subscription.subscriptionId)}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <TrendingUp className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Next Billing
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {formatDate(subscription.nextBillingDate)}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3 col-span-2">
                  <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Created Date
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {formatDate(subscription.createdDate)}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Fixed Footer */}
        <div className="p-6 border-t border-gray-200 dark:border-zinc-800 flex-shrink-0 bg-white dark:bg-black">
          <Button
            className="w-full bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white"
            onClick={() => onViewFull(subscription.id)}
          >
            View Full Details
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
