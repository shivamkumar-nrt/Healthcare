"use client";

// @ts-nocheck
import { useState, useMemo } from "react";
import { Search,
  Plus,
  FileText,
  MoreHorizontal,
  Edit,
  Trash2,
  Eye,
  Settings2,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
import { Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { ColumnDef, Table } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { getCmsPageActionVisibility } from "@/components/tenant/features/cms/cms-permission-actions";

interface CMSPage { id: number;
  title: string;
  slug: string;
  status: string;
  lastUpdated: string;
  updatedBy: string;
  wordCount: number;
  views: number;
}

const initialPages: CMSPage[] = [
  { id: 1,
    title: "Terms & Conditions",
    slug: "terms-and-conditions",
    status: "published",
    lastUpdated: "2024-01-15",
    updatedBy: "Admin User",
    wordCount: 2500,
    views: 15234,
  },
  { id: 2,
    title: "Privacy Policy",
    slug: "privacy-policy",
    status: "published",
    lastUpdated: "2024-01-10",
    updatedBy: "Admin User",
    wordCount: 3200,
    views: 18456,
  },
  { id: 3,
    title: "Help Center",
    slug: "help-center",
    status: "published",
    lastUpdated: "2024-02-01",
    updatedBy: "Support Team",
    wordCount: 1800,
    views: 9876,
  },
  { id: 4,
    title: "FAQ",
    slug: "faq",
    status: "published",
    lastUpdated: "2024-01-28",
    updatedBy: "Support Team",
    wordCount: 2100,
    views: 12345,
  },
  { id: 5,
    title: "About Us",
    slug: "about-us",
    status: "draft",
    lastUpdated: "2024-02-05",
    updatedBy: "Marketing Team",
    wordCount: 850,
    views: 3421,
  },
];

export function TenantCMSPagesPage() { const { activeTab,
    isHeaderPinned,
    setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  const actionVisibility = useMemo(
    () => getCmsPageActionVisibility(can),
    [can],
  );

  const [pages, setPages] = useState<CMSPage[]>(initialPages);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [table, setTable] = useState<Table<CMSPage> | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [viewingPage, setViewingPage] = useState<CMSPage | null>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [deletingPage, setDeletingPage] = useState<CMSPage | null>(null);

  // Filter pages based on search and filters
  const filteredPages = useMemo(() => { return pages.filter((page) => { const matchesSearch =
        searchQuery === "" ||
        page.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        page.slug.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesStatus =
        statusFilter === "all" || page.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [pages, searchQuery, statusFilter]);

  const openQuickView = (page: CMSPage) => { setViewingPage(page);
    setIsQuickViewOpen(true);
  };

  const openDeleteDialog = (page: CMSPage) => { setDeletingPage(page);
    setIsDeleteDialogOpen(true);
  };

  const handleDelete = () => { if (deletingPage) { setPages((prev) => prev.filter((p) => p.id !== deletingPage.id));
      setIsDeleteDialogOpen(false);
      setDeletingPage(null);
    }
  };

  const columns: ColumnDef<CMSPage>[] = useMemo(
    () => [
      { accessorKey: "title",
        header: "Page Title",
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)] flex items-center justify-center text-white flex-shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm text-gray-900 dark:text-white">
                {row.original.title}
              </p>
              <p className="text-xs text-gray-600 dark:text-zinc-400">
                /{row.original.slug}
              </p>
            </div>
          </div>
        ),
      },
      { accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge
            variant={ row.original.status === "published" ? "default" : "secondary"
            }
            className={ row.original.status === "published"
                ? "bg-green-500/10 text-green-500 hover:bg-green-500/20 border-green-500/20"
                : "bg-yellow-500/10 text-yellow-500 hover:bg-yellow-500/20 border-yellow-500/20"
            }
          >
            {row.original.status}
          </Badge>
        ),
      },
      { accessorKey: "wordCount",
        header: "Words",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.wordCount.toLocaleString()}
          </span>
        ),
      },
      { accessorKey: "views",
        header: "Views",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.views.toLocaleString()}
          </span>
        ),
      },
      { accessorKey: "lastUpdated",
        header: "Last Updated",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {new Date(row.original.lastUpdated).toLocaleDateString()}
            </p>
            <p className="text-xs text-gray-600 dark:text-zinc-400">
              by {row.original.updatedBy}
            </p>
          </div>
        ),
      },
      { id: "actions",
        header: "",
        cell: ({ row }) => (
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
            <DropdownMenuContent
              align="end"
              className="w-48 bg-white dark:bg-black border-gray-200 dark:border-zinc-800"
            >
              <DropdownMenuItem
                onClick={(e) => { e.stopPropagation();
                  openQuickView(row.original);
                }}
                className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
              >
                <Eye className="w-4 h-4 mr-2" />
                Quick View
              </DropdownMenuItem>
              {actionVisibility.canEditPage && (
                <DropdownMenuItem
                  onClick={(e) => { e.stopPropagation();
                    navigateTo(
                      `/cms/pages/${row.original.id}/edit`
                    );
                  }}
                  className="text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-zinc-900 cursor-pointer"
                >
                  <Edit className="w-4 h-4 mr-2" />
                  Edit
                </DropdownMenuItem>
              )}
              {actionVisibility.canDeletePage && (
                <DropdownMenuItem
                  onClick={(e) => { e.stopPropagation();
                    openDeleteDialog(row.original);
                  }}
                  className="text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
        enableSorting: false,
        enableHiding: false,
      },
    ],
    [actionVisibility, navigateTo]
  );

  return (
    <>
      <PageHeader
        title={activeTab?.label || "Pages"}
        breadcrumbs={[
          { label: "CMS",
            onClick: () => console.log("Navigate"),
          },
          { label: activeTab?.label || "Pages" },
        ]}
        actions={
          actionVisibility.canCreatePage
            ? [
                { label: "Create Page",
                  icon: Plus,
                  onClick: () =>
                    navigateTo("/cms/create-page"),
                  variant: "primary",
                },
              ]
            : []
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={ <Card className="p-4">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search pages..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-9 text-sm"
                />
              </div>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="published">Published</SelectItem>
                  <SelectItem value="draft">Draft</SelectItem>
                </SelectContent>
              </Select>

              {table && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full md:w-auto"
                    >
                      <Settings2 className="w-4 h-4 mr-2" />
                      View
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-[200px]">
                    {table
                      .getAllColumns()
                      .filter((column) => column.getCanHide())
                      .map((column) => (
                        <DropdownMenuCheckboxItem
                          key={column.id}
                          className="capitalize"
                          checked={column.getIsVisible()}
                          onCheckedChange={(value) =>
                            column.toggleVisibility(!!value)
                          }
                        >
                          {column.id}
                        </DropdownMenuCheckboxItem>
                      ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </Card>
        }
      />

      {/* Main Content */}
      <div className="p-4 space-y-4">
        <DataTable
          columns={columns}
          data={filteredPages}
          onTableReady={setTable}
          onRowClick={(row) => openQuickView(row)}
          mobileCard={(page) => { const isPublished = page.status === "published";
            return (
              <Card
                className="p-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                onClick={() => openQuickView(page)}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{page.title}</p>
                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 truncate">/{page.slug}</p>
                  </div>
                  <Badge
                    className="text-[0.625rem] border-0 px-1.5 py-0 shrink-0"
                    style={{ backgroundColor: isPublished ? "rgba(16,185,129,0.12)" : "rgba(245,158,11,0.12)",
                      color: isPublished ? "#10b981" : "#f59e0b", fontWeight: 500,
                    }}
                  >
                    {page.status}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                  <div className="flex items-center gap-3">
                    <span>{page.wordCount.toLocaleString()} words</span>
                    <span className="flex items-center gap-0.5">
                      <Eye className="w-3 h-3" /> {page.views.toLocaleString()}
                    </span>
                  </div>
                  <span>{page.updatedBy}</span>
                </div>
              </Card>
            );
          }}
          emptyState={ <div className="flex flex-col items-center py-16">
              <FileText className="h-10 w-10 text-gray-300 dark:text-zinc-700 mb-3" />
              <h3 className="text-sm font-medium text-gray-900 dark:text-white mb-1">
                No pages found
              </h3>
              <p className="text-xs text-gray-500 dark:text-zinc-500 mb-4">
                {searchQuery || statusFilter !== "all"
                  ? "Try adjusting your filters"
                  : "Create your first page to get started"}
              </p>
              {!searchQuery && statusFilter === "all" && actionVisibility.canCreatePage && (
                <Button
                  size="sm"
                  onClick={() =>
                    navigateTo("/cms/create-page")
                  }
                  className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white"
                >
                  <Plus className="w-4 h-4 mr-1.5" />
                  Create Page
                </Button>
              )}
            </div>
          }
        />
      </div>

      {/* Quick View Sheet */}
      <Sheet open={isQuickViewOpen} onOpenChange={setIsQuickViewOpen}>
        <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen">
          <SheetHeader variant="brand">
            <div className="flex items-start justify-between">
              <SheetTitle>
                {viewingPage?.title}
              </SheetTitle>
            </div>
            <SheetDescription className="sr-only">
              Quick view of page details
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto">
            {viewingPage && (
              <div className="p-6 space-y-6">
                <div className="flex flex-col items-center text-center pb-6 border-b border-gray-200 dark:border-zinc-800">
                  <div className="w-20 h-20 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center mb-3">
                    <FileText className="w-10 h-10 text-[var(--brand-primary)]" />
                  </div>
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                    {viewingPage.title}
                  </h3>
                  <p className="text-sm text-gray-600 dark:text-zinc-400 mb-3">
                    /{viewingPage.slug}
                  </p>
                  <Badge
                    className={ viewingPage.status === "published"
                        ? "bg-green-500/10 text-green-500 hover:bg-green-500/20 border-green-500/20"
                        : "bg-yellow-500/10 text-yellow-500 hover:bg-yellow-500/20 border-yellow-500/20"
                    }
                  >
                    {viewingPage.status}
                  </Badge>
                </div>

                <div className="space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <FileText className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Word Count
                      </p>
                      <p className="text-sm font-medium text-black dark:text-white">
                        {viewingPage.wordCount.toLocaleString()} words
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <Eye className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Total Views
                      </p>
                      <p className="text-sm font-medium text-black dark:text-white">
                        {viewingPage.views.toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <Edit className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                        Last Updated
                      </p>
                      <p className="text-sm font-medium text-black dark:text-white">
                        {new Date(viewingPage.lastUpdated).toLocaleDateString()}{" "}
                        by {viewingPage.updatedBy}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {viewingPage && actionVisibility.canEditPage && (
            <div className="flex-shrink-0 px-6 py-4 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
              <Button
                className="w-full"
                variant="outline"
                onClick={() => { setIsQuickViewOpen(false);
                  navigateTo(
                    `/cms/pages/${viewingPage.id}/edit`
                  );
                }}
              >
                View Full Details
              </Button>
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* Delete Confirmation Dialog */}
      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-10 h-10 rounded-full border border-white/40 bg-white/15 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-white" />
              </div>
              <DialogTitle>Delete Page</DialogTitle>
            </div>
            <DialogDescription>
              Are you sure you want to delete{" "}
              <strong className="text-white">
                {deletingPage?.title}
              </strong>
              ? This action cannot be undone. All content associated with this
              page will be permanently removed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsDeleteDialogOpen(false)}
              className="border-gray-200 dark:border-zinc-800"
            >
              Cancel
            </Button>
            <Button
              onClick={handleDelete}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              <Trash2 className="w-4 h-4 mr-1.5" />
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}







