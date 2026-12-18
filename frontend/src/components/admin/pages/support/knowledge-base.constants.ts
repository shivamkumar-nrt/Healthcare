export const knowledgeBaseCategories = [
  "getting_started",
  "user_management",
  "billing",
  "technical",
  "security",
  "troubleshooting",
] as const;

export const knowledgeBaseStatuses = [
  "draft",
  "published",
  "archived",
] as const;

export const categoryConfig: Record<
  (typeof knowledgeBaseCategories)[number],
  { label: string; className: string }
> = {
  getting_started: {
    label: "Getting Started",
    className:
      "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
  },
  user_management: {
    label: "User Management",
    className:
      "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400",
  },
  billing: {
    label: "Billing",
    className:
      "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
  },
  technical: {
    label: "Technical",
    className:
      "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400",
  },
  security: {
    label: "Security",
    className: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  },
  troubleshooting: {
    label: "Troubleshooting",
    className:
      "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400",
  },
};

export const statusConfig: Record<
  (typeof knowledgeBaseStatuses)[number],
  { label: string; className: string }
> = {
  published: {
    label: "Published",
    className:
      "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
  },
  draft: {
    label: "Draft",
    className: "bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-zinc-300",
  },
  archived: {
    label: "Archived",
    className: "bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-zinc-300",
  },
};

