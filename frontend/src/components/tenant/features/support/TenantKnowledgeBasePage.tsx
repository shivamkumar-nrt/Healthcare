"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useState } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  Search,
  BookOpen,
  Eye,
  ThumbsUp,
  ChevronRight,
  Rocket,
  Users,
  CreditCard,
  Wrench,
  Shield,
  AlertTriangle,
  Clock,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import {
  knowledgeBaseService,
  type KnowledgeBaseArticleItem,
} from "@/services/knowledge-base.service";
import { toast } from "sonner";

const categoryConfig: Record<
  string,
  { label: string; color: string; bg: string; icon: any }
> = {
  getting_started: { label: "Getting Started", color: "#3b82f6", bg: "rgba(59,130,246,0.10)", icon: Rocket },
  user_management: { label: "User Management", color: "#8b5cf6", bg: "rgba(139,92,246,0.10)", icon: Users },
  billing: { label: "Billing", color: "#10b981", bg: "rgba(16,185,129,0.10)", icon: CreditCard },
  technical: { label: "Technical", color: "#6366f1", bg: "rgba(99,102,241,0.10)", icon: Wrench },
  security: { label: "Security", color: "#ef4444", bg: "rgba(239,68,68,0.10)", icon: Shield },
  troubleshooting: { label: "Troubleshooting", color: "#f59e0b", bg: "rgba(245,158,11,0.10)", icon: AlertTriangle },
};

function getCategory(category: string) {
  return categoryConfig[category] ?? {
    label: category.replace(/_/g, " "),
    color: "#6b7280",
    bg: "rgba(107,114,128,0.10)",
    icon: BookOpen,
  };
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function TenantKnowledgeBasePage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canCreateTicket = can("support_ticket", "create");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [articles, setArticles] = useState<KnowledgeBaseArticleItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    knowledgeBaseService
      .getArticles(
        {
          search: searchQuery,
          category: selectedCategory ?? "all",
          status: "published",
        },
        { page: 1, pageSize: 100 },
      )
      .then((response) => {
        if (active) setArticles(response.data);
      })
      .catch((error) => toast.error(error.message || "Unable to load articles"))
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [searchQuery, selectedCategory]);

  const categoryCounts = useMemo(() => {
    return articles.reduce<Record<string, number>>((acc, article) => {
      acc[article.category] = (acc[article.category] || 0) + 1;
      return acc;
    }, {});
  }, [articles]);

  return (
    <>
      <PageHeader
        title="Knowledge Base"
        breadcrumbs={[
          { label: "Support", onClick: () => navigateTo("/support/tickets") },
          { label: "Knowledge Base" },
        ]}
        actions={[]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <div className="px-4 md:px-6 py-5 border-b border-gray-200 dark:border-zinc-800">
            <div className="max-w-xl mx-auto text-center mb-4">
              <h2 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                How can we help you?
              </h2>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                Search our knowledge base for guides, tutorials, and troubleshooting articles.
              </p>
            </div>
            <div className="max-w-xl mx-auto relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <Input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search articles..." className="pl-9 h-10" />
            </div>
          </div>

          <div className="px-4 md:px-6 py-3 border-b border-gray-200 dark:border-zinc-800 overflow-x-auto">
            <div className="flex items-center gap-2 min-w-max">
              <button
                onClick={() => setSelectedCategory(null)}
                className={`px-3 py-1.5 rounded-md text-xs transition-colors ${
                  !selectedCategory ? "text-white" : "text-gray-600 dark:text-zinc-400 bg-gray-100 dark:bg-zinc-800 hover:bg-gray-200 dark:hover:bg-zinc-700"
                }`}
                style={!selectedCategory ? { backgroundColor: "var(--brand-primary)", fontWeight: 500 } : { fontWeight: 500 }}
              >
                All ({articles.length})
              </button>
              {Object.entries(categoryCounts).map(([key, count]) => {
                const cfg = getCategory(key);
                const CatIcon = cfg.icon;
                const isActive = selectedCategory === key;
                return (
                  <button
                    key={key}
                    onClick={() => setSelectedCategory(isActive ? null : key)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs transition-colors ${
                      isActive ? "border" : "text-gray-600 dark:text-zinc-400 bg-gray-100 dark:bg-zinc-800 hover:bg-gray-200 dark:hover:bg-zinc-700"
                    }`}
                    style={isActive ? { backgroundColor: cfg.bg, color: cfg.color, borderColor: `${cfg.color}30`, fontWeight: 500 } : { fontWeight: 500 }}
                  >
                    <CatIcon className="w-3 h-3" />
                    {cfg.label} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          <div className="divide-y divide-gray-100 dark:divide-zinc-800">
            {articles.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <BookOpen className="w-10 h-10 mx-auto mb-3 text-gray-300 dark:text-zinc-600" />
                <p className="text-sm text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>
                  {isLoading ? "Loading articles..." : "No articles found"}
                </p>
                <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                  Try adjusting your search or category filter.
                </p>
              </div>
            ) : (
              articles.map((article) => {
                const cat = getCategory(article.category);
                const CatIcon = cat.icon;
                const helpfulPct =
                  article.helpfulCount + article.notHelpfulCount > 0
                    ? Math.round((article.helpfulCount / (article.helpfulCount + article.notHelpfulCount)) * 100)
                    : 0;
                return (
                  <button key={article.id} onClick={() => navigateTo(`/support/knowledge-base/${article.id}`)} className="w-full text-left px-4 md:px-6 py-4 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors group">
                    <div className="flex items-start gap-3">
                      <span className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5" style={{ backgroundColor: cat.bg }}>
                        <CatIcon className="w-4 h-4" style={{ color: cat.color }} />
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <h3 className="text-sm text-gray-900 dark:text-white mb-1 group-hover:text-[var(--brand-primary)] transition-colors" style={{ fontWeight: 500 }}>
                              {article.title}
                            </h3>
                            <p className="text-xs text-gray-500 dark:text-zinc-400 leading-relaxed line-clamp-2">{article.excerpt}</p>
                          </div>
                          <ChevronRight className="w-4 h-4 text-gray-300 dark:text-zinc-600 shrink-0 mt-0.5 group-hover:text-[var(--brand-primary)] transition-colors" />
                        </div>
                        <div className="flex flex-wrap items-center gap-3 mt-2">
                          <Badge className="text-[0.625rem] border-0 px-1.5 py-0" style={{ backgroundColor: cat.bg, color: cat.color, fontWeight: 500 }}>
                            {cat.label}
                          </Badge>
                          <span className="flex items-center gap-1 text-[0.625rem] text-gray-400 dark:text-zinc-500">
                            <Eye className="w-3 h-3" /> {article.viewsCount.toLocaleString()}
                          </span>
                          <span className="flex items-center gap-1 text-[0.625rem] text-gray-400 dark:text-zinc-500">
                            <ThumbsUp className="w-3 h-3" /> {helpfulPct}% helpful
                          </span>
                          <span className="flex items-center gap-1 text-[0.625rem] text-gray-400 dark:text-zinc-500">
                            <Clock className="w-3 h-3" /> {formatDate(article.updatedAt)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="px-4 md:px-6 py-3 border-t border-gray-200 dark:border-zinc-800 text-center">
            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
              {articles.length} article{articles.length !== 1 ? "s" : ""} found
              {selectedCategory && ` in ${getCategory(selectedCategory).label}`}
              {canCreateTicket && (
                <>
                  {" "}- Can&apos;t find what you need?{" "}
                  <button onClick={() => navigateTo("/support/tickets/create")} className="text-[var(--brand-primary)] hover:underline" style={{ fontWeight: 500 }}>
                    Create a support ticket
                  </button>
                </>
              )}
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
