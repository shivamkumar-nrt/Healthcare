"use client";

import { Skeleton } from "@/components/ui/skeleton";

type ProcedurePageSkeletonVariant = "detail" | "form" | "simple";

export function ProcedurePageSkeleton({
  variant = "detail",
}: {
  variant?: ProcedurePageSkeletonVariant;
}) {
  if (variant === "simple") {
    return (
      <div className="px-4 pb-6 space-y-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden p-6 space-y-4">
          <Skeleton className="h-7 w-56" />
          <div className="grid md:grid-cols-2 gap-4">
            {Array.from({ length: 8 }).map((_, index) => (
              <div key={`simple-skeleton-${index}`} className="space-y-2">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-5 w-full" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (variant === "form") {
    return (
      <div className="px-4 pb-4 space-y-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          {Array.from({ length: 3 }).map((_, sectionIndex) => (
            <div
              key={`form-section-${sectionIndex}`}
              className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800 last:border-b-0"
            >
              <div className="space-y-2">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3 w-44" />
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                {Array.from({ length: 4 }).map((_, fieldIndex) => (
                  <div key={`form-field-${sectionIndex}-${fieldIndex}`} className="space-y-2">
                    <Skeleton className="h-3 w-24" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="px-4 pb-6 space-y-4">
      <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
        <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
          <div className="flex items-center gap-4">
            <Skeleton className="h-20 w-20 rounded-full shrink-0" />
            <div className="space-y-3 flex-1">
              <Skeleton className="h-6 w-56" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-4 w-full max-w-xl" />
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-gray-200 dark:bg-zinc-800 border-b border-gray-200 dark:border-zinc-800">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={`detail-stat-${index}`} className="bg-white dark:bg-black p-4">
              <Skeleton className="h-3 w-20 mx-auto mb-2" />
              <Skeleton className="h-5 w-24 mx-auto" />
            </div>
          ))}
        </div>
        {Array.from({ length: 3 }).map((_, sectionIndex) => (
          <div
            key={`detail-section-${sectionIndex}`}
            className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800 last:border-b-0"
          >
            <div className="space-y-2">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-3 w-44" />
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
