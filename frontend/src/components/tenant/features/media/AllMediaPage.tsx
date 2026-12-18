"use client";

import { useState, useRef, useEffect, useCallback, useMemo, type ReactElement } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  Upload,
  Search,
  Grid3x3,
  List,
  Trash2,
  Image as ImageIcon,
  File,
  FileText,
  FileArchive,
  FileAudio2,
  FileVideo,
  FileCode2,
  Folder,
  MoreVertical,
  Eye,
  Edit,
  UploadCloud,
  Copy,
  Check,
  X,
  CheckSquare,
  CheckCheck,
  AlertTriangle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { RowSelectionState } from "@tanstack/react-table";
import { cn } from "@/components/ui/utils";
import { toast } from "sonner";
import {
  FILE_MANAGER_MAX_UPLOAD_BYTES,
  fileManagerService,
  MediaFile as ApiMediaFile,
  MediaFolder,
} from "@/services/file-manager.service";
import { confirmAction } from "@/components/ui/confirm-dialog";

interface MediaFile {
  id: string;
  folderId?: string | null;
  name: string;
  url: string;
  type: string;
  size: number;
  uploadedAt: string;
  alt?: string;
  caption?: string;
  title?: string;
  description?: string;
}

type UploadQueueStatus =
  | "pending"
  | "uploading"
  | "success"
  | "error"
  | "blocked";

interface UploadQueueFile {
  id: string;
  name: string;
  progress: number;
  size: number;
  type: string;
  file: File;
  status: UploadQueueStatus;
  previewUrl?: string;
  error?: string;
  canUpload: boolean;
}

const formatFileSize = (bytes: number) => {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
};

const formatDate = (value?: string | null) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toISOString().split("T")[0];
};

const getTypeLabel = (fileName: string, mimeType: string) => {
  const parts = fileName.split(".");
  if (parts.length > 1) {
    const ext = parts.pop()?.trim().toUpperCase();
    if (ext) return ext;
  }

  const mimeExt = mimeType.split("/")[1]?.toLowerCase();
  if (!mimeExt) return "FILE";
  if (mimeExt === "jpeg") return "JPG";
  if (mimeExt === "x-zip-compressed") return "ZIP";
  return mimeExt.toUpperCase();
};

const getErrorMessage = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;

const stopEventPropagation = (event: { stopPropagation: () => void }) => {
  event.stopPropagation();
};

function FilePreviewImage({
  src,
  alt,
  className,
  fallback,
}: {
  src: string;
  alt: string;
  className: string;
  fallback: ReactElement;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const hasFailed = failedSrc === src;

  if (!src || hasFailed) {
    return fallback;
  }

  return (
    <img
      src={src}
      alt={alt}
      className={className}
      loading="lazy"
      onError={() => setFailedSrc(src)}
    />
  );
}

export function AllMediaPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  const { can } = useAuth();
  const canAssetCreate = can("asset", "create");
  // PATCH /file-manager/files/:id/meta also accepts asset:create.
  const canAssetUpdate = can("asset", ["update", "edit", "create"]);
  const canAssetDelete = can("asset", "delete");
  const canManageAssets = canAssetDelete || canAssetCreate;

  const [files, setFiles] = useState<MediaFile[]>([]);
  const [folders, setFolders] = useState<MediaFolder[]>([]);
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [uploadQueue, setUploadQueue] = useState<UploadQueueFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [dragCounter, setDragCounter] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");

  // Quick View state
  const [quickViewFile, setQuickViewFile] = useState<MediaFile | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [sheetMode, setSheetMode] = useState<"view" | "edit">("view");

  // Edit state (inline in quick view)
  const [editingFile, setEditingFile] = useState<MediaFile | null>(null);

  // Row selection for multi-delete
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});

  // Selection mode (enabled via "Select" button)
  const [selectionEnabled, setSelectionEnabled] = useState(false);

  // Derived: has any selection
  const hasSelection = Object.keys(rowSelection).length > 0;
  const selectedCount = Object.keys(rowSelection).length;

  // Upload modal
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const uploadFileInputRef = useRef<HTMLInputElement>(null);
  const [isCreateFolderOpen, setIsCreateFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [isDeleteFolderOpen, setIsDeleteFolderOpen] = useState(false);
  const [deleteFolderTarget, setDeleteFolderTarget] = useState<MediaFolder | null>(null);
  const [isFolderActionLoading, setIsFolderActionLoading] = useState(false);
  const failedUploadCount = uploadQueue.filter(
    (file) => file.status === "error" || file.status === "blocked",
  ).length;
  const firstUploadError = uploadQueue.find(
    (file) => (file.status === "error" || file.status === "blocked") && file.error,
  )?.error;

  // Delete confirmation state
  const [deleteConfirm, setDeleteConfirm] = useState<
    | { type: "single"; fileId: string; fileName: string }
    | { type: "bulk"; count: number }
    | null
  >(null);

  const toMediaFile = useCallback((file: ApiMediaFile): MediaFile => {
    return {
      id: file.id,
      folderId: file.folderId ?? null,
      name: file.name,
      url: file.url,
      type: file.type,
      size: file.size,
      uploadedAt: new Date(file.uploadedAt).toISOString().split("T")[0],
      alt: file.alt || undefined,
      caption: file.caption || undefined,
      title: file.title || undefined,
      description: file.description || undefined,
    };
  }, []);

  const getFileIcon = (mimeType: string) => {
    if (mimeType.includes("pdf")) return FileText;
    if (mimeType.startsWith("video/")) return FileVideo;
    if (mimeType.startsWith("audio/")) return FileAudio2;
    if (
      mimeType.includes("zip") ||
      mimeType.includes("rar") ||
      mimeType.includes("7z") ||
      mimeType.includes("tar")
    ) {
      return FileArchive;
    }
    if (
      mimeType.includes("json") ||
      mimeType.includes("xml") ||
      mimeType.includes("javascript") ||
      mimeType.includes("typescript")
    ) {
      return FileCode2;
    }
    return File;
  };

  const loadMediaItems = useCallback(async () => {
    try {
      const response = await fileManagerService.listItems({ includeAll: true });
      setFiles(response.files.map(toMediaFile));
      setFolders(response.folders);
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to load media items"));
    }
  }, [toMediaFile]);

  const visibleFolders = folders.filter(
    (folder) => (folder.parentId ?? null) === currentFolderId,
  );

  const filteredFolders = visibleFolders.filter((folder) =>
    folder.name.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const visibleFiles = files.filter(
    (file) => (file.folderId ?? null) === currentFolderId,
  );

  const filteredFiles = visibleFiles.filter((file) => {
    const matchesSearch = file.name
      .toLowerCase()
      .includes(searchQuery.toLowerCase());
    const matchesType =
      typeFilter === "all" ||
      (typeFilter === "images" && file.type.startsWith("image/")) ||
      (typeFilter === "documents" && !file.type.startsWith("image/"));
    return matchesSearch && matchesType;
  });

  const currentFolder = currentFolderId
    ? folders.find((folder) => folder.id === currentFolderId) || null
    : null;

  const folderItemCounts = useMemo(() => {
    const counts = new Map<string, number>();

    folders.forEach((folder) => {
      counts.set(folder.id, 0);
    });

    folders.forEach((folder) => {
      if (!folder.parentId) return;
      counts.set(folder.parentId, (counts.get(folder.parentId) ?? 0) + 1);
    });

    files.forEach((file) => {
      if (!file.folderId) return;
      counts.set(file.folderId, (counts.get(file.folderId) ?? 0) + 1);
    });

    return counts;
  }, [folders, files]);

  const allVisibleSelected = filteredFiles.length > 0 && filteredFiles.every((f) => rowSelection[f.id]);

  const currentFolderPath = useMemo(() => {
    if (!currentFolderId) {
      return [] as MediaFolder[];
    }

    const byId = new Map(folders.map((folder) => [folder.id, folder]));
    const path: MediaFolder[] = [];
    let cursor = byId.get(currentFolderId) || null;

    while (cursor) {
      path.unshift(cursor);
      cursor = cursor.parentId ? byId.get(cursor.parentId) || null : null;
    }

    return path;
  }, [folders, currentFolderId]);

  const openFolder = (folderId: string) => {
    setCurrentFolderId(folderId);
    setRowSelection({});
    setSelectionEnabled(false);
  };

  const openRootFolder = () => {
    setCurrentFolderId(null);
    setRowSelection({});
    setSelectionEnabled(false);
  };

  const goToParentFolder = () => {
    if (!currentFolder) {
      return;
    }
    setCurrentFolderId(currentFolder.parentId ?? null);
    setRowSelection({});
    setSelectionEnabled(false);
  };

  const handleCreateFolder = async () => {
    if (!canAssetCreate) {
      return;
    }
    setNewFolderName("");
    setIsCreateFolderOpen(true);
  };

  const requestDeleteFolder = (folder: MediaFolder) => {
    if (!canManageAssets) {
      return;
    }
    setDeleteFolderTarget(folder);
    setIsDeleteFolderOpen(true);
  };

  const confirmCreateFolder = async () => {
    const name = newFolderName.trim();
    if (!name) {
      return;
    }
    setIsFolderActionLoading(true);
    try {
      await fileManagerService.createFolder({
        name,
        parentId: currentFolderId ?? undefined,
      });
      setIsCreateFolderOpen(false);
      setNewFolderName("");
      await loadMediaItems();
      toast.success("Folder created successfully");
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to create folder"));
    } finally {
      setIsFolderActionLoading(false);
    }
  };

  const confirmDeleteFolder = async () => {
    if (!deleteFolderTarget) {
      return;
    }

    setIsFolderActionLoading(true);
    try {
      await fileManagerService.deleteFolder(deleteFolderTarget.id);
      if (currentFolderId === deleteFolderTarget.id) {
        setCurrentFolderId(deleteFolderTarget.parentId ?? null);
      }
      setDeleteFolderTarget(null);
      setIsDeleteFolderOpen(false);
      await loadMediaItems();
      toast.success("Folder deleted successfully");
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to delete folder"));
    } finally {
      setIsFolderActionLoading(false);
    }
  };

  const handleSelectAll = () => {
    const newSelection: RowSelectionState = {};
    filteredFiles.forEach((f) => { newSelection[f.id] = true; });
    setRowSelection(newSelection);
  };

  const handleExitSelection = () => {
    setSelectionEnabled(false);
    setRowSelection({});
  };

  const handleQuickView = (file: MediaFile) => {
    setQuickViewFile(file);
    setEditingFile({ ...file });
    setSheetMode("view");
    setIsQuickViewOpen(true);
  };

  const handleEditMetadata = (file: MediaFile) => {
    setQuickViewFile(file);
    setEditingFile({ ...file });
    setSheetMode("edit");
    setIsQuickViewOpen(true);
  };

  const handleDelete = async (fileId: string) => {
    const fileName = files.find((f) => f.id === fileId)?.name;
    if (
      !(await confirmAction({
        title: fileName ? `Delete "${fileName}"?` : "Delete this file?",
        description: "This cannot be undone.",
        confirmLabel: "Delete",
      }))
    )
      return;
    try {
      await fileManagerService.deleteFile(fileId);
      setFiles((prev) => prev.filter((f) => f.id !== fileId));
      if (quickViewFile?.id === fileId) setIsQuickViewOpen(false);
      setRowSelection((prev) => {
        const next = { ...prev };
        delete next[fileId];
        return next;
      });
      toast.success("File deleted successfully");
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to delete file"));
    }
  };

  const handleBulkDelete = async () => {
    const selectedIds = Object.keys(rowSelection);
    if (selectedIds.length === 0) return;
    if (
      !(await confirmAction({
        title: `Delete ${selectedIds.length} file${selectedIds.length === 1 ? "" : "s"}?`,
        description: "This cannot be undone.",
        confirmLabel: "Delete",
      }))
    )
      return;
    try {
      await Promise.all(selectedIds.map((id) => fileManagerService.deleteFile(id)));
      setFiles((prev) => prev.filter((f) => !selectedIds.includes(f.id)));
      if (quickViewFile && selectedIds.includes(quickViewFile.id)) {
        setIsQuickViewOpen(false);
      }
      setRowSelection({});
      setSelectionEnabled(false);
      toast.success(
        `${selectedIds.length} file${selectedIds.length !== 1 ? "s" : ""} deleted successfully`,
      );
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to delete selected files"));
    }
  };

  const handleSaveMetadata = async () => {
    if (!editingFile) return;
    try {
      const saved = await fileManagerService.updateMeta(editingFile.id, {
        title: editingFile.title,
        alt: editingFile.alt,
        caption: editingFile.caption,
        description: editingFile.description,
      });
      const mapped = toMediaFile(saved);
      setFiles((prev) => prev.map((f) => (f.id === mapped.id ? mapped : f)));
      setQuickViewFile(mapped);
      setEditingFile(mapped);
      toast.success("Metadata updated successfully");
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to update metadata"));
    }
  };

  const handleCopyUrl = () => {
    if (!quickViewFile) return;
    navigator.clipboard.writeText(quickViewFile.url);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const addFilesToQueue = (fileList: FileList) => {
    const queued = Array.from(fileList).map((file) => ({
      id: `${Date.now()}-${Math.random()}`,
      name: file.name,
      progress: 0,
      size: file.size,
      type: file.type || "application/octet-stream",
      file,
      status:
        file.size === 0 || file.size > FILE_MANAGER_MAX_UPLOAD_BYTES
          ? ("blocked" as UploadQueueStatus)
          : ("pending" as UploadQueueStatus),
      previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
      error:
        file.size === 0
          ? "File is empty. Please choose a valid file."
          : file.size > FILE_MANAGER_MAX_UPLOAD_BYTES
            ? "File is too large. Maximum size is 10 MB per file."
            : undefined,
      canUpload: file.size > 0 && file.size <= FILE_MANAGER_MAX_UPLOAD_BYTES,
    }));
    setUploadQueue((prev) => [...prev, ...queued]);
  };

  const clearUploadQueue = () => {
    uploadQueue.forEach((item) => {
      if (item.previewUrl) {
        URL.revokeObjectURL(item.previewUrl);
      }
    });
    setUploadQueue([]);
    if (uploadFileInputRef.current) {
      uploadFileInputRef.current.value = "";
    }
  };

  const uploadQueuedFiles = async () => {
    const queue = uploadQueue.filter(
      (item) =>
        item.canUpload &&
        (item.status === "pending" || item.status === "error"),
    );
    if (queue.length === 0) {
      return;
    }

    let successCount = 0;
    for (const item of queue) {
      setUploadQueue((prev) =>
        prev.map((file) =>
          file.id === item.id
            ? { ...file, status: "uploading", progress: 0, error: undefined }
            : file,
        ),
      );

      try {
        const uploaded = await fileManagerService.uploadFile(item.file, {
          folderId: currentFolderId ?? undefined,
          onProgress: (progress) => {
            setUploadQueue((prev) =>
              prev.map((file) =>
                file.id === item.id ? { ...file, progress } : file,
              ),
            );
          },
        });
        successCount += 1;
        setFiles((prev) => [toMediaFile(uploaded), ...prev]);
        setUploadQueue((prev) =>
          prev.map((file) =>
            file.id === item.id
              ? { ...file, status: "success", progress: 100 }
              : file,
          ),
        );
      } catch (error) {
        const message = getErrorMessage(error, `Failed to upload ${item.name}`);
        setUploadQueue((prev) =>
          prev.map((file) =>
            file.id === item.id
              ? { ...file, status: "error", error: message }
              : file,
          ),
        );
        toast.error(message);
      }
    }

    if (successCount > 0) {
      toast.success(
        `${successCount} file${successCount !== 1 ? "s" : ""} uploaded successfully`,
      );
    }
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer.types?.includes("Files")) {
      setDragCounter((prev) => prev + 1);
      setIsDragging(true);
    }
  };
  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const n = dragCounter - 1;
    setDragCounter(n);
    if (n === 0) setIsDragging(false);
  };
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    setDragCounter(0);
    if (e.dataTransfer.files?.length > 0) addFilesToQueue(e.dataTransfer.files);
  };

  useEffect(() => {
    if (!isUploadOpen) {
      setUploadQueue((prev) => {
        prev.forEach((item) => {
          if (item.previewUrl) {
            URL.revokeObjectURL(item.previewUrl);
          }
        });
        return [];
      });
      setIsDragging(false);
      setDragCounter(0);
    }
  }, [isUploadOpen]);

  useEffect(() => {
    void loadMediaItems();
  }, [loadMediaItems]);

  // Toggle selection for a file
  const toggleFileSelection = (fileId: string) => {
    setRowSelection((prev) => {
      const next = { ...prev };
      if (next[fileId]) {
        delete next[fileId];
      } else {
        next[fileId] = true;
      }
      return next;
    });
  };

  // Handle click on grid card or list row
  const handleItemClick = (file: MediaFile) => {
    if (selectionEnabled) {
      toggleFileSelection(file.id);
    } else {
      handleQuickView(file);
    }
  };

  // Trigger delete confirmation (single)
  const requestDeleteSingle = (fileId: string, fileName: string) => {
    if (!canManageAssets) {
      return;
    }
    setDeleteConfirm({ type: "single", fileId, fileName });
  };

  // Trigger delete confirmation (bulk)
  const requestDeleteBulk = () => {
    if (!canManageAssets) {
      return;
    }
    setDeleteConfirm({ type: "bulk", count: selectedCount });
  };

  // Execute confirmed delete
  const confirmDeleteAction = async () => {
    if (!deleteConfirm) return;
    if (deleteConfirm.type === "single") {
      await handleDelete(deleteConfirm.fileId);
    } else {
      await handleBulkDelete();
    }
    setDeleteConfirm(null);
  };

  return (
    <>
      {/* Page Header */}
      <PageHeader
        title="All Media"
        breadcrumbs={[
          { label: "Media" },
          { label: "All Media" },
        ]}
        actions={
          <div className="flex items-center gap-2">
            {/* Selection Controls */}
            {canManageAssets && selectionEnabled ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs"
                  onClick={allVisibleSelected ? () => setRowSelection({}) : handleSelectAll}
                >
                  <CheckCheck className="w-3.5 h-3.5 mr-1.5" />
                  {allVisibleSelected ? "Deselect All" : "Select All"}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-xs text-gray-500 dark:text-zinc-400"
                  onClick={handleExitSelection}
                >
                  <X className="w-3.5 h-3.5 mr-1" />
                  Cancel
                </Button>
                <div className="w-px h-5 bg-gray-200 dark:bg-zinc-800" />
              </>
            ) : canManageAssets ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs"
                  onClick={() => setSelectionEnabled(true)}
                >
                  <CheckSquare className="w-3.5 h-3.5 mr-1.5" />
                  Select
                </Button>
                <div className="w-px h-5 bg-gray-200 dark:bg-zinc-800" />
              </>
            ) : null}
            {/* View Toggle */}
            <div className="flex gap-px border border-gray-200 dark:border-zinc-800 rounded-md overflow-hidden">
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "h-8 w-8 p-0 rounded-none",
                  viewMode === "list"
                    ? "bg-zinc-800 dark:bg-zinc-700 text-white"
                    : "text-gray-500 dark:text-zinc-400"
                )}
                onClick={() => setViewMode("list")}
              >
                <List className="h-4 w-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className={cn(
                  "h-8 w-8 p-0 rounded-none",
                  viewMode === "grid"
                    ? "bg-zinc-800 dark:bg-zinc-700 text-white"
                    : "text-gray-500 dark:text-zinc-400"
                )}
                onClick={() => setViewMode("grid")}
              >
                <Grid3x3 className="h-4 w-4" />
              </Button>
            </div>
            {/* Upload Button */}
            {canAssetCreate && (
              <Button
                size="sm"
                className="flex items-center justify-center uppercase text-xs"
                style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
                onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = "var(--brand-primary-hover)"; }}
                onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = "var(--brand-primary)"; }}
                onClick={() => setIsUploadOpen(true)}
              >
                <Upload className="w-3.5 h-3.5" />
                <span className="leading-none">Upload Files</span>
              </Button>
            )}
          </div>
        }
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col md:flex-row gap-3">
              {/* Search */}
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search files..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
              </div>

              {/* Type Filter */}
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger className="w-full md:w-[160px]">
                  <SelectValue placeholder="All Types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="images">Images</SelectItem>
                  <SelectItem value="documents">Documents</SelectItem>
                </SelectContent>
              </Select>

            </div>
          </Card>
        }
      />

      {/* Content */}
      <div className={`px-4 pb-4 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <Card className="p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="text-sm text-gray-700 dark:text-zinc-300 flex items-center gap-1.5 flex-wrap">
              <span className="font-medium">Folder:</span>
              <button
                className={cn(
                  "hover:underline",
                  currentFolderId ? "text-[var(--brand-primary)]" : "text-gray-900 dark:text-white",
                )}
                onClick={openRootFolder}
              >
                Root
              </button>
              {currentFolderPath.map((folder) => (
                <span key={folder.id} className="inline-flex items-center gap-1.5">
                  <span className="text-gray-400">/</span>
                  <button
                    className={cn(
                      "hover:underline",
                      folder.id === currentFolderId
                        ? "text-gray-900 dark:text-white"
                        : "text-[var(--brand-primary)]",
                    )}
                    onClick={() => openFolder(folder.id)}
                  >
                    {folder.name}
                  </button>
                </span>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <div className="text-xs text-gray-500 dark:text-zinc-500">
                {filteredFolders.length} folder{filteredFolders.length !== 1 ? "s" : ""} •{" "}
                {filteredFiles.length} file{filteredFiles.length !== 1 ? "s" : ""}
              </div>
              {canAssetCreate && (
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs h-8"
                  onClick={() => void handleCreateFolder()}
                >
                  New Folder
                </Button>
              )}
              {currentFolder && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs h-8"
                    onClick={goToParentFolder}
                  >
                    Back
                  </Button>
                </>
              )}
            </div>
          </div>
        </Card>
        {viewMode === "list" ? (
          /* List View - Custom Combined List */
          <Card className="overflow-hidden">
            {filteredFolders.length === 0 && filteredFiles.length === 0 ? (
              <div className="flex flex-col items-center py-16">
                <ImageIcon className="h-10 w-10 text-gray-300 dark:text-zinc-700 mb-3" />
                <p className="text-sm text-gray-500 dark:text-zinc-500">
                  {searchQuery || typeFilter !== "all"
                    ? "No items match your filters"
                    : "No files uploaded yet"}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-gray-200 dark:divide-zinc-800">
                <div className="grid grid-cols-[minmax(0,1fr)_120px_120px_140px_80px] gap-4 px-4 py-3 text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-zinc-500">
                  <div>File</div>
                  <div>Type</div>
                  <div>Size</div>
                  <div>Uploaded</div>
                  <div>Actions</div>
                </div>

                {filteredFolders.map((folder) => (
                  <div
                    key={folder.id}
                    className="grid grid-cols-[minmax(0,1fr)_120px_120px_140px_80px] gap-4 px-4 py-3 hover:bg-gray-50 dark:hover:bg-zinc-900/50 cursor-pointer"
                    onClick={() => openFolder(folder.id)}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-lg flex items-center justify-center bg-amber-50 dark:bg-amber-950/20 border border-amber-200/50 dark:border-amber-900/30">
                        <Folder className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                          {folder.name}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-zinc-500">
                          Folder
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center">
                      <Badge
                        variant="outline"
                        className="text-xs bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20"
                      >
                        FOLDER
                      </Badge>
                    </div>
                    <div className="flex items-center text-sm text-gray-600 dark:text-zinc-400">
                      {(folderItemCounts.get(folder.id) ?? 0).toString()} item
                      {(folderItemCounts.get(folder.id) ?? 0) !== 1 ? "s" : ""}
                    </div>
                    <div className="flex items-center text-sm text-gray-600 dark:text-zinc-400">
                      {formatDate(folder.createdAt)}
                    </div>
                    <div className="flex items-center">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-gray-600 dark:text-zinc-400"
                            onClick={stopEventPropagation}
                            onPointerDown={stopEventPropagation}
                          >
                            <MoreVertical className="w-4 h-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          onClick={stopEventPropagation}
                          onPointerDown={stopEventPropagation}
                        >
                          <DropdownMenuItem
                            onClick={(e) => {
                              stopEventPropagation(e);
                              openFolder(folder.id);
                            }}
                          >
                            <Eye className="w-4 h-4 mr-2" />
                            Open
                          </DropdownMenuItem>
                          {canManageAssets && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-red-600 dark:text-red-400"
                                onClick={(e) => {
                                  stopEventPropagation(e);
                                  requestDeleteFolder(folder);
                                }}
                              >
                                <Trash2 className="w-4 h-4 mr-2" />
                                Delete Folder
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                ))}

                {filteredFiles.map((file) => (
                  <div
                    key={file.id}
                    className={cn(
                      "grid grid-cols-[minmax(0,1fr)_120px_120px_140px_80px] gap-4 px-4 py-3 hover:bg-gray-50 dark:hover:bg-zinc-900/50 cursor-pointer",
                      rowSelection[file.id] && "bg-[var(--brand-primary)]/5"
                    )}
                    onClick={() => handleItemClick(file)}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {selectionEnabled && (
                        <div onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={!!rowSelection[file.id]}
                            onCheckedChange={(checked) => {
                              setRowSelection((prev) => {
                                const next = { ...prev };
                                if (checked) next[file.id] = true;
                                else delete next[file.id];
                                return next;
                              });
                            }}
                          />
                        </div>
                      )}
                      <div className="w-10 h-10 rounded-lg overflow-hidden flex-shrink-0 border border-gray-200 dark:border-zinc-800 bg-gray-100 dark:bg-zinc-900">
                        {file.type.startsWith("image/") ? (
                          <FilePreviewImage
                            src={file.url}
                            alt={file.alt || file.name}
                            className="w-full h-full object-cover"
                            fallback={
                              <div className="w-full h-full flex items-center justify-center">
                                {(() => {
                                  const Icon = getFileIcon(file.type);
                                  return <Icon className="w-5 h-5 text-gray-400 dark:text-zinc-500" />;
                                })()}
                              </div>
                            }
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            {(() => {
                              const Icon = getFileIcon(file.type);
                              return <Icon className="w-5 h-5 text-gray-400 dark:text-zinc-500" />;
                            })()}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                          {file.name}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-zinc-500">
                          {file.alt || "-"}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center">
                      <Badge
                        variant="outline"
                        className={cn(
                          "text-xs",
                          file.type.startsWith("image/")
                            ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
                            : "bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20"
                        )}
                      >
                        {getTypeLabel(file.name, file.type)}
                      </Badge>
                    </div>

                    <div className="flex items-center text-sm text-gray-900 dark:text-white">
                      {formatFileSize(file.size)}
                    </div>
                    <div className="flex items-center text-sm text-gray-600 dark:text-zinc-400">
                      {file.uploadedAt}
                    </div>

                    <div className="flex items-center">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-gray-600 dark:text-zinc-400"
                            onClick={stopEventPropagation}
                            onPointerDown={stopEventPropagation}
                          >
                            <MoreVertical className="w-4 h-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          onClick={stopEventPropagation}
                          onPointerDown={stopEventPropagation}
                        >
                          <DropdownMenuItem
                            onClick={(e) => {
                              stopEventPropagation(e);
                              void handleQuickView(file);
                            }}
                          >
                            <Eye className="w-4 h-4 mr-2" />
                            Quick View
                          </DropdownMenuItem>
                          {canAssetUpdate && (
                            <DropdownMenuItem
                              onClick={(e) => {
                                stopEventPropagation(e);
                                handleEditMetadata(file);
                              }}
                            >
                              <Edit className="w-4 h-4 mr-2" />
                              Edit Metadata
                            </DropdownMenuItem>
                          )}
                          {canManageAssets && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-red-600 dark:text-red-400"
                                onClick={(e) => {
                                  stopEventPropagation(e);
                                  requestDeleteSingle(file.id, file.name);
                                }}
                              >
                                <Trash2 className="w-4 h-4 mr-2" />
                                Delete
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        ) : (
          /* Grid View */
          <Card className="p-4">
            {filteredFolders.length === 0 && filteredFiles.length === 0 ? (
              <div className="flex flex-col items-center py-16">
                <ImageIcon className="h-10 w-10 text-gray-300 dark:text-zinc-700 mb-3" />
                <p className="text-sm text-gray-500 dark:text-zinc-500">
                  {searchQuery || typeFilter !== "all"
                    ? "No items match your filters"
                    : "No media items found in this folder"}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
                {filteredFolders.map((folder) => (
                  <button
                    key={folder.id}
                    className="group relative aspect-square rounded-lg border overflow-hidden transition-all border-gray-200 dark:border-zinc-800 hover:border-[var(--brand-primary)] dark:hover:border-[var(--brand-primary)] bg-amber-50 dark:bg-amber-950/20"
                    onClick={() => openFolder(folder.id)}
                  >
                    <div className="w-full h-full flex flex-col items-center justify-center gap-1.5 px-2">
                      <Folder className="h-8 w-8 text-amber-600 dark:text-amber-400" />
                      <span className="text-[0.625rem] text-gray-700 dark:text-zinc-300 px-2 text-center truncate w-full">
                        {folder.name}
                      </span>
                      <span className="text-[0.625rem] text-gray-500 dark:text-zinc-500">
                        {(folderItemCounts.get(folder.id) ?? 0).toString()} item
                        {(folderItemCounts.get(folder.id) ?? 0) !== 1 ? "s" : ""}
                      </span>
                      <span className="text-[0.625rem] text-gray-500 dark:text-zinc-500">
                        {formatDate(folder.createdAt)}
                      </span>
                    </div>
                    <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 p-0 bg-black/20 hover:bg-black/30 text-white"
                            onClick={stopEventPropagation}
                            onPointerDown={stopEventPropagation}
                          >
                            <MoreVertical className="h-3.5 w-3.5" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          onClick={stopEventPropagation}
                          onPointerDown={stopEventPropagation}
                        >
                          <DropdownMenuItem
                            onClick={(e) => {
                              stopEventPropagation(e);
                              openFolder(folder.id);
                            }}
                          >
                            <Eye className="w-4 h-4 mr-2" />
                            Open
                          </DropdownMenuItem>
                          {canManageAssets && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-red-600 dark:text-red-400"
                                onClick={(e) => {
                                  stopEventPropagation(e);
                                  requestDeleteFolder(folder);
                                }}
                              >
                                <Trash2 className="w-4 h-4 mr-2" />
                                Delete Folder
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </button>
                ))}
                {filteredFiles.map((file) => {
                  const isSelected = !!rowSelection[file.id];
                  return (
                  <div
                    key={file.id}
                    className={cn(
                      "group relative aspect-square rounded-lg border overflow-hidden cursor-pointer transition-all",
                      isSelected
                        ? "border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]/30"
                        : "border-gray-200 dark:border-zinc-800 hover:border-[var(--brand-primary)] dark:hover:border-[var(--brand-primary)]"
                    )}
                    onClick={() => handleItemClick(file)}
                  >
                    {file.type.startsWith("image/") ? (
                      <FilePreviewImage
                        src={file.url}
                        alt={file.alt || file.name}
                        className="w-full h-full object-cover"
                        fallback={
                          <div className="w-full h-full flex flex-col items-center justify-center bg-gray-50 dark:bg-zinc-900 gap-2">
                            {(() => {
                              const Icon = getFileIcon(file.type);
                              return <Icon className="h-8 w-8 text-gray-400 dark:text-zinc-500" />;
                            })()}
                            <span className="text-[0.625rem] text-gray-500 dark:text-zinc-500 px-2 text-center truncate w-full">
                              {file.name}
                            </span>
                          </div>
                        }
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-gray-50 dark:bg-zinc-900 gap-2">
                        {(() => {
                          const Icon = getFileIcon(file.type);
                          return <Icon className="h-8 w-8 text-gray-400 dark:text-zinc-500" />;
                        })()}
                        <span className="text-[0.625rem] text-gray-500 dark:text-zinc-500 px-2 text-center truncate w-full">
                          {file.name}
                        </span>
                      </div>
                    )}

                    {/* Hover overlay */}
                    <div className={cn(
                      "absolute inset-0 transition-all",
                      isSelected ? "bg-black/20" : "bg-black/0 group-hover:bg-black/50"
                    )} />

                    {/* Selection checkbox - only in selection mode */}
                    {selectionEnabled && (
                    <div
                      className={cn(
                        "absolute top-2 left-2 z-10 transition-opacity",
                        isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                      )}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={(checked) => {
                          setRowSelection((prev) => {
                            const next = { ...prev };
                            if (checked) {
                              next[file.id] = true;
                            } else {
                              delete next[file.id];
                            }
                            return next;
                          });
                        }}
                        className="h-5 w-5 border-2 border-white/80 bg-black/30 data-[state=checked]:bg-[var(--brand-primary)] data-[state=checked]:border-[var(--brand-primary)]"
                      />
                    </div>
                    )}

                    {/* Hover actions */}
                    <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 p-0 bg-white/20 hover:bg-white/30 text-white"
                            onClick={stopEventPropagation}
                            onPointerDown={stopEventPropagation}
                          >
                            <MoreVertical className="h-3.5 w-3.5" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          onClick={stopEventPropagation}
                          onPointerDown={stopEventPropagation}
                        >
                          <DropdownMenuItem
                            onClick={(e) => {
                              stopEventPropagation(e);
                              handleQuickView(file);
                            }}
                          >
                            <Eye className="w-4 h-4 mr-2" />
                            Quick View
                          </DropdownMenuItem>
                          {canAssetUpdate && (
                            <DropdownMenuItem
                              onClick={(e) => {
                                stopEventPropagation(e);
                                handleEditMetadata(file);
                              }}
                            >
                              <Edit className="w-4 h-4 mr-2" />
                              Edit Metadata
                            </DropdownMenuItem>
                          )}
                          {canManageAssets && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-red-600 dark:text-red-400"
                                onClick={(e) => {
                                  stopEventPropagation(e);
                                  requestDeleteSingle(file.id, file.name);
                                }}
                              >
                                <Trash2 className="w-4 h-4 mr-2" />
                                Delete
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    {/* File name on hover */}
                    <div className="absolute bottom-0 left-0 right-0 p-2 bg-black/70 text-white text-[0.625rem] truncate opacity-0 group-hover:opacity-100 transition-opacity">
                      {file.name}
                    </div>
                  </div>
                  );
                })}
              </div>
            )}
          </Card>
        )}
      </div>

      {/* Bulk Delete Bar */}
                {canManageAssets && hasSelection && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-zinc-900 dark:bg-zinc-800 border border-zinc-700 rounded-lg shadow-2xl px-5 py-3 flex items-center gap-4">
          <span className="text-sm text-white">
            {selectedCount} file{selectedCount !== 1 ? "s" : ""} selected
          </span>
          <div className="w-px h-5 bg-zinc-700" />
          <Button
            size="sm"
            variant="ghost"
            className="text-zinc-400 hover:text-white hover:bg-zinc-700"
            onClick={() => setRowSelection({})}
          >
            <X className="w-4 h-4 mr-1.5" />
            Clear
          </Button>
          <Button
            size="sm"
            className="bg-red-600 hover:bg-red-700 text-white"
            onClick={requestDeleteBulk}
          >
            <Trash2 className="w-4 h-4 mr-1.5" />
            Delete Selected
          </Button>
        </div>
      )}

      {/* Quick View Sheet */}
      <Sheet open={isQuickViewOpen} onOpenChange={setIsQuickViewOpen}>
        <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-full overflow-hidden [&>button]:z-10">
          <SheetHeader variant="brand">
            <div className="flex items-start justify-between">
              <div>
                <SheetTitle className="truncate pr-4">
                  {quickViewFile?.name}
                </SheetTitle>
                <p className="text-xs text-white/80 mt-0.5">
                  {sheetMode === "view" ? "Quick View" : "Edit Metadata"}
                </p>
              </div>
            </div>
            <SheetDescription className="sr-only">
              {sheetMode === "view" ? "File preview and details" : "Edit file metadata"}
            </SheetDescription>
          </SheetHeader>

          <ScrollArea className="flex-1 min-h-0">
            <div className="p-6 space-y-5">
              {/* Preview - only in view mode */}
              {sheetMode === "view" && (
              <div className="rounded-lg overflow-hidden border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
                {quickViewFile?.type.startsWith("image/") ? (
                  <FilePreviewImage
                    src={quickViewFile.url}
                    alt={quickViewFile.alt || quickViewFile.name}
                    className="w-full h-52 object-cover"
                    fallback={
                      <div className="w-full h-52 flex flex-col items-center justify-center gap-3">
                        {(() => {
                          const Icon = getFileIcon(quickViewFile?.type || "");
                          return <Icon className="h-14 w-14 text-gray-400 dark:text-zinc-500" />;
                        })()}
                        <span className="text-sm text-gray-500 dark:text-zinc-500">
                          Document file
                        </span>
                      </div>
                    }
                  />
                ) : (
                  <div className="w-full h-52 flex flex-col items-center justify-center gap-3">
                    {(() => {
                      const Icon = getFileIcon(quickViewFile?.type || "");
                      return <Icon className="h-14 w-14 text-gray-400 dark:text-zinc-500" />;
                    })()}
                    <span className="text-sm text-gray-500 dark:text-zinc-500">
                      Document file
                    </span>
                  </div>
                )}
              </div>
              )}

              {/* File Info - only in view mode */}
              {sheetMode === "view" && (
              <div className="grid grid-cols-2 gap-3 p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                <div>
                  <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-600 mb-0.5">
                    Size
                  </p>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">
                    {quickViewFile ? formatFileSize(quickViewFile.size) : "\u2014"}
                  </p>
                </div>
                <div>
                  <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-600 mb-0.5">
                    Type
                  </p>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">
                    {quickViewFile?.type.split("/")[1]?.toUpperCase() || "\u2014"}
                  </p>
                </div>
                <div className="col-span-2">
                  <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-600 mb-0.5">
                    Uploaded
                  </p>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">
                    {quickViewFile?.uploadedAt || "\u2014"}
                  </p>
                </div>
              </div>
              )}

              {/* File URL - only in view mode */}
              {sheetMode === "view" && (
              <div>
                <Label className="text-xs font-medium text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  File URL
                </Label>
                <div className="flex gap-2">
                  <Input
                    value={quickViewFile?.url || ""}
                    readOnly
                    className="flex-1 text-xs"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-shrink-0"
                    onClick={handleCopyUrl}
                  >
                    {copiedUrl ? (
                      <Check className="h-4 w-4 text-green-500" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              </div>
              )}

              {sheetMode === "view" && (
              <div className="border-t border-gray-200 dark:border-zinc-800" />
              )}

              {/* Metadata - View Mode (read-only) */}
              {sheetMode === "view" && (
                <div className="space-y-4">
                  <p className="text-xs font-semibold text-gray-500 dark:text-zinc-500 uppercase tracking-wider">
                    Metadata
                  </p>
                  <div className="space-y-3">
                    {([
                      { label: "Alt Text", value: quickViewFile?.alt },
                      { label: "Title", value: quickViewFile?.title },
                      { label: "Caption", value: quickViewFile?.caption },
                      { label: "Description", value: quickViewFile?.description },
                    ] as const).map(({ label, value }) => (
                      <div key={label}>
                        <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-600 mb-0.5">
                          {label}
                        </p>
                        <p className="text-sm text-gray-900 dark:text-white">
                          {value || <span className="text-gray-400 dark:text-zinc-600 italic">Not set</span>}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Metadata - Edit Mode */}
              {sheetMode === "edit" && (
                <div className="space-y-4">
                  <p className="text-xs font-semibold text-gray-500 dark:text-zinc-500 uppercase tracking-wider">
                    Metadata
                  </p>

                  <div>
                    <Label className="text-xs font-medium text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Alt Text
                    </Label>
                    <Input
                      placeholder="Describe this image for accessibility..."
                      value={editingFile?.alt || ""}
                      onChange={(e) =>
                        setEditingFile((prev) =>
                          prev ? { ...prev, alt: e.target.value } : prev
                        )
                      }
                    />
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-600 mt-1">
                      Used for screen readers and SEO
                    </p>
                  </div>

                  <div>
                    <Label className="text-xs font-medium text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Title
                    </Label>
                    <Input
                      placeholder="Image title"
                      value={editingFile?.title || ""}
                      onChange={(e) =>
                        setEditingFile((prev) =>
                          prev ? { ...prev, title: e.target.value } : prev
                        )
                      }
                    />
                  </div>

                  <div>
                    <Label className="text-xs font-medium text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Caption
                    </Label>
                    <Textarea
                      placeholder="Add a caption..."
                      value={editingFile?.caption || ""}
                      onChange={(e) =>
                        setEditingFile((prev) =>
                          prev ? { ...prev, caption: e.target.value } : prev
                        )
                      }
                      className="min-h-[72px] resize-none"
                    />
                  </div>

                  <div>
                    <Label className="text-xs font-medium text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Description
                    </Label>
                    <Textarea
                      placeholder="Detailed description..."
                      value={editingFile?.description || ""}
                      onChange={(e) =>
                        setEditingFile((prev) =>
                          prev ? { ...prev, description: e.target.value } : prev
                        )
                      }
                      className="min-h-[88px] resize-none"
                    />
                  </div>
                </div>
              )}
            </div>
          </ScrollArea>

          {/* Footer Actions */}
          <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-gray-200 dark:border-zinc-800 flex-shrink-0">
            {canManageAssets ? (
              <Button
                variant="outline"
                size="sm"
                className="border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                onClick={() =>
                  quickViewFile && requestDeleteSingle(quickViewFile.id, quickViewFile.name)
                }
              >
                <Trash2 className="w-4 h-4 mr-1.5" />
                Delete
              </Button>
            ) : (
              <div />
            )}
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsQuickViewOpen(false)}
              >
                {sheetMode === "view" ? "Close" : "Cancel"}
              </Button>
              {sheetMode === "view" ? (
                canAssetUpdate && (
                <Button
                  size="sm"
                  style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
                  onClick={() => {
                    if (quickViewFile) {
                      setEditingFile({ ...quickViewFile });
                      setSheetMode("edit");
                    }
                  }}
                >
                  <Edit className="w-4 h-4 mr-1.5" />
                  Edit Metadata
                </Button>
                )
              ) : (
                <Button
                  size="sm"
                  style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
                  onClick={() => {
                    void handleSaveMetadata();
                    setSheetMode("view");
                  }}
                >
                  Save Changes
                </Button>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* Upload Modal */}
      <Dialog open={canAssetCreate && isUploadOpen} onOpenChange={setIsUploadOpen}>
        <DialogContent className="!max-w-2xl !w-[95vw] !h-[min(720px,calc(100dvh-2rem))] !max-h-[calc(100dvh-2rem)] p-0 gap-0 overflow-hidden flex flex-col">
          <DialogHeader className="m-4 mb-0 flex-shrink-0">
            <DialogTitle>Upload Files</DialogTitle>
            <DialogDescription className="text-xs">
              Uploading to: {currentFolderPath.length > 0
                ? `Root / ${currentFolderPath.map((f) => f.name).join(" / ")}`
                : "Root"}
            </DialogDescription>
          </DialogHeader>

          <div
            className="flex-1 relative min-h-0"
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            {/* Drag overlay */}
            {isDragging && (
              <div className="absolute inset-0 z-50 bg-[var(--brand-primary)]/10 border-4 border-dashed border-[var(--brand-primary)] flex items-center justify-center pointer-events-none">
                <div className="bg-white dark:bg-zinc-900 rounded-lg p-8 shadow-xl border border-gray-200 dark:border-zinc-800 text-center">
                  <UploadCloud className="h-14 w-14 text-[var(--brand-primary)] mx-auto mb-3" />
                  <p className="text-base font-semibold text-gray-900 dark:text-white">
                    Drop files here to upload
                  </p>
                  <p className="text-sm text-gray-500 dark:text-zinc-500 mt-1">
                    Files will be added to upload queue
                  </p>
                </div>
              </div>
            )}

            <ScrollArea className="h-full min-h-0 overflow-hidden">
              <div className="min-w-0 px-6 py-5">
                {uploadQueue.length === 0 ? (
                  <div
                    className="border-2 border-dashed border-gray-300 dark:border-zinc-700 rounded-lg p-12 text-center cursor-pointer hover:border-[var(--brand-primary)] dark:hover:border-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/5 transition-all"
                    onClick={() => canAssetCreate && uploadFileInputRef.current?.click()}
                  >
                    <UploadCloud className="h-14 w-14 text-gray-400 dark:text-zinc-600 mx-auto mb-4" />
                    <h3 className="text-base font-semibold text-gray-900 dark:text-white mb-2">
                      Drag & Drop Files Here
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-zinc-500 mb-5">
                      or click to browse from your computer
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      className="border-[var(--brand-primary)] text-[var(--brand-primary)] hover:bg-[var(--brand-primary)] hover:text-white"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!canAssetCreate) return;
                          uploadFileInputRef.current?.click();
                        }}
                    >
                      <UploadCloud className="h-3.5 w-3.5 mr-1.5" />
                      Select Files
                    </Button>
                    <p className="text-xs text-gray-400 dark:text-zinc-600 mt-4">
                      Supports: Images, PDF, Office docs, video, audio, archives (Max 10MB each)
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm font-semibold text-gray-900 dark:text-white mb-3">
                      {uploadQueue.length} file
                      {uploadQueue.length !== 1 ? "s" : ""} in queue
                    </p>
                    {failedUploadCount > 0 && (
                      <div className="mb-3 flex min-w-0 gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/20 dark:text-red-300">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <div className="min-w-0 max-w-full">
                          <p className="font-medium">
                            {failedUploadCount} file
                            {failedUploadCount !== 1 ? "s" : ""} failed to upload
                          </p>
                          {firstUploadError && (
                            <p className="mt-0.5 max-w-full break-all text-xs leading-5">
                              {firstUploadError}
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                    {uploadQueue.map((file) => (
                      <div
                        key={file.id}
                        className="min-w-0 overflow-hidden bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-lg p-4"
                      >
                        <div className="flex min-w-0 items-center gap-3 mb-2">
                          {file.previewUrl ? (
                            <img
                              src={file.previewUrl}
                              alt={file.name}
                              className="h-10 w-10 shrink-0 rounded object-cover border border-gray-200 dark:border-zinc-800"
                            />
                          ) : (() => {
                              const Icon = file.type.startsWith("image/")
                                ? ImageIcon
                                : getFileIcon(file.type);
                              return <Icon className="h-5 w-5 text-gray-400 flex-shrink-0" />;
                            })()}
                          <div className="flex-1 min-w-0">
                            <p className="max-w-full break-all text-sm font-medium leading-5 text-gray-900 dark:text-white">
                              {file.name}
                            </p>
                            <div className="flex items-center gap-2 mt-1">
                              <p className="text-xs text-gray-500 dark:text-zinc-500">
                                {formatFileSize(file.size)}
                              </p>
                              <Badge
                                variant="outline"
                                className={cn(
                                  "text-[0.625rem]",
                                  file.status === "success" &&
                                    "text-green-600 border-green-200 dark:border-green-900/50",
                                  file.status === "error" &&
                                    "text-red-600 border-red-200 dark:border-red-900/50",
                                  file.status === "blocked" &&
                                    "text-red-600 border-red-200 dark:border-red-900/50",
                                  file.status === "uploading" &&
                                    "text-[var(--brand-primary)] border-[var(--brand-primary)]/30",
                                )}
                              >
                                {file.status === "pending" && "Queued"}
                                {file.status === "uploading" && `Uploading ${file.progress}%`}
                                {file.status === "success" && "Uploaded"}
                                {file.status === "error" && "Failed"}
                                {file.status === "blocked" && "Blocked"}
                              </Badge>
                            </div>
                            {file.error && (
                              <p className="mt-1 max-w-full break-all text-xs leading-5 text-red-600 dark:text-red-400">
                                {file.error}
                              </p>
                            )}
                          </div>
                          <span className="shrink-0 text-xs font-medium text-[var(--brand-primary)]">
                            {file.progress}%
                          </span>
                        </div>
                        <Progress value={file.progress} className="h-1.5" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </ScrollArea>
          </div>

          {/* Footer */}
          <DialogFooter className="px-6 py-4 flex-shrink-0 sm:justify-between">
            <p className="text-xs text-gray-500 dark:text-zinc-500">
              {uploadQueue.length > 0
                ? `${uploadQueue.filter((f) => f.status === "success").length}/${uploadQueue.length} uploaded`
                : `${visibleFiles.length} file${visibleFiles.length !== 1 ? "s" : ""} in ${currentFolder?.name ?? "Root"} · ${files.length} in all folders`}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              {uploadQueue.length > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={clearUploadQueue}
                  disabled={uploadQueue.some((f) => f.status === "uploading")}
                >
                  Clear
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsUploadOpen(false)}
                disabled={uploadQueue.some((f) => f.status === "uploading")}
              >
                Close
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => canAssetCreate && uploadFileInputRef.current?.click()}
                disabled={uploadQueue.some((f) => f.status === "uploading")}
              >
                <Upload className="h-3.5 w-3.5 mr-1.5" />
                Add More
              </Button>
              {uploadQueue.some(
                (f) =>
                  f.canUpload &&
                  (f.status === "pending" || f.status === "error"),
              ) && (
                <Button
                  size="sm"
                  style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
                  onClick={() => void uploadQueuedFiles()}
                  disabled={uploadQueue.some((f) => f.status === "uploading")}
                >
                  <Upload className="h-3.5 w-3.5 mr-1.5" />
                  Upload
                </Button>
              )}
            </div>
          </DialogFooter>

          <input
            ref={uploadFileInputRef}
            type="file"
            multiple
            accept="*/*"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) {
                addFilesToQueue(e.target.files);
              }
              e.target.value = "";
            }}
          />
        </DialogContent>
      </Dialog>

      <Dialog
        open={canAssetCreate && isCreateFolderOpen}
        onOpenChange={setIsCreateFolderOpen}
      >
        <DialogContent className="!max-w-md">
          <DialogHeader>
            <DialogTitle>Create Folder</DialogTitle>
            <DialogDescription>
              Add a new folder inside {currentFolder ? `"${currentFolder.name}"` : "Root"}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="folder-name" className="text-sm font-medium">
              Folder Name
            </Label>
            <Input
              id="folder-name"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Enter folder name"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void confirmCreateFolder();
                }
              }}
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsCreateFolderOpen(false)}
              disabled={isFolderActionLoading}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
              onClick={() => void confirmCreateFolder()}
              disabled={isFolderActionLoading || !newFolderName.trim()}
            >
              Create Folder
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={canManageAssets && isDeleteFolderOpen}
        onOpenChange={(open) => {
          setIsDeleteFolderOpen(open);
          if (!open) {
            setDeleteFolderTarget(null);
          }
        }}
      >
        <DialogContent className="!max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="flex items-center justify-center w-10 h-10 shrink-0 rounded-full border border-white/40 bg-white/15">
                <AlertTriangle className="w-5 h-5 text-white" />
              </div>
              <div className="min-w-0">
                <DialogTitle>Delete Folder</DialogTitle>
                <DialogDescription className="mt-1 break-words">
                  Are you sure you want to delete{" "}
                  <span className="font-medium text-white break-all">
                    {deleteFolderTarget?.name}
                  </span>
                  ? The folder must be empty.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setIsDeleteFolderOpen(false)}
              disabled={isFolderActionLoading}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              className="bg-red-600 hover:bg-red-700 text-white"
              onClick={() => void confirmDeleteFolder()}
              disabled={isFolderActionLoading}
            >
              <Trash2 className="w-4 h-4 mr-1.5" />
              Delete Folder
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Modal */}
      <Dialog
        open={canManageAssets && !!deleteConfirm}
        onOpenChange={(open) => {
          if (!open) setDeleteConfirm(null);
        }}
      >
        <DialogContent className="!max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="flex items-center justify-center w-10 h-10 shrink-0 rounded-full border border-white/40 bg-white/15">
                <AlertTriangle className="w-5 h-5 text-white" />
              </div>
              <div className="min-w-0">
                <DialogTitle>
                  {deleteConfirm?.type === "bulk" ? "Delete Selected Files" : "Delete File"}
                </DialogTitle>
                <DialogDescription className="mt-1 break-words">
                  {deleteConfirm?.type === "bulk"
                    ? `Are you sure you want to delete ${deleteConfirm.count} file${deleteConfirm.count !== 1 ? "s" : ""}? This action cannot be undone.`
                    : deleteConfirm?.type === "single"
                      ? <>Are you sure you want to delete <span className="font-medium text-white break-all">{deleteConfirm.fileName}</span>? This action cannot be undone.</>
                      : ""}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeleteConfirm(null)}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              className="bg-red-600 hover:bg-red-700 text-white"
              onClick={() => void confirmDeleteAction()}
            >
              <Trash2 className="w-4 h-4 mr-1.5" />
              {deleteConfirm?.type === "bulk" ? `Delete ${deleteConfirm.count} File${deleteConfirm.count !== 1 ? "s" : ""}` : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}





