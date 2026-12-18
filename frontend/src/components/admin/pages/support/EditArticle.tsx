"use client";

import { ArticleForm } from "./ArticleForm";

interface EditArticleProps {
  articleId: string;
}

export function EditArticle({ articleId }: EditArticleProps) {
  return <ArticleForm articleId={articleId} />;
}

