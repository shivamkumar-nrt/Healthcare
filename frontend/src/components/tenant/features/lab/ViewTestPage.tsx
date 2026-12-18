"use client";

/* eslint-disable react/no-unescaped-entities */
// @ts-nocheck
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Edit, ArrowLeft, FlaskConical, Zap, Clock, TestTubes, Home, AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { LAB_SHIMMER_MIN_VISIBLE_MS, LabPageSkeleton } from "@/components/tenant/features/lab/LabPageSkeleton";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { labService, LabTest } from "@/services/lab.service";
import { useAuth } from "@/contexts/AuthContext";

export function ViewTestPage() {
  const { id } = useParams();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  // lab.controller.ts: PATCH tests/:id/status and PUT tests/:id are
  // tenant:diagnostics.laboratory:orders.
  const canManageTests = can("diagnostics.laboratory", "orders");
  const [test, setTest] = useState<LabTest | null>(null);
  const [tests, setTests] = useState<LabTest[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadData = async () => {
      if (typeof id !== "string") {
        setLoading(false);
        return;
      }
      const startedAt = Date.now();
      try {
        setLoading(true);
        const [detail, response] = await Promise.all([
          labService.getTestById(id),
          labService.listTests({ limit: 200 }),
        ]);
        setTest(detail);
        setTests(response.data);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load test");
      } finally {
        const remaining = LAB_SHIMMER_MIN_VISIBLE_MS - (Date.now() - startedAt);
        window.setTimeout(() => setLoading(false), Math.max(0, remaining));
      }
    };
    void loadData();
  }, [id]);

  const formatCurrency = (n: number) =>
    "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

  if (loading) {
    return <LabPageSkeleton variant="detail" />;
  }

  if (!test) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <FlaskConical className="w-12 h-12 mx-auto text-gray-200 dark:text-zinc-700 mb-3" />
          <h2 className="text-xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Test Not Found</h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">The test you're looking for doesn't exist.</p>
          <Button onClick={() => navigateTo("/lab/tests")}>
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Tests
          </Button>
        </div>
      </div>
    );
  }

  const margin = test.price - test.cost;
  const marginPct = test.price > 0 ? Math.round((margin / test.price) * 100) : 0;

  return (
    <>
      <PageHeader
        title="Test Details"
        breadcrumbs={[
          { label: "Lab & Diagnostics", onClick: () => navigateTo("/lab/dashboard") },
          { label: "Test Catalog", onClick: () => navigateTo("/lab/tests") },
          { label: test.shortName },
        ]}
        actions={canManageTests ? [
          {
            label: test.isActive ? "Deactivate" : "Activate",
            icon: Zap,
            onClick: async () => {
              try {
                const updated = await labService.updateTestStatus(test.id, !test.isActive);
                setTest(updated);
                toast.success(updated.isActive ? `${updated.shortName} activated` : `${updated.shortName} deactivated`);
              } catch (error) {
                toast.error(error instanceof Error ? error.message : "Failed to update test status");
              }
            },
            variant: "outline" as const,
          },
          {
            label: "Edit",
            icon: Edit,
            onClick: () => navigateTo(`/lab/tests/${test.id}/edit`),
            variant: "primary" as const,
          },
        ] : []}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          {/* ═══════════ Profile Header ═══════════ */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <Avatar className="w-20 h-20">
                <AvatarFallback className="text-white text-xl" style={{ backgroundColor: "var(--brand-primary)" }}>
                  <FlaskConical className="w-8 h-8" />
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2 className="text-xl text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{test.name}</h2>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge
                      variant="outline"
                      className="text-xs border-0 px-2.5 py-0.5"
                      style={{
                        backgroundColor: test.isActive ? "rgba(16,185,129,0.12)" : "rgba(107,114,128,0.12)",
                        color: test.isActive ? "#10b981" : "#6b7280",
                        fontWeight: 600,
                      }}
                    >
                      {test.isActive ? "Active" : "Inactive"}
                    </Badge>
                    {test.isPanel && (
                      <Badge variant="outline" className="text-xs border-0 px-2.5 py-0.5" style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 10%, transparent)", color: "var(--brand-primary)", fontWeight: 600 }}>
                        Panel — {test.panelTests?.length} tests
                      </Badge>
                    )}
                    <Badge variant="outline" className="text-xs border-gray-200 dark:border-zinc-700">{test.reportFormat}</Badge>
                  </div>
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400">{test.shortName} · {test.category} · {test.department}</p>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                  Created {new Date(test.createdDate + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                </p>
              </div>
              {/* Stats */}
              <div className="flex gap-3 shrink-0 flex-wrap">
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg" style={{ fontWeight: 600, color: "var(--brand-primary)" }}>{formatCurrency(test.price)}</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Price</div>
                </div>
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{formatCurrency(test.cost)}</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Cost</div>
                </div>
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg" style={{ fontWeight: 600, color: "#10b981" }}>{marginPct}%</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Margin</div>
                </div>
              </div>
            </div>
          </div>

          {/* ═══════════ Sample & Collection ═══════════ */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Sample & Collection</h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Sample requirements and collection details.</p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-3 gap-4">
                <Field label="Sample Type" value={test.sampleType} />
                <Field label="Sample Volume" value={test.sampleVolume} />
                <Field label="Container" value={test.containerType} />
              </div>
              <div className="grid md:grid-cols-3 gap-4">
                <Field label="TAT" value={test.tatHours < 24 ? `${test.tatHours} hours` : `${test.tatHours / 24} day(s)`} />
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Fasting Required</p>
                  <Badge
                    variant="outline"
                    className="text-xs border-0"
                    style={{
                      backgroundColor: test.fastingRequired ? "rgba(245,158,11,0.1)" : "rgba(16,185,129,0.1)",
                      color: test.fastingRequired ? "#f59e0b" : "#10b981",
                      fontWeight: 500,
                    }}
                  >
                    {test.fastingRequired ? "Yes" : "No"}
                  </Badge>
                </div>
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Home Collection</p>
                  <Badge
                    variant="outline"
                    className="text-xs border-0"
                    style={{
                      backgroundColor: test.homeCollection ? "rgba(16,185,129,0.1)" : "rgba(107,114,128,0.1)",
                      color: test.homeCollection ? "#10b981" : "#6b7280",
                      fontWeight: 500,
                    }}
                  >
                    {test.homeCollection ? "Available" : "Not Available"}
                  </Badge>
                </div>
              </div>
            </div>
          </div>

          {/* ═══════════ Panel Tests ═══════════ */}
          {test.isPanel && test.panelTests && (
            <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
              <div className="mb-4">
                <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Included Tests ({test.panelTests.length})</h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Tests bundled in this panel package.</p>
              </div>
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                <div className="grid grid-cols-[40px_1fr_120px_100px_80px] px-4 py-2.5 bg-gray-50 dark:bg-zinc-900/50 border-b border-gray-200 dark:border-zinc-800">
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>#</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Test</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Category</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-right" style={{ fontWeight: 600 }}>Price</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-center" style={{ fontWeight: 600 }}>TAT</span>
                </div>
                {test.panelTests.map((tid, idx) => {
                  const pt = tests.find((lt) => lt.id === tid);
                  if (!pt) return null;
                  return (
                    <div
                      key={tid}
                      className="grid grid-cols-[40px_1fr_120px_100px_80px] px-4 py-3 items-center hover:bg-gray-50 dark:hover:bg-zinc-900/30 cursor-pointer transition-colors border-b border-gray-100 dark:border-zinc-800 last:border-0"
                      onClick={() => navigateTo(`/lab/tests/${tid}`)}
                    >
                      <span className="text-xs text-gray-400 dark:text-zinc-500">{idx + 1}</span>
                      <div className="min-w-0">
                        <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{pt.name}</p>
                        <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{pt.shortName}</p>
                      </div>
                      <span className="text-xs text-gray-600 dark:text-zinc-300">{pt.category}</span>
                      <span className="text-xs text-right text-gray-600 dark:text-zinc-300">{formatCurrency(pt.price)}</span>
                      <span className="text-xs text-center text-gray-600 dark:text-zinc-300">{pt.tatHours}h</span>
                    </div>
                  );
                })}
              </div>
              {/* Panel savings */}
              <div className="mt-3 flex items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
                <span>Individual total: {formatCurrency(test.panelTests.reduce((s, tid) => s + (tests.find((t) => t.id === tid)?.price || 0), 0))}</span>
                <span>·</span>
                <span style={{ color: "#10b981", fontWeight: 600 }}>
                  Save {formatCurrency(test.panelTests.reduce((s, tid) => s + (tests.find((t) => t.id === tid)?.price || 0), 0) - test.price)}
                </span>
              </div>
            </div>
          )}

          {/* ═══════════ Parameters ═══════════ */}
          {!test.isPanel && test.parameters.length > 0 && (
            <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
              <div className="mb-4">
                <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Parameters ({test.parameters.length})</h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Measurable values with reference ranges.</p>
              </div>
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                <div className="grid grid-cols-[40px_1fr_80px_1fr_1fr] px-4 py-2.5 bg-gray-50 dark:bg-zinc-900/50 border-b border-gray-200 dark:border-zinc-800">
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>#</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Parameter</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Unit</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Ref Range (M)</span>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Ref Range (F)</span>
                </div>
                {test.parameters.map((p, idx) => (
                  <div key={idx} className="grid grid-cols-[40px_1fr_80px_1fr_1fr] px-4 py-3 items-center border-b border-gray-100 dark:border-zinc-800 last:border-0">
                    <span className="text-xs text-gray-400 dark:text-zinc-500">{idx + 1}</span>
                    <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{p.name}</span>
                    <span className="text-xs text-gray-500 dark:text-zinc-400">{p.unit || "—"}</span>
                    <span className="text-xs text-gray-600 dark:text-zinc-300">{p.refRangeMale}</span>
                    <span className="text-xs text-gray-600 dark:text-zinc-300">{p.refRangeFemale}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ═══════════ Instructions ═══════════ */}
          {test.instructions && (
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
              <div>
                <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Patient Instructions</h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Preparation guidelines for the patient.</p>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900/50 border border-gray-200 dark:border-zinc-800">
                <p className="text-sm text-gray-700 dark:text-zinc-300 leading-relaxed">{test.instructions}</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">{label}</p>
      <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{value}</p>
    </div>
  );
}





