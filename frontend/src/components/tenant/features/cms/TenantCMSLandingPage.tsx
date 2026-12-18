"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Layout,
  Megaphone,
  Heart,
  Shield,
  MessageSquareQuote,
  Edit,
  Eye,
  ExternalLink,
  GripVertical,
  MoreHorizontal,
  EyeOff,
  Stethoscope,
} from "lucide-react";
import { ColumnDef, Table } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Card } from "@/components/ui/card";
import { toast } from "sonner";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { getCmsLandingActionVisibility } from "@/components/tenant/features/cms/cms-permission-actions";
import {
  DEFAULT_CMS_LANDING,
  cmsLandingService,
  type CmsLandingResponse,
  type CmsLandingSectionKey,
} from "@/services/cms-landing.service";

interface SectionRow {
  id: CmsLandingSectionKey;
  order: number;
  label: string;
  icon: any;
  description: string;
  enabled: boolean;
  itemCount?: number;
  preview: string;
}

function buildSectionRows(landing: CmsLandingResponse): SectionRow[] {
  const sectionByKey = Object.fromEntries(
    landing.sections.map((section) => [section.sectionKey, section]),
  );
  const hero = (sectionByKey.hero?.content ?? {}) as any;
  const services = (sectionByKey.services?.content ?? {}) as any;
  const doctors = (sectionByKey.doctors?.content ?? {}) as any;
  const about = (sectionByKey.about?.content ?? {}) as any;
  const testimonials = (sectionByKey.testimonials?.content ?? {}) as any;
  const cta = (sectionByKey.cta?.content ?? {}) as any;

  const rows: SectionRow[] = [
    {
      id: "hero",
      order: sectionByKey.hero?.sortOrder ?? 1,
      label: "Hero Section",
      icon: Layout,
      description: "Main banner with headline, subtitle, CTA buttons, and quick stats.",
      enabled: sectionByKey.hero?.enabled ?? true,
      preview: `"${hero.title ?? ""} ${hero.titleHighlight ?? ""}" — ${(hero.stats ?? []).length} stats`,
    },
    {
      id: "services",
      order: sectionByKey.services?.sortOrder ?? 2,
      label: "Services / Departments",
      icon: Heart,
      description: "Showcase your clinic departments and medical specialties.",
      enabled: sectionByKey.services?.enabled ?? true,
      itemCount: (services.items ?? []).length,
      preview: (services.items ?? []).map((item: any) => item.name).join(", "),
    },
    {
      id: "doctors",
      order: sectionByKey.doctors?.sortOrder ?? 3,
      label: "Doctors",
      icon: Stethoscope,
      description: "Feature doctors shown on the public landing page.",
      enabled: sectionByKey.doctors?.enabled ?? true,
      itemCount: (doctors.featuredDoctorIds ?? []).length,
      preview: `"${doctors.title ?? "Meet Our Experts"}"`,
    },
    {
      id: "about",
      order: sectionByKey.about?.sortOrder ?? 4,
      label: "About / Why Choose Us",
      icon: Shield,
      description: "Highlight your clinic's strengths and key differentiators.",
      enabled: sectionByKey.about?.enabled ?? true,
      itemCount: (about.features ?? []).length,
      preview: `"${about.title ?? ""}"`,
    },
    {
      id: "testimonials",
      order: sectionByKey.testimonials?.sortOrder ?? 5,
      label: "Testimonials",
      icon: MessageSquareQuote,
      description: "Patient reviews and testimonials to build trust.",
      enabled: sectionByKey.testimonials?.enabled ?? true,
      itemCount: (testimonials.items ?? []).length,
      preview: (testimonials.items ?? []).map((item: any) => item.name).join(", "),
    },
    {
      id: "cta",
      order: sectionByKey.cta?.sortOrder ?? 6,
      label: "Call to Action",
      icon: Megaphone,
      description: "Bottom banner encouraging visitors to book an appointment.",
      enabled: sectionByKey.cta?.enabled ?? true,
      preview: `"${cta.title ?? ""}"`,
    },
  ];
  return rows.sort((a, b) => a.order - b.order);
}

export function TenantCMSLandingPage() {
  const { activeTab, isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const actionVisibility = useMemo(
    () => getCmsLandingActionVisibility(can),
    [can],
  );
  const [sections, setSections] = useState<SectionRow[]>(() =>
    buildSectionRows(DEFAULT_CMS_LANDING),
  );
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [, setTable] = useState<Table<SectionRow> | null>(null);

  useEffect(() => {
    let mounted = true;
    cmsLandingService
      .getLanding()
      .then((landing) => {
        if (mounted) setSections(buildSectionRows(landing));
      })
      .catch((error) => {
        const message =
          error instanceof Error
            ? error.message
            : "Failed to load CMS landing sections";
        if (mounted) {
          setLoadError(message);
          setSections(buildSectionRows(DEFAULT_CMS_LANDING));
        }
        toast.error(message);
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const toggleSection = useCallback(
    (id: CmsLandingSectionKey) => {
      const current = sections.find((section) => section.id === id);
      if (!current) return;
      const enabled = !current.enabled;
      setSections((prev) =>
        prev.map((section) =>
          section.id === id ? { ...section, enabled } : section,
        ),
      );
      const toastId = toast.loading(
        enabled ? "Enabling section..." : "Disabling section...",
      );
      cmsLandingService
        .updateVisibility(id, enabled)
        .then(() => {
          toast.success("Section visibility updated", { id: toastId });
        })
        .catch((error) => {
          setSections((prev) =>
            prev.map((section) =>
              section.id === id
                ? { ...section, enabled: current.enabled }
                : section,
            ),
          );
          toast.error(
            error instanceof Error
              ? error.message
              : "Failed to update section visibility",
            { id: toastId },
          );
        });
    },
    [sections],
  );

  const columns: ColumnDef<SectionRow>[] = useMemo(
    () => [
      {
        accessorKey: "order",
        header: "#",
        size: 60,
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <GripVertical className="w-3.5 h-3.5 text-gray-300 dark:text-zinc-700 cursor-grab" />
            <span className="text-sm text-gray-400 dark:text-zinc-600" style={{ fontWeight: 600 }}>
              {String(row.original.order).padStart(2, "0")}
            </span>
          </div>
        ),
      },
      {
        accessorKey: "label",
        header: "Section",
        cell: ({ row }) => {
          const Icon = row.original.icon;
          return (
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center flex-shrink-0">
                <Icon className="w-4.5 h-4.5 text-[var(--brand-primary)]" />
              </div>
              <div className="min-w-0">
                <p className="text-sm text-gray-900 dark:text-white whitespace-nowrap" style={{ fontWeight: 600 }}>
                  {row.original.label}
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-500 whitespace-nowrap">
                  {row.original.description}
                </p>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "enabled",
        header: "Visibility",
        size: 100,
        cell: ({ row }) => (
          <Badge
            className={
              row.original.enabled
                ? "bg-green-500/10 text-green-500 border-green-500/20 text-[0.625rem] px-1.5 py-0"
                : "bg-gray-500/10 text-gray-500 border-gray-500/20 text-[0.625rem] px-1.5 py-0"
            }
          >
            {row.original.enabled ? "Visible" : "Hidden"}
          </Badge>
        ),
      },
      {
        accessorKey: "itemCount",
        header: "Items",
        size: 80,
        cell: ({ row }) =>
          row.original.itemCount !== undefined ? (
            <Badge className="bg-gray-100 dark:bg-zinc-900 text-gray-600 dark:text-zinc-400 border-gray-200 dark:border-zinc-800 text-[0.625rem] px-1.5 py-0">
              {row.original.itemCount} items
            </Badge>
          ) : (
            <span className="text-sm text-gray-400 dark:text-zinc-600">—</span>
          ),
      },
      {
        accessorKey: "preview",
        header: "Preview",
        cell: ({ row }) => (
          <p className="text-sm text-gray-600 dark:text-zinc-400 truncate max-w-[260px]">
            {row.original.preview}
          </p>
        ),
      },
      {
        id: "actions",
        header: "",
        size: 60,
        cell: ({ row }) => (
          <div className="flex items-center justify-end">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-900"
                  onClick={(e) => e.stopPropagation()}
                >
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48 bg-white dark:bg-black border-gray-200 dark:border-zinc-800">
                {actionVisibility.canEditContent && (
                  <DropdownMenuItem
                    onClick={(e) => {
                      e.stopPropagation();
                      navigateTo(`/cms/landing-page/${row.original.id}/edit`);
                    }}
                    className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
                  >
                    <Edit className="w-4 h-4 mr-2" />
                    Edit Content
                  </DropdownMenuItem>
                )}
                {actionVisibility.canToggleSection && (
                  <DropdownMenuItem
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSection(row.original.id);
                    }}
                    className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
                  >
                    {row.original.enabled ? (
                      <>
                        <EyeOff className="w-4 h-4 mr-2" />
                        Disable Section
                      </>
                    ) : (
                      <>
                        <Eye className="w-4 h-4 mr-2" />
                        Enable Section
                      </>
                    )}
                  </DropdownMenuItem>
                )}
                {actionVisibility.canPreviewSite && (
                  <DropdownMenuItem
                    onClick={(e) => {
                      e.stopPropagation();
                      window.open("/", "_blank");
                    }}
                    className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
                  >
                    <ExternalLink className="w-4 h-4 mr-2" />
                    Preview on Site
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ),
      },
    ],
    [actionVisibility, navigateTo, toggleSection],
  );

  return (
    <>
      <PageHeader
        title={activeTab?.label || "Landing Page"}
        breadcrumbs={[
          { label: "CMS", onClick: () => console.log("CMS") },
          { label: activeTab?.label || "Landing Page" },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="border-gray-200 dark:border-zinc-800"
              onClick={() => window.open("/", "_blank")}
            >
              <Eye className="w-4 h-4 mr-1.5" />
              Preview Site
            </Button>
          </div>
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        {loadError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
            {loadError}
          </div>
        )}
        {isLoading && (
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">
            Loading CMS landing sections...
          </div>
        )}

        <div className="flex items-start gap-3 px-4 py-3 rounded-lg bg-[var(--brand-primary)]/5 border border-[var(--brand-primary)]/20">
          <Layout className="w-5 h-5 text-[var(--brand-primary)] mt-0.5 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              Manage your clinic&apos;s public landing page
            </p>
            <p className="text-xs text-gray-600 dark:text-zinc-400 mt-0.5">
              Edit content for each section of your public-facing clinic website. Toggle sections on/off, reorder, and customize the content to match your brand.
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="flex-shrink-0 text-[var(--brand-primary)] hover:text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/10"
            onClick={() => window.open("/", "_blank")}
          >
            <ExternalLink className="w-3.5 h-3.5 mr-1" />
            Visit Site
          </Button>
        </div>

        <DataTable
          columns={columns}
          data={sections}
          onTableReady={setTable}
          onRowClick={(row) => {
            if (actionVisibility.canEditContent) {
              navigateTo(`/cms/landing-page/${row.id}/edit`);
            }
          }}
          mobileCard={(row) => {
            const SectionIcon = row.icon;
            return (
              <Card
                className={`p-3 transition-colors ${
                  actionVisibility.canEditContent
                    ? "cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900/50"
                    : ""
                }`}
                onClick={() => {
                  if (actionVisibility.canEditContent) {
                    navigateTo(`/cms/landing-page/${row.id}/edit`);
                  }
                }}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div
                      className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                      style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 10%, transparent)" }}
                    >
                      <SectionIcon className="w-4 h-4" style={{ color: "var(--brand-primary)" }} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{row.label}</p>
                      <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 truncate">{row.description}</p>
                    </div>
                  </div>
                  <Badge
                    className="text-[0.625rem] border-0 px-1.5 py-0 shrink-0"
                    style={{
                      backgroundColor: row.enabled ? "rgba(16,185,129,0.12)" : "rgba(107,114,128,0.12)",
                      color: row.enabled ? "#10b981" : "#6b7280",
                      fontWeight: 500,
                    }}
                  >
                    {row.enabled ? "Enabled" : "Disabled"}
                  </Badge>
                </div>
                {row.itemCount !== undefined && (
                  <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 ml-[42px]">{row.itemCount} items</p>
                )}
              </Card>
            );
          }}
          emptyState={
            <div className="text-center py-12">
              <Layout className="w-10 h-10 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-sm text-gray-500 dark:text-zinc-500">No sections found</p>
            </div>
          }
        />
      </div>
    </>
  );
}
