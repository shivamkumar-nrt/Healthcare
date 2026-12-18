"use client";

import { useState, useRef, useEffect, useCallback, useMemo, type ReactElement } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Search,
  Grid3x3,
  List,
  Trash2,
  Check,
  MoreVertical,
  Eye,
  Image as ImageIcon,
  File,
  FileText,
  FileArchive,
  FileAudio2,
  FileVideo,
  FileCode2,
  Folder,
  UploadCloud,
} from "lucide-react";
import { cn } from "@/components/ui/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import {
  FILE_MANAGER_MAX_UPLOAD_BYTES,
  fileManagerService,
  MediaFile,
  MediaFolder,
} from "@/services/file-manager.service";
import { confirmAction } from "@/components/ui/confirm-dialog";

interface UploadingFile {
  id: string;
  name: string;
  progress: number;
  size: number;
  type: string;
}

const getErrorMessage = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;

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

interface MediaManagerProps {
  open: boolean;
  onClose: () => void;
  onSelect: (file: MediaFile) => void;
  selectedFileUrl?: string;
  mode?: "single" | "multiple";
  allowedType?: "all" | "image";
  uploadPurpose?: "cms";
}

export function MediaManager({
  open,
  onClose,
  onSelect,
  selectedFileUrl,
  mode = "single",
  allowedType = "all",
  uploadPurpose,
}: MediaManagerProps) {
  const { can } = useAuth();
  const canAssetCreate = can("asset", "create");
  const canAssetDelete = can("asset", "delete") || canAssetCreate;
  const canAssetUpdate = can("asset", ["update", "edit", "create"]);
  const [files, setFiles] = useState<MediaFile[]>([]);
  const [folders, setFolders] = useState<MediaFolder[]>([]);
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [uploadingFiles, setUploadingFiles] = useState<UploadingFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [dragCounter, setDragCounter] = useState(0);

  const [searchTerm, setSearchTerm] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [selectedFile, setSelectedFile] = useState<MediaFile | null>(null);
  const [activeTab, setActiveTab] = useState<"files" | "upload">("files");
  const [selectedUploadCount, setSelectedUploadCount] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isCreateFolderOpen, setIsCreateFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [isDeleteFolderOpen, setIsDeleteFolderOpen] = useState(false);
  const [deleteFolderTarget, setDeleteFolderTarget] = useState<MediaFolder | null>(null);
  const [isFolderActionLoading, setIsFolderActionLoading] = useState(false);
  const shouldAutoSelectFromUrlRef = useRef(true);

  const loadFiles = useCallback(async () => {
    try {
      const items = await fileManagerService.listItems({ includeAll: true });
      setFolders(items.folders);
      setFiles(items.files);
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to load media items"));
    }
  }, []);

  const isAllowedMediaType = useCallback(
    (mimeType: string) => {
      if (allowedType === "image") {
        return mimeType.startsWith("image/");
      }
      return true;
    },
    [allowedType],
  );

  const visibleFolders = folders.filter(
    (folder) => (folder.parentId ?? null) === currentFolderId,
  );

  const visibleFiles = files.filter(
    (file) =>
      (file.folderId ?? null) === currentFolderId && isAllowedMediaType(file.type),
  );

  const filteredFiles = visibleFiles.filter((file) =>
    file.name.toLowerCase().includes(searchTerm.toLowerCase()),
  );
  const filteredFolders = visibleFolders.filter((folder) =>
    folder.name.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  const currentFolder = currentFolderId
    ? folders.find((folder) => folder.id === currentFolderId) || null
    : null;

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
    setSelectedFile(null);
  };

  const handleCreateFolder = async () => {
    setNewFolderName("");
    setIsCreateFolderOpen(true);
  };

  const requestDeleteFolder = (folder: MediaFolder) => {
    setDeleteFolderTarget(folder);
    setIsDeleteFolderOpen(true);
  };

  const confirmCreateFolder = async () => {
    const name = newFolderName.trim();
    if (!name) return;

    setIsFolderActionLoading(true);
    try {
      const created = await fileManagerService.createFolder({
        name,
        parentId: currentFolderId ?? undefined,
      });
      setFolders((prev) => [created, ...prev]);
      setIsCreateFolderOpen(false);
      setNewFolderName("");
      setSearchTerm("");
      setActiveTab("files");
      toast.success("Folder created successfully");
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to create folder"));
    } finally {
      setIsFolderActionLoading(false);
    }
  };

  const confirmDeleteFolder = async () => {
    if (!deleteFolderTarget) return;

    setIsFolderActionLoading(true);
    try {
      await fileManagerService.deleteFolder(deleteFolderTarget.id);
      if (currentFolderId === deleteFolderTarget.id) {
        setCurrentFolderId(deleteFolderTarget.parentId ?? null);
      }
      setIsDeleteFolderOpen(false);
      setDeleteFolderTarget(null);
      await loadFiles();
      toast.success("Folder deleted successfully");
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to delete folder"));
    } finally {
      setIsFolderActionLoading(false);
    }
  };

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

  const processFiles = async (fileList: FileList) => {
    const allSelectedFiles = Array.from(fileList);
    const maxSelectable = mode === "single" ? 1 : allSelectedFiles.length;
    const selectedFiles = allSelectedFiles.slice(0, maxSelectable);
    const ignoredByMode = allSelectedFiles.length - selectedFiles.length;

    if (ignoredByMode > 0) {
      toast.error("Only 1 file can be selected in single-select mode.");
    }

    const acceptedFiles: File[] = [];
    for (const file of selectedFiles) {
      if (!isAllowedMediaType(file.type || "application/octet-stream")) {
        const expected = allowedType === "image" ? "image files only" : "allowed files";
        toast.error(`${file.name}: Invalid file type. Please upload ${expected}.`);
        continue;
      }

      if (file.size === 0) {
        toast.error(`${file.name}: File is empty. Please choose a valid file.`);
        continue;
      }

      if (file.size > FILE_MANAGER_MAX_UPLOAD_BYTES) {
        toast.error(`${file.name}: File is too large. Maximum size is 10 MB per file.`);
        continue;
      }
      acceptedFiles.push(file);
    }

    setSelectedUploadCount(acceptedFiles.length);

    const targetFolderId = currentFolderId ?? null;
    const targetFolder = targetFolderId
      ? folders.find((folder) => folder.id === targetFolderId) || null
      : null;
    const targetFolderLabel = targetFolder
      ? `Root / ${[
          ...currentFolderPath.slice(0, -1).map((folder) => folder.name),
          targetFolder.name,
        ].join(" / ")}`
      : "Root";

    for (const file of acceptedFiles) {
      const uploadId = `${Date.now()}-${Math.random()}`;
      setUploadingFiles((prev) => [
        ...prev,
        {
          id: uploadId,
          name: file.name,
          progress: 0,
          size: file.size,
          type: file.type || "application/octet-stream",
        },
      ]);

      try {
        const uploaded = await fileManagerService.uploadFile(file, {
          folderId: targetFolderId ?? undefined,
          purpose: uploadPurpose,
          onProgress: (progress) => {
            setUploadingFiles((prev) =>
              prev.map((item) =>
                item.id === uploadId ? { ...item, progress } : item,
              ),
            );
          },
        });

        setFiles((prev) => [uploaded, ...prev.filter((item) => item.id !== uploaded.id)]);
        setSelectedFile(uploaded);
        toast.success(`Uploaded ${file.name} to ${targetFolderLabel}`);
      } catch (error) {
        toast.error(getErrorMessage(error, `Failed to upload ${file.name}`));
      } finally {
        setUploadingFiles((prev) => prev.filter((item) => item.id !== uploadId));
      }
    }

    if (acceptedFiles.length > 0) {
      await loadFiles();
      setActiveTab("files");
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const uploadedFiles = e.target.files;
    if (!uploadedFiles) return;
    void processFiles(uploadedFiles);
    if (e.target) {
      e.target.value = "";
    }
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer.types && e.dataTransfer.types.includes("Files")) {
      setDragCounter((prev) => prev + 1);
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const newCounter = dragCounter - 1;
    setDragCounter(newCounter);
    if (newCounter === 0) {
      setIsDragging(false);
    }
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

    const droppedFiles = e.dataTransfer.files;
    if (droppedFiles && droppedFiles.length > 0) {
      void processFiles(droppedFiles);
    }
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
      if (selectedFile?.id === fileId) {
        setSelectedFile(null);
      }
      toast.success("File deleted successfully");
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to delete file"));
    }
  };

  const handleSelect = (file: MediaFile) => {
    setSelectedFile(file);
  };

  const updateSelectedFileMetadata = async (
    field: "alt" | "caption" | "title" | "description",
    value: string,
  ) => {
    if (!selectedFile) return;

    const updatedFile = { ...selectedFile, [field]: value };
    setSelectedFile(updatedFile);
    setFiles((prev) =>
      prev.map((file) => (file.id === updatedFile.id ? updatedFile : file)),
    );

    try {
      const saved = await fileManagerService.updateMeta(selectedFile.id, {
        [field]: value,
      });
      setSelectedFile((prev) => (prev?.id === saved.id ? saved : prev));
      setFiles((prev) =>
        prev.map((file) => (file.id === saved.id ? saved : file)),
      );
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to update file metadata"));
    }
  };

  const handleInsert = () => {
    if (selectedFile) {
      onSelect(selectedFile);
      handleClose();
    }
  };

  const handleClose = useCallback(() => {
    setSelectedFile(null);
    setSearchTerm("");
    setCurrentFolderId(null);
    setActiveTab("files");
    setSelectedUploadCount(0);
    shouldAutoSelectFromUrlRef.current = false;
    onClose();
  }, [onClose]);

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  useEffect(() => {
    if (!open) {
      setSelectedFile(null);
      setSearchTerm("");
      setCurrentFolderId(null);
      setActiveTab("files");
      setSelectedUploadCount(0);
      return;
    }

    void loadFiles();
  }, [open, loadFiles]);

  useEffect(() => {
    if (!shouldAutoSelectFromUrlRef.current) {
      return;
    }

    if (!selectedFileUrl || files.length === 0 || selectedFile) {
      return;
    }

    const matched = files.find((file) => file.url === selectedFileUrl);
    if (matched) {
      setSelectedFile(matched);
    }
  }, [files, selectedFile, selectedFileUrl]);

  useEffect(() => {
    shouldAutoSelectFromUrlRef.current = true;
  }, [selectedFileUrl]);

  useEffect(() => {
    if (!selectedFile) return;
    if (isAllowedMediaType(selectedFile.type)) return;
    setSelectedFile(null);
  }, [isAllowedMediaType, selectedFile]);

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            handleClose();
          }
        }}
      >
        <DialogContent className="!max-w-[95vw] !w-[95vw] !h-[95vh] !max-h-[95vh] p-0 gap-0 overflow-hidden flex flex-col">
        <DialogHeader className="m-4 mb-0 flex-shrink-0">
          <DialogTitle>Media Library</DialogTitle>
        </DialogHeader>

        <div className="flex flex-1 overflow-hidden min-h-0">
          <Tabs
            value={activeTab}
            onValueChange={(value) => setActiveTab(value as "files" | "upload")}
            className="flex flex-col flex-1 min-h-0"
          >
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] flex-shrink-0">
              <TabsTrigger
                value="files"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none whitespace-nowrap"
              >
                Files
              </TabsTrigger>
              {canAssetCreate && (
                <TabsTrigger
                  value="upload"
                  className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
                >
                  Upload
                </TabsTrigger>
              )}
            </TabsList>

            <TabsContent value="files" className="flex flex-1 min-h-0 m-0">
              <div className="flex flex-1 min-h-0">
                <div
                  className={cn(
                    "flex flex-col min-w-0 transition-all",
                    selectedFile ? "flex-[2]" : "flex-1",
                  )}
                >
                  <div className="flex items-center gap-2 px-6 py-3 border-b border-gray-200 dark:border-zinc-800 flex-shrink-0">
                    <div className="relative flex-1">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                      <Input
                        placeholder="Search files..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="pl-9 h-9"
                      />
                    </div>

                    <div className="flex gap-1 border border-gray-200 dark:border-zinc-800 rounded-md">
                      <Button
                        variant="ghost"
                        size="sm"
                        className={cn(
                          "h-8 w-8 p-0",
                          viewMode === "grid" && "bg-zinc-800 text-white",
                        )}
                        onClick={() => setViewMode("grid")}
                      >
                        <Grid3x3 className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className={cn(
                          "h-8 w-8 p-0",
                          viewMode === "list" && "bg-zinc-800 text-white",
                        )}
                        onClick={() => setViewMode("list")}
                      >
                        <List className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  <div className="px-6 py-2 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between gap-3">
                    <div className="text-sm text-gray-700 dark:text-zinc-300 flex items-center gap-1.5 flex-wrap">
                      <span className="font-medium">Folder:</span>
                      <button
                        type="button"
                        className={cn(
                          "hover:underline",
                          currentFolderId ? "text-[var(--brand-primary)]" : "text-gray-900 dark:text-white",
                        )}
                        onClick={() => setCurrentFolderId(null)}
                      >
                        Root
                      </button>
                      {currentFolderPath.map((folder) => (
                        <span key={folder.id} className="inline-flex items-center gap-1.5">
                          <span className="text-gray-400">/</span>
                          <button
                            type="button"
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
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-gray-500 dark:text-zinc-500">
                        {filteredFolders.length} folder{filteredFolders.length !== 1 ? "s" : ""} •{" "}
                        {filteredFiles.length} file{filteredFiles.length !== 1 ? "s" : ""}
                      </span>
                      {canAssetCreate && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 text-xs"
                          onClick={() => void handleCreateFolder()}
                        >
                          New Folder
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="flex-1 relative min-h-0">
                    <ScrollArea className="absolute inset-0">
                      <div className="px-6 py-4">
                        {filteredFiles.length === 0 &&
                        filteredFolders.length === 0 ? (
                          <div className="flex flex-col items-center justify-center h-full text-center py-12">
                            <ImageIcon className="h-12 w-12 text-gray-400 dark:text-zinc-600 mb-4" />
                            <p className="text-sm text-gray-500 dark:text-zinc-500">
                              {searchTerm ? "No files found" : "No files uploaded yet"}
                            </p>
                            {canAssetCreate && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="mt-4"
                                onClick={() => setActiveTab("upload")}
                              >
                                Upload Files
                              </Button>
                            )}
                          </div>
                        ) : viewMode === "grid" ? (
                          <div className="grid grid-cols-4 sm:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-2">
                            {filteredFolders.map((folder) => (
                              <div
                                key={folder.id}
                                className="group relative aspect-square rounded-md border overflow-hidden transition-all border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700 cursor-pointer"
                                onClick={() => openFolder(folder.id)}
                              >
                                <div className="w-full h-full flex flex-col items-center justify-center bg-amber-50 dark:bg-amber-950/20">
                                  <Folder className="h-8 w-8 text-amber-500" />
                                  <div className="mt-1 text-[0.625rem] text-gray-700 dark:text-zinc-300 px-1 text-center truncate w-full">
                                    {folder.name}
                                  </div>
                                </div>
                                <div className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-6 w-6 p-0 bg-black/20 hover:bg-black/30 text-white"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <MoreVertical className="h-3.5 w-3.5" />
                                      </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                                      <DropdownMenuItem
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          openFolder(folder.id);
                                        }}
                                      >
                                        <Eye className="w-4 h-4 mr-2" />
                                        Open
                                      </DropdownMenuItem>
                                      {canAssetDelete && (
                                        <>
                                          <DropdownMenuSeparator />
                                          <DropdownMenuItem
                                            className="text-red-600 dark:text-red-400"
                                            onClick={(e) => {
                                              e.stopPropagation();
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
                                  "group relative aspect-square rounded-md border overflow-hidden cursor-pointer transition-all",
                                  selectedFile?.id === file.id
                                    ? "border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]/20"
                                    : "border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700",
                                )}
                                onClick={() => handleSelect(file)}
                              >
                                {file.type.startsWith("image/") ? (
                                  <FilePreviewImage
                                    src={file.url}
                                    alt={file.alt || file.name}
                                    className="w-full h-full object-cover"
                                    fallback={
                                      <div className="w-full h-full flex items-center justify-center bg-gray-100 dark:bg-zinc-900">
                                        {(() => {
                                          const Icon = getFileIcon(file.type);
                                          return <Icon className="h-8 w-8 text-gray-400" />;
                                        })()}
                                      </div>
                                    }
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center bg-gray-100 dark:bg-zinc-900">
                                    {(() => {
                                      const Icon = getFileIcon(file.type);
                                      return <Icon className="h-8 w-8 text-gray-400" />;
                                    })()}
                                  </div>
                                )}

                                {selectedFile?.id === file.id && (
                                  <div className="absolute top-2 right-2 h-6 w-6 bg-[var(--brand-primary)] rounded-full flex items-center justify-center">
                                    <Check className="h-4 w-4 text-white" />
                                  </div>
                                )}

                                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/50 transition-all" />

                                <div className="absolute top-1 left-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-6 w-6 p-0 bg-black/20 hover:bg-black/30 text-white"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <MoreVertical className="h-3.5 w-3.5" />
                                      </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="start">
                                      <DropdownMenuItem onClick={() => handleSelect(file)}>
                                        <Eye className="w-4 h-4 mr-2" />
                                        Select
                                      </DropdownMenuItem>
                                      {canAssetDelete && (
                                        <>
                                          <DropdownMenuSeparator />
                                          <DropdownMenuItem
                                            className="text-red-600 dark:text-red-400"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              void handleDelete(file.id);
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

                                <div className="absolute bottom-0 left-0 right-0 p-2 bg-black/70 text-white text-xs truncate opacity-0 group-hover:opacity-100 transition-opacity">
                                  {file.name}
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {filteredFolders.map((folder) => (
                              <div
                                key={folder.id}
                                className="flex items-center gap-3 p-3 rounded-lg border transition-all border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700 cursor-pointer"
                                onClick={() => openFolder(folder.id)}
                              >
                                <div className="h-12 w-12 rounded overflow-hidden flex-shrink-0 flex items-center justify-center bg-amber-50 dark:bg-amber-950/20">
                                  <Folder className="h-6 w-6 text-amber-500" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                                    {folder.name}
                                  </p>
                                  <p className="text-xs text-gray-500 dark:text-zinc-500">
                                    Folder
                                  </p>
                                </div>
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-8 w-8 p-0"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <MoreVertical className="h-4 w-4" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                                    <DropdownMenuItem
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openFolder(folder.id);
                                      }}
                                    >
                                      <Eye className="w-4 h-4 mr-2" />
                                      Open
                                    </DropdownMenuItem>
                                    {canAssetDelete && (
                                      <>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem
                                          className="text-red-600 dark:text-red-400"
                                          onClick={(e) => {
                                            e.stopPropagation();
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
                            ))}
                            {filteredFiles.map((file) => (
                              <div
                                key={file.id}
                                className={cn(
                                  "flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all",
                                  selectedFile?.id === file.id
                                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5"
                                    : "border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700",
                                )}
                                onClick={() => handleSelect(file)}
                              >
                                <div className="h-12 w-12 rounded overflow-hidden flex-shrink-0">
                                  {file.type.startsWith("image/") ? (
                                    <FilePreviewImage
                                      src={file.url}
                                      alt={file.alt || file.name}
                                      className="w-full h-full object-cover"
                                      fallback={
                                        <div className="w-full h-full flex items-center justify-center bg-gray-100 dark:bg-zinc-900">
                                          {(() => {
                                            const Icon = getFileIcon(file.type);
                                            return <Icon className="h-6 w-6 text-gray-400" />;
                                          })()}
                                        </div>
                                      }
                                    />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center bg-gray-100 dark:bg-zinc-900">
                                      {(() => {
                                        const Icon = getFileIcon(file.type);
                                        return <Icon className="h-6 w-6 text-gray-400" />;
                                      })()}
                                    </div>
                                  )}
                                </div>

                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                                    {file.name}
                                  </p>
                                  <p className="text-xs text-gray-500 dark:text-zinc-500">
                                    {formatFileSize(file.size)} • {new Date(file.uploadedAt).toLocaleDateString()}
                                  </p>
                                </div>

                                {selectedFile?.id === file.id && (
                                  <Check className="h-5 w-5 text-[var(--brand-primary)] flex-shrink-0" />
                                )}

                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="h-8 w-8 p-0"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <MoreVertical className="h-4 w-4" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end">
                                    <DropdownMenuItem onClick={() => handleSelect(file)}>
                                      <Eye className="w-4 h-4 mr-2" />
                                      Select
                                    </DropdownMenuItem>
                                    {canAssetDelete && (
                                      <>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem
                                          className="text-red-600 dark:text-red-400"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            void handleDelete(file.id);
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
                            ))}
                          </div>
                        )}
                      </div>
                    </ScrollArea>
                  </div>
                </div>

                {selectedFile && (
                  <div className="w-96 flex flex-col bg-gray-50 dark:bg-zinc-950 border-l border-gray-200 dark:border-zinc-800">
                    <div className="p-4 border-b border-gray-200 dark:border-zinc-800 flex-shrink-0">
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                        File Details
                      </h3>
                    </div>

                    <div className="flex-1 overflow-hidden">
                      <ScrollArea className="h-full">
                        <div className="p-4 space-y-4">
                          <div className="rounded-lg overflow-hidden border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
                            {selectedFile.type.startsWith("image/") ? (
                              <FilePreviewImage
                                src={selectedFile.url}
                                alt={selectedFile.alt || selectedFile.name}
                                className="w-full h-48 object-cover"
                                fallback={
                                  <div className="w-full h-48 flex items-center justify-center">
                                    {(() => {
                                      const Icon = getFileIcon(selectedFile.type);
                                      return <Icon className="h-16 w-16 text-gray-400" />;
                                    })()}
                                  </div>
                                }
                              />
                            ) : (
                              <div className="w-full h-48 flex items-center justify-center">
                                {(() => {
                                  const Icon = getFileIcon(selectedFile.type);
                                  return <Icon className="h-16 w-16 text-gray-400" />;
                                })()}
                              </div>
                            )}
                          </div>

                          <div className="space-y-2">
                            <div>
                              <p className="text-xs text-gray-500 dark:text-zinc-500">Filename</p>
                              <p className="text-sm font-medium text-gray-900 dark:text-white break-all">
                                {selectedFile.name}
                              </p>
                            </div>
                            <div>
                              <p className="text-xs text-gray-500 dark:text-zinc-500">File Size</p>
                              <p className="text-sm text-gray-900 dark:text-white">
                                {formatFileSize(selectedFile.size)}
                              </p>
                            </div>
                            <div>
                              <p className="text-xs text-gray-500 dark:text-zinc-500">Uploaded</p>
                              <p className="text-sm text-gray-900 dark:text-white">
                                {new Date(selectedFile.uploadedAt).toLocaleString()}
                              </p>
                            </div>
                          </div>

                          <div className="border-t border-gray-200 dark:border-zinc-800" />

                          <div>
                            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                              Alt Text
                            </Label>
                            <Input
                              placeholder="Describe this image for accessibility"
                              value={selectedFile.alt || ""}
                              readOnly={!canAssetUpdate}
                              onChange={(e) =>
                                void updateSelectedFileMetadata("alt", e.target.value)
                              }
                            />
                            <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                              Used for screen readers and SEO
                            </p>
                          </div>

                          <div>
                            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                              Title
                            </Label>
                            <Input
                              placeholder="Image title"
                              value={selectedFile.title || ""}
                              readOnly={!canAssetUpdate}
                              onChange={(e) =>
                                void updateSelectedFileMetadata("title", e.target.value)
                              }
                            />
                          </div>

                          <div>
                            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                              Caption
                            </Label>
                            <Textarea
                              placeholder="Add a caption for this image"
                              value={selectedFile.caption || ""}
                              readOnly={!canAssetUpdate}
                              onChange={(e) =>
                                void updateSelectedFileMetadata("caption", e.target.value)
                              }
                              className="min-h-[80px] resize-none"
                            />
                          </div>

                          <div>
                            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                              Description
                            </Label>
                            <Textarea
                              placeholder="Detailed description of the image"
                              value={selectedFile.description || ""}
                              readOnly={!canAssetUpdate}
                              onChange={(e) =>
                                void updateSelectedFileMetadata("description", e.target.value)
                              }
                              className="min-h-[100px] resize-none"
                            />
                          </div>

                          <div>
                            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                              File URL
                            </Label>
                            <div className="flex gap-2">
                              <Input value={selectedFile.url} readOnly className="flex-1 text-xs" />
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => navigator.clipboard.writeText(selectedFile.url)}
                              >
                                Copy
                              </Button>
                            </div>
                          </div>
                        </div>
                      </ScrollArea>
                    </div>
                  </div>
                )}
              </div>
            </TabsContent>

            <TabsContent value="upload" className="flex flex-col flex-1 min-h-0 m-0">
              <div
                className="flex-1 relative min-h-0"
                onDragEnter={handleDragEnter}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
              >
                {isDragging && (
                  <div className="absolute inset-0 z-50 bg-[var(--brand-primary)]/10 border-4 border-dashed border-[var(--brand-primary)] rounded-lg flex items-center justify-center m-4 pointer-events-none">
                    <div className="bg-white dark:bg-zinc-900 rounded-lg p-8 shadow-xl border border-gray-200 dark:border-zinc-800">
                      <UploadCloud className="h-16 w-16 text-[var(--brand-primary)] mx-auto mb-4" />
                      <p className="text-lg font-semibold text-gray-900 dark:text-white">
                        Drop files here to upload
                      </p>
                      <p className="text-sm text-gray-500 dark:text-zinc-500 mt-2">
                        Files will be uploaded automatically
                      </p>
                    </div>
                  </div>
                )}

                <ScrollArea className="absolute inset-0">
                  <div className="px-6 py-4">
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-3">
                      Uploading to:{" "}
                      {currentFolderPath.length > 0
                        ? `Root / ${currentFolderPath.map((folder) => folder.name).join(" / ")}`
                        : "Root"}
                    </p>
                    {uploadingFiles.length === 0 && (
                      <div
                        className="border-2 border-dashed border-gray-300 dark:border-zinc-700 rounded-lg p-12 text-center cursor-pointer hover:border-[var(--brand-primary)] dark:hover:border-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/5 transition-all"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <UploadCloud className="h-16 w-16 text-gray-400 dark:text-zinc-600 mx-auto mb-4" />
                        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
                          Drag & Drop Files Here
                        </h3>
                        <p className="text-sm text-gray-500 dark:text-zinc-500 mb-4">
                          or click to browse from your computer
                        </p>
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-[var(--brand-primary)] text-[var(--brand-primary)] hover:bg-[var(--brand-primary)] hover:text-white"
                          onClick={(e) => {
                            e.stopPropagation();
                            fileInputRef.current?.click();
                          }}
                        >
                          <UploadCloud className="h-4 w-4 mr-2" />
                          Select Files
                        </Button>
                        <p className="text-xs text-gray-400 dark:text-zinc-600 mt-4">
                          {allowedType === "image"
                            ? "Supports: Image files only (Max 10MB each)"
                            : "Supports: Images, PDF, Office docs, video, audio, archives (Max 10MB each)"}
                        </p>
                      </div>
                    )}

                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple={mode === "multiple"}
                      accept={allowedType === "image" ? "image/*" : "*/*"}
                      className="hidden"
                      onChange={handleFileUpload}
                    />

                    {uploadingFiles.length > 0 && (
                      <div className="space-y-3">
                        <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">
                          Uploading {uploadingFiles.length} file
                          {uploadingFiles.length !== 1 ? "s" : ""}...
                        </h3>
                        {uploadingFiles.map((file) => (
                          <div
                            key={file.id}
                            className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-lg p-4"
                          >
                            <div className="flex items-center gap-3 mb-2">
                              {(() => {
                                const Icon = file.type.startsWith("image/")
                                  ? ImageIcon
                                  : getFileIcon(file.type);
                                return <Icon className="h-5 w-5 text-gray-400 flex-shrink-0" />;
                              })()}
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                                  {file.name}
                                </p>
                                <p className="text-xs text-gray-500 dark:text-zinc-500">
                                  {formatFileSize(file.size)} • {file.progress}%
                                </p>
                              </div>
                              <span className="text-xs font-medium text-[var(--brand-primary)]">
                                {file.progress}%
                              </span>
                            </div>
                            <Progress value={file.progress} className="h-2" />
                          </div>
                        ))}
                      </div>
                    )}

                    {uploadingFiles.length === 0 && selectedUploadCount > 0 && (
                      <p className="mt-3 text-xs text-gray-500 dark:text-zinc-500">
                        Selected for upload: {selectedUploadCount} file
                        {selectedUploadCount !== 1 ? "s" : ""}
                      </p>
                    )}
                  </div>
                </ScrollArea>
              </div>
            </TabsContent>
          </Tabs>
        </div>

        <div className="flex items-center justify-between px-6 py-4 border-t border-border">
          <p className="text-sm text-gray-500 dark:text-zinc-500">
            {selectedFile
              ? `Selected: 1 file (${selectedFile.name})`
              : `${filteredFiles.length} file${filteredFiles.length !== 1 ? "s" : ""}`}
          </p>

          <div className="flex gap-2">
            <Button variant="outline" onClick={handleClose}>
              Cancel
            </Button>
            <Button
              onClick={handleInsert}
              disabled={!selectedFile}
              className="bg-[var(--brand-primary)] hover:bg-[#1d7a9a]"
            >
              Insert
            </Button>
          </div>
        </div>
        </DialogContent>
      </Dialog>

      <Dialog open={isCreateFolderOpen} onOpenChange={setIsCreateFolderOpen}>
        <DialogContent className="!max-w-md">
          <DialogHeader>
            <DialogTitle>Create Folder</DialogTitle>
            <DialogDescription>
              Add a new folder inside {currentFolder ? `"${currentFolder.name}"` : "Root"}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="media-manager-folder-name" className="text-sm font-medium">
              Folder Name
            </Label>
            <Input
              id="media-manager-folder-name"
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
              onClick={() => setIsCreateFolderOpen(false)}
              disabled={isFolderActionLoading}
            >
              Cancel
            </Button>
            <Button
              className="bg-[var(--brand-primary)] hover:bg-[#1d7a9a]"
              onClick={() => void confirmCreateFolder()}
              disabled={isFolderActionLoading || !newFolderName.trim()}
            >
              Create Folder
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isDeleteFolderOpen} onOpenChange={setIsDeleteFolderOpen}>
        <DialogContent className="!max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Folder</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete &quot;{deleteFolderTarget?.name}&quot;? The folder must be empty.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setIsDeleteFolderOpen(false);
                setDeleteFolderTarget(null);
              }}
              disabled={isFolderActionLoading}
            >
              Cancel
            </Button>
            <Button
              className="bg-red-600 hover:bg-red-700 text-white"
              onClick={() => void confirmDeleteFolder()}
              disabled={isFolderActionLoading}
            >
              Delete Folder
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
