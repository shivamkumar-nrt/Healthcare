"use client";

import {
  CheckCircle,
  Package,
  Sparkles,
  Calendar,
  Hash,
  Tag,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import type { FeatureEntity } from "@/services/features.service";
import { getFeatureCategoryDisplay } from "@/lib/feature-categories";
import { displayRef } from "@/lib/display-ref";

interface QuickViewFeatureProps {
  feature: FeatureEntity | null;
  open: boolean;
  onClose: () => void;
}

const formatDate = (value?: string | null) =>
  value ? new Date(value).toISOString().slice(0, 10) : "-";

export function QuickViewFeature({
  feature,
  open,
  onClose,
}: QuickViewFeatureProps) {
  if (!feature) return null;

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen">
        <SheetHeader variant="brand">
          <div className="flex items-start justify-between">
            <SheetTitle>
              {feature.title}
            </SheetTitle>
          </div>
          <SheetDescription className="sr-only">
            Quick view of feature details
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto">
          <div className="p-6 space-y-6">
            <div className="flex flex-col items-center text-center pb-6 border-b border-gray-200 dark:border-zinc-800">
              <div className="w-16 h-16 rounded-xl bg-primary/10 flex items-center justify-center mb-3">
                <Sparkles className="w-8 h-8 text-primary" />
              </div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                {feature.title}
              </h3>
              <p className="text-sm text-gray-600 dark:text-zinc-400 mb-3">
                {feature.description || "No description"}
              </p>
              <Badge
                className={
                  feature.isActive
                    ? "bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-400"
                    : "bg-gray-100 dark:bg-zinc-800 text-gray-800 dark:text-zinc-400"
                }
              >
                {feature.isActive && <CheckCircle className="w-3 h-3 mr-1" />}
                {feature.isActive ? "Active" : "Inactive"}
              </Badge>
            </div>

            <div className="grid grid-cols-1 gap-4">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Hash className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Feature ID
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white break-all">
                    {displayRef(feature.featureId)}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Tag className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Slug
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white break-all">
                    {feature.slug}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Package className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Category
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {getFeatureCategoryDisplay(feature).label}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Created Date
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {formatDate(feature.createdAt)}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
