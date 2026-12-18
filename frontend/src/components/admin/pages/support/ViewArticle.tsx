"use client";

import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Edit, Trash2, RefreshCw, ThumbsUp, ThumbsDown } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import {
  knowledgeBaseService,
  type KnowledgeBaseArticleItem,
} from "@/services/knowledge-base.service";
import { categoryConfig, statusConfig } from "./knowledge-base.constants";
import {
  KNOWLEDGE_BASE_RENDER_CLASS,
  normalizeKnowledgeBaseHtml,
} from "@/components/admin/ui/lexical/render.config";
import { highlightCodeBlocks } from "@/components/admin/ui/lexical/highlight";
import { confirmAction } from "@/components/ui/confirm-dialog";

export function ViewArticle() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canKnowledgeBaseUpdate = can("knowledge_base", ["update", "edit"]);
  const canKnowledgeBaseDelete = can("knowledge_base", "delete");

  const [article, setArticle] = useState<KnowledgeBaseArticleItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const renderedContentRef = useRef<HTMLDivElement | null>(null);

  const loadArticle = async () => {
    if (!id) {
      return;
    }

    try {
      setLoading(true);
      const response = await knowledgeBaseService.getArticleById(id);
      setArticle(response);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load article");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadArticle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const handleDelete = async () => {
    if (!canKnowledgeBaseDelete) {
      return;
    }
    if (!id) {
      return;
    }
    if (
      !(await confirmAction({
        title: "Delete this article?",
        description: "This cannot be undone.",
        confirmLabel: "Delete",
      }))
    )
      return;

    try {
      setDeleting(true);
      await knowledgeBaseService.deleteArticle(id);
      toast.success("Article deleted");
      router.push("/support/knowledge-base");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete article");
    } finally {
      setDeleting(false);
    }
  };

  const helpfulPercentage = useMemo(() => {
    if (!article) {
      return 0;
    }
    const total = article.helpfulCount + article.notHelpfulCount;
    return total > 0 ? Math.round((article.helpfulCount / total) * 100) : 0;
  }, [article]);

  const renderedHtml = useMemo(() => normalizeKnowledgeBaseHtml(article?.content ?? ""), [
    article?.content,
  ]);

  useEffect(() => {
    const root = renderedContentRef.current;
    if (!root) {
      return;
    }

    highlightCodeBlocks(root);
  }, [renderedHtml]);

  if (loading || !article) {
    return (
      <div className="px-4 py-4 text-sm text-gray-600 dark:text-zinc-400">
        Loading article details...
      </div>
    );
  }

  const category = article.category as keyof typeof categoryConfig;
  const categoryInfo = categoryConfig[category];

  return (
    <>
      <PageHeader
        title={article.articleNumber}
        breadcrumbs={[
          { label: "Support" },
          {
            label: "Knowledge Base",
            onClick: () => router.push("/support/knowledge-base"),
          },
          { label: article.articleNumber },
        ]}
        actions={[
          {
            label: "Refresh",
            icon: RefreshCw,
            onClick: () => void loadArticle(),
            variant: "outline",
            iconOnly: true,
            tooltip: "Refresh",
            disabled: loading,
          },
          ...(canKnowledgeBaseUpdate
            ? [
                {
                  label: "Edit",
                  icon: Edit,
                  onClick: () =>
                    router.push(`/support/knowledge-base/${article.id}/edit`),
                  variant: "outline" as const,
                },
              ]
            : []),
          ...(canKnowledgeBaseDelete
            ? [
                {
                  label: deleting ? "Deleting..." : "Delete",
                  icon: Trash2,
                  onClick: () => void handleDelete(),
                  variant: "outline" as const,
                  disabled: deleting,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 py-4">
        <div className="grid lg:grid-cols-[1fr_320px] gap-4">
          <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black p-4 md:p-6">
            <div className="mb-6">
              <div className="flex items-center gap-2 mb-3 flex-wrap">
                <Badge variant="secondary" className={categoryInfo.className}>
                  {categoryInfo.label}
                </Badge>
                <Badge
                  variant="secondary"
                  className={
                    statusConfig[article.status as keyof typeof statusConfig].className
                  }
                >
                  {statusConfig[article.status as keyof typeof statusConfig].label}
                </Badge>
                {article.tags.map((tag) => (
                  <Badge
                    key={tag}
                    variant="secondary"
                    className="bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-zinc-300"
                  >
                    {tag}
                  </Badge>
                ))}
              </div>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-3">
                {article.title}
              </h1>
              <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
                {article.excerpt}
              </p>
              <div className="flex items-center gap-4 text-xs text-gray-500 dark:text-zinc-500">
                <span>By {article.authorName}</span>
                <span>•</span>
                <span>{article.viewsCount.toLocaleString()} views</span>
                <span>•</span>
                <span>Updated {new Date(article.updatedAt).toLocaleDateString()}</span>
              </div>
            </div>

            <div className="border-t border-gray-200 dark:border-zinc-800 pt-6 mb-8">
              <div className="rounded-md border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
                <div className={KNOWLEDGE_BASE_RENDER_CLASS}>
                  <div ref={renderedContentRef} dangerouslySetInnerHTML={{ __html: renderedHtml }} />
                </div>
              </div>
            </div>

            <div className="border-t border-gray-200 dark:border-zinc-800 pt-6">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">
                Article Helpfulness
              </h3>
              <div className="flex items-center gap-3">
                <Button variant="outline" size="sm" disabled>
                  <ThumbsUp className="w-4 h-4 mr-2" />
                  Yes ({article.helpfulCount})
                </Button>
                <Button variant="outline" size="sm" disabled>
                  <ThumbsDown className="w-4 h-4 mr-2" />
                  No ({article.notHelpfulCount})
                </Button>
              </div>
            </div>
          </div>

          <div>
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black p-4 mb-4">
              <h3 className="text-xs font-semibold text-gray-900 dark:text-white mb-3">
                Article Statistics
              </h3>
              <div className="space-y-3">
                <div>
                  <span className="text-xs text-gray-600 dark:text-zinc-400">
                    Total Views
                  </span>
                  <p className="text-lg font-semibold text-gray-900 dark:text-white">
                    {article.viewsCount.toLocaleString()}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-gray-600 dark:text-zinc-400">
                    Helpfulness
                  </span>
                  <p className="text-lg font-semibold text-gray-900 dark:text-white">
                    {helpfulPercentage}%
                  </p>
                  <p className="text-xs text-gray-500 dark:text-zinc-500">
                    {article.helpfulCount} helpful, {article.notHelpfulCount} not helpful
                  </p>
                </div>
                <div>
                  <span className="text-xs text-gray-600 dark:text-zinc-400">
                    Last Updated
                  </span>
                  <p className="text-sm text-gray-900 dark:text-white">
                    {new Date(article.updatedAt).toLocaleDateString()}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-gray-600 dark:text-zinc-400">
                    Author
                  </span>
                  <p className="text-sm text-gray-900 dark:text-white">
                    {article.authorName}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

