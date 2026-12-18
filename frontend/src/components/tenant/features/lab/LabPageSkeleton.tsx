"use client";

import { Skeleton } from "@/components/ui/skeleton";

type LabPageSkeletonVariant = "dashboard" | "form" | "detail" | "list";

export const LAB_SHIMMER_MIN_VISIBLE_MS = 450;

export function LabPageSkeleton({
  variant = "detail",
}: {
  variant?: LabPageSkeletonVariant;
}) {
  if (variant === "dashboard") {
    return (
      <div className="px-4 pb-6 space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <div
              key={`lab-dashboard-metric-${index}`}
              className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5"
            >
              <div className="flex items-center justify-between mb-3">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-8 w-8 rounded-lg" />
              </div>
              <Skeleton className="h-7 w-16 mb-2" />
              <Skeleton className="h-3 w-28" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={`lab-dashboard-small-${index}`} className="h-16 w-full" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Skeleton className="h-[290px] lg:col-span-2 w-full" />
          <Skeleton className="h-[290px] w-full" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Skeleton className="h-[330px] w-full" />
          <Skeleton className="h-[330px] w-full" />
        </div>
      </div>
    );
  }

  if (variant === "form") {
    return (
      <div className="px-4 pb-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          {Array.from({ length: 5 }).map((_, sectionIndex) => (
            <div
              key={`lab-form-skeleton-${sectionIndex}`}
              className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800 last:border-b-0"
            >
              <div className="space-y-2">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3 w-52" />
              </div>
              <div className="space-y-3">
                <div className="grid md:grid-cols-2 gap-4">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
                <Skeleton className="h-10 w-full" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (variant === "list") {
    return (
      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={`lab-list-stat-${index}`} className="h-[62px] w-full" />
          ))}
        </div>
        <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black overflow-hidden">
          <div className="hidden md:grid grid-cols-[1.5fr_1fr_1fr_1fr_1fr_56px] gap-3 bg-gray-50 dark:bg-zinc-900 px-3 py-3 border-b border-gray-200 dark:border-zinc-800">
            {Array.from({ length: 6 }).map((_, index) => (
              <Skeleton key={`lab-list-head-${index}`} className="h-3 w-full" />
            ))}
          </div>
          <div className="hidden md:block divide-y divide-gray-100 dark:divide-zinc-800">
            {Array.from({ length: 8 }).map((_, rowIndex) => (
              <div
                key={`lab-list-row-${rowIndex}`}
                className="grid grid-cols-[1.5fr_1fr_1fr_1fr_1fr_56px] gap-3 px-3 py-3 items-center"
              >
                <div className="space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-24" />
                </div>
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-6 w-20" />
                <Skeleton className="h-7 w-7 rounded" />
              </div>
            ))}
          </div>
          <div className="md:hidden space-y-3 p-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div
                key={`lab-list-mobile-${index}`}
                className="rounded-lg border border-gray-200 dark:border-zinc-800 p-3 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-2 flex-1">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-3 w-28" />
                  </div>
                  <Skeleton className="h-5 w-16" />
                </div>
                <Skeleton className="h-3 w-full" />
              </div>
            ))}
          </div>
          <div className="hidden md:flex items-center justify-between px-4 py-3 border-t border-gray-200 dark:border-zinc-800">
            <Skeleton className="h-4 w-24" />
            <div className="flex items-center gap-3">
              <Skeleton className="h-8 w-20" />
              <Skeleton className="h-8 w-24" />
              <Skeleton className="h-8 w-24" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="px-4 pb-4">
      <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
        <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
          <div className="flex flex-col md:flex-row md:items-center gap-4">
            <Skeleton className="h-20 w-20 rounded-full shrink-0" />
            <div className="space-y-3 flex-1">
              <Skeleton className="h-6 w-56" />
              <Skeleton className="h-4 w-72" />
              <Skeleton className="h-3 w-48" />
            </div>
            <div className="flex gap-3">
              <Skeleton className="h-14 w-24" />
              <Skeleton className="h-14 w-24" />
              <Skeleton className="h-14 w-24" />
            </div>
          </div>
        </div>
        {Array.from({ length: 4 }).map((_, sectionIndex) => (
          <div
            key={`lab-detail-skeleton-${sectionIndex}`}
            className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800 last:border-b-0"
          >
            <div className="space-y-2">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3 w-48" />
            </div>
            <div className="space-y-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
