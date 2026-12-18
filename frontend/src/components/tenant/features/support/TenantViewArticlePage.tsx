"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  ArrowLeft,
  ThumbsUp,
  ThumbsDown,
  Eye,
  Clock,
  User,
  BookOpen,
  Rocket,
  Users,
  CreditCard,
  Wrench,
  Shield,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { toast } from "sonner";
import {
  knowledgeBaseService,
  type KnowledgeBaseArticleItem,
} from "@/services/knowledge-base.service";

const categoryConfig: Record<string, { label: string; color: string; bg: string; icon: any }> = {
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

export function TenantViewArticlePage() {
  const params = useParams<{ id?: string }>();
  const id = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canCreateTicket = can("support_ticket", "create");

  const [article, setArticle] = useState<KnowledgeBaseArticleItem | null>(null);
  const [relatedArticles, setRelatedArticles] = useState<KnowledgeBaseArticleItem[]>([]);
  const [feedback, setFeedback] = useState<"helpful" | "not_helpful" | null>(null);

  useEffect(() => {
    if (!id) return;
    knowledgeBaseService
      .getArticleById(id)
      .then((loadedArticle) => {
        setArticle(loadedArticle);
        return knowledgeBaseService.getArticles(
          { category: loadedArticle.category, status: "published" },
          { page: 1, pageSize: 4 },
        );
      })
      .then((response) => {
        setRelatedArticles(response.data.filter((item) => item.id !== id).slice(0, 3));
      })
      .catch((error) => toast.error(error.message || "Unable to load article"));
  }, [id]);

  const handleFeedback = async (type: "helpful" | "not_helpful") => {
    if (!article) return;
    try {
      const counts = await knowledgeBaseService.submitFeedback(
        article.id,
        type === "helpful",
      );
      setArticle({
        ...article,
        helpfulCount: counts.helpfulCount,
        notHelpfulCount: counts.notHelpfulCount,
      });
      setFeedback(type);
      toast.success("Thank you for your feedback!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to submit feedback");
    }
  };

  if (!article) {
    return (
      <>
        <PageHeader
          title="Knowledge Base"
          breadcrumbs={[
            { label: "Support", onClick: () => navigateTo("/support/tickets") },
            { label: "Knowledge Base", onClick: () => navigateTo("/support/knowledge-base") },
          ]}
          actions={[{ label: "Back to Knowledge Base", icon: ArrowLeft, onClick: () => navigateTo("/support/knowledge-base"), variant: "outline" }]}
          layout="breadcrumb-left"
          isPinned={isHeaderPinned}
          onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        />
        <div className="px-4 py-8 text-sm text-gray-500 dark:text-zinc-400">Loading article...</div>
      </>
    );
  }

  const cat = getCategory(article.category);
  const CatIcon = cat.icon;
  const helpfulPct =
    article.helpfulCount + article.notHelpfulCount > 0
      ? Math.round((article.helpfulCount / (article.helpfulCount + article.notHelpfulCount)) * 100)
      : 0;

  return (
    <>
      <PageHeader
        title={article.articleNumber}
        breadcrumbs={[
          { label: "Support", onClick: () => navigateTo("/support/tickets") },
          { label: "Knowledge Base", onClick: () => navigateTo("/support/knowledge-base") },
          { label: article.articleNumber },
        ]}
        actions={[{ label: "Back to Knowledge Base", icon: ArrowLeft, onClick: () => navigateTo("/support/knowledge-base"), variant: "outline" }]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="grid lg:grid-cols-[1fr_280px] gap-4">
          <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
            <div className="px-4 md:px-6 py-5 border-b border-gray-200 dark:border-zinc-800">
              <div className="flex items-center gap-2 mb-3">
                <Badge className="text-[0.625rem] border-0 px-2 gap-1" style={{ backgroundColor: cat.bg, color: cat.color, fontWeight: 500 }}>
                  <CatIcon className="w-3 h-3" />
                  {cat.label}
                </Badge>
              </div>
              <h1 className="text-lg text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>
                {article.title}
              </h1>
              <p className="text-xs text-gray-500 dark:text-zinc-400 mb-3">{article.excerpt}</p>
              <div className="flex flex-wrap items-center gap-3 text-[0.625rem] text-gray-400 dark:text-zinc-500">
                <span className="flex items-center gap-1">
                  <User className="w-3 h-3" />
                  {article.authorName}
                </span>
                <span className="flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  Updated {formatDate(article.updatedAt)}
                </span>
                <span className="flex items-center gap-1">
                  <Eye className="w-3 h-3" />
                  {article.viewsCount.toLocaleString()} views
                </span>
                <span className="flex items-center gap-1">
                  <ThumbsUp className="w-3 h-3" />
                  {helpfulPct}% found helpful
                </span>
              </div>
            </div>

            <div className="px-4 md:px-6 py-5">
              <div
                className="
                  prose prose-sm dark:prose-invert max-w-none
                  [&_h2]:text-sm [&_h2]:text-gray-900 [&_h2]:dark:text-white [&_h2]:mb-2 [&_h2]:mt-6 [&_h2]:first:mt-0
                  [&_h3]:text-[0.8125rem] [&_h3]:text-gray-800 [&_h3]:dark:text-zinc-200 [&_h3]:mb-2 [&_h3]:mt-5
                  [&_p]:text-[0.8125rem] [&_p]:text-gray-600 [&_p]:dark:text-zinc-400 [&_p]:leading-relaxed [&_p]:mb-3
                  [&_ul]:text-[0.8125rem] [&_ul]:text-gray-600 [&_ul]:dark:text-zinc-400 [&_ul]:mb-3 [&_ul]:pl-5 [&_ul]:space-y-1
                  [&_ol]:text-[0.8125rem] [&_ol]:text-gray-600 [&_ol]:dark:text-zinc-400 [&_ol]:mb-3 [&_ol]:pl-5 [&_ol]:space-y-1
                  [&_li]:leading-relaxed
                  [&_strong]:text-gray-800 [&_strong]:dark:text-zinc-200
                "
                dangerouslySetInnerHTML={{ __html: article.content }}
              />
            </div>

            <div className="px-4 md:px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
              {!feedback ? (
                <div className="flex items-center justify-between">
                  <p className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>
                    Was this article helpful?
                  </p>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => void handleFeedback("helpful")}>
                      <ThumbsUp className="w-3 h-3" />
                      Yes
                    </Button>
                    <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => void handleFeedback("not_helpful")}>
                      <ThumbsDown className="w-3 h-3" />
                      No
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    {feedback === "helpful"
                      ? "Glad this helped! Thank you for your feedback."
                      : "Sorry this wasn't helpful. Consider creating a support ticket for personalized help."}
                  </p>
                  {feedback === "not_helpful" && canCreateTicket && (
                    <Button size="sm" className="h-7 text-xs gap-1" style={{ backgroundColor: "var(--brand-primary)", borderColor: "var(--brand-primary)" }} onClick={() => navigateTo("/support/tickets/create")}>
                      Create Ticket
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-4">
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-200 dark:border-zinc-800">
                <h3 className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  Related Articles
                </h3>
              </div>
              <div className="divide-y divide-gray-100 dark:divide-zinc-800/50">
                {relatedArticles.map((relatedArticle) => (
                  <button
                    key={relatedArticle.id}
                    type="button"
                    onClick={() => navigateTo(`/support/knowledge-base/${relatedArticle.id}`)}
                    className="w-full px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-zinc-900/30 transition-colors"
                  >
                    <p className="text-xs text-gray-900 dark:text-white line-clamp-2" style={{ fontWeight: 500 }}>
                      {relatedArticle.title}
                    </p>
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-1">
                      {relatedArticle.viewsCount.toLocaleString()} views
                    </p>
                  </button>
                ))}
                {relatedArticles.length === 0 && (
                  <div className="px-4 py-3 text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                    No related articles found
                  </div>
                )}
              </div>
            </div>

            {canCreateTicket && (
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden px-4 py-4">
                <h3 className="text-xs text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>
                  Still need help?
                </h3>
                <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mb-3 leading-relaxed">
                  If this article didn&apos;t answer your question, our support team is ready to assist.
                </p>
                <Button size="sm" className="w-full gap-1.5 text-xs" style={{ backgroundColor: "var(--brand-primary)", borderColor: "var(--brand-primary)" }} onClick={() => navigateTo("/support/tickets/create")}>
                  Create Support Ticket
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
