export const KNOWLEDGE_BASE_RENDER_CLASS =
  "kb-render max-w-none text-[0.9375rem] leading-7 text-gray-900 dark:text-zinc-100 " +
  "[&_p]:mb-3 [&_h1]:text-3xl [&_h1]:font-bold [&_h1]:mt-7 [&_h1]:mb-4 [&_h1]:leading-tight " +
  "[&_h2]:text-2xl [&_h2]:font-bold [&_h2]:mt-6 [&_h2]:mb-3 [&_h2]:leading-tight " +
  "[&_h3]:text-xl [&_h3]:font-semibold [&_h3]:mt-5 [&_h3]:mb-2 [&_h3]:leading-snug " +
  "[&_ul]:list-disc [&_ul]:ml-6 [&_ul]:my-3 [&_ul]:space-y-1 " +
  "[&_ol]:list-decimal [&_ol]:ml-6 [&_ol]:my-3 [&_ol]:space-y-1 " +
  "[&_li]:pl-1 [&_li]:my-1 " +
  "[&_blockquote]:border-l-4 [&_blockquote]:border-zinc-400 dark:[&_blockquote]:border-zinc-600 [&_blockquote]:pl-4 [&_blockquote]:italic [&_blockquote]:my-4 [&_blockquote]:text-zinc-700 dark:[&_blockquote]:text-zinc-300 " +
  "[&_table]:w-full [&_table]:border-collapse [&_table]:my-4 [&_table]:text-sm " +
  "[&_th]:border [&_th]:border-gray-300 dark:[&_th]:border-zinc-700 [&_th]:bg-gray-100 dark:[&_th]:bg-zinc-800 [&_th]:text-zinc-900 dark:[&_th]:text-zinc-100 [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:font-semibold [&_th]:align-top " +
  "[&_td]:border [&_td]:border-gray-300 dark:[&_td]:border-zinc-700 [&_td]:px-3 [&_td]:py-2 [&_td]:align-top " +
  "[&_pre]:max-w-full [&_pre]:bg-gradient-to-b [&_pre]:from-zinc-950 [&_pre]:to-black [&_pre]:text-zinc-100 [&_pre]:p-4 [&_pre]:rounded-xl [&_pre]:font-mono [&_pre]:text-sm [&_pre]:leading-6 [&_pre]:my-5 [&_pre]:border [&_pre]:border-zinc-800 [&_pre]:shadow-[0_8px_24px_rgba(0,0,0,0.28)] [&_pre]:overflow-x-auto [&_pre]:whitespace-pre " +
  "[&_p_code]:bg-zinc-200 [&_p_code]:text-zinc-900 dark:[&_p_code]:bg-zinc-800 dark:[&_p_code]:text-zinc-100 [&_p_code]:px-1.5 [&_p_code]:py-0.5 [&_p_code]:rounded [&_p_code]:font-mono [&_p_code]:text-[0.9em] " +
  "[&_li_code]:bg-zinc-200 [&_li_code]:text-zinc-900 dark:[&_li_code]:bg-zinc-800 dark:[&_li_code]:text-zinc-100 [&_li_code]:px-1.5 [&_li_code]:py-0.5 [&_li_code]:rounded [&_li_code]:font-mono [&_li_code]:text-[0.9em] " +
  "[&_blockquote_code]:bg-zinc-200 [&_blockquote_code]:text-zinc-900 dark:[&_blockquote_code]:bg-zinc-800 dark:[&_blockquote_code]:text-zinc-100 [&_blockquote_code]:px-1.5 [&_blockquote_code]:py-0.5 [&_blockquote_code]:rounded [&_blockquote_code]:font-mono [&_blockquote_code]:text-[0.9em] " +
  "[&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-zinc-100 " +
  "[&_a]:text-[var(--brand-primary)] [&_a]:underline hover:[&_a]:text-[#1d7a9a] [&_a]:break-words";

export function normalizeKnowledgeBaseHtml(html: string): string {
  return sanitizeKnowledgeBaseHtml(html || "");
}

export function sanitizeKnowledgeBaseHtml(html: string): string {
  if (!html) {
    return "";
  }

  const withoutCodeInlineStyles = html.replace(
    /<pre[\s\S]*?<\/pre>/gi,
    (codeBlock) => codeBlock.replace(/\sstyle="[^"]*"/gi, ""),
  );

  return withoutCodeInlineStyles.replace(/\sstyle="([^"]*)"/gi, (_full, rawStyle: string) => {
    const keptRules = rawStyle
      .split(";")
      .map((rule) => rule.trim())
      .filter(Boolean)
      .filter((rule) => {
        const compact = rule.toLowerCase().replace(/\s+/g, "");
        if (compact === "font-family:arial") return false;
        if (compact === "font-size:15px") return false;
        if (compact === "color:#111827") return false;
        if (compact === "color:rgb(17,24,39)") return false;
        return true;
      });

    return keptRules.length > 0 ? ` style="${keptRules.join("; ")}"` : "";
  });
}
