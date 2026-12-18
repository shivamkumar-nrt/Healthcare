import { useState, useRef, useCallback, useEffect } from "react";
import {
  X,
  Pen,
  Highlighter,
  Eraser,
  Type,
  ArrowUpRight,
  Undo2,
  Redo2,
  Trash2,
  Download,
  Save,
  Upload,
  ChevronLeft,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import {
  listPatientDocuments,
  listPatientEducationTemplates,
  savePatientEducationCanvas,
  updatePatientEducationCanvas,
  uploadPatientDocument,
  type PatientDocument,
  type PatientEducationCanvasData,
  type PatientEducationCanvasObject,
} from "@/services/patient-documents.service";

// ── Types ──
type Tool = "pen" | "highlighter" | "eraser" | "arrow" | "text";
type Phase = "pick" | "draw";

interface CanvasImage {
  id: string;
  name: string;
  category: "anatomy" | "scan" | "uploaded";
  url: string;
  thumbnail: string;
  fileId?: string | null;
  document?: PatientDocument;
}

// ── Simple color palette — large touch targets ──
const colors = ["#ef4444", "#f97316", "#22c55e", "#3b82f6", "#8b5cf6", "#ffffff"];
const brushOptions: { label: string; size: number }[] = [
  { label: "S", size: 3 },
  { label: "M", size: 6 },
  { label: "L", size: 12 },
];
const eraserOptions: { label: string; size: number }[] = [
  { label: "S", size: 3 },
  { label: "M", size: 6 },
  { label: "L", size: 12 },
];

interface PatientEducationCanvasProps {
  open: boolean;
  onClose: () => void;
  patientName: string;
  patientId: string;
  appointmentId?: string | null;
  initialDocument?: PatientDocument | null;
}

export function PatientEducationCanvas({
  open,
  onClose,
  patientName,
  patientId,
  appointmentId,
  initialDocument,
}: PatientEducationCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [phase, setPhase] = useState<Phase>("pick");
  const [activeTool, setActiveTool] = useState<Tool>("pen");
  const [activeColor, setActiveColor] = useState("#ef4444");
  const [brushSize, setBrushSize] = useState(6);
  const [isDrawing, setIsDrawing] = useState(false);
  const [history, setHistory] = useState<ImageData[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [selectedImage, setSelectedImage] = useState<CanvasImage | null>(null);
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);
  const [templates, setTemplates] = useState<CanvasImage[]>([]);
  const [uploadedImages, setUploadedImages] = useState<CanvasImage[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [editingDocumentId, setEditingDocumentId] = useState<string | null>(null);
  const [canvasObjects, setCanvasObjects] = useState<PatientEducationCanvasObject[]>([]);
  const [textInput, setTextInput] = useState("");
  const [textPosition, setTextPosition] = useState<{ x: number; y: number } | null>(null);
  const [shapeStart, setShapeStart] = useState<{ x: number; y: number } | null>(null);
  const [showBrushPanel, setShowBrushPanel] = useState(false);

  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  const currentStroke = useRef<Array<{ x: number; y: number }> | null>(null);

  const loadLibrary = useCallback(async () => {
    if (!patientId) return;
    setLibraryLoading(true);
    setLibraryError(null);
    try {
      const [templateItems, documents] = await Promise.all([
        listPatientEducationTemplates(patientId),
        listPatientDocuments(patientId),
      ]);
      setTemplates(
        templateItems.map((template) => ({
          id: template.id,
          name: template.name,
          category: template.category,
          url: template.url,
          thumbnail: template.thumbnailUrl,
          fileId: template.fileId,
        })),
      );
      setUploadedImages(
        documents
          .filter((document) => document.mimeType.startsWith("image/"))
          .map((document) => ({
            id: document.id,
            name: document.title,
            category: "uploaded",
            url: document.fileUrl,
            thumbnail: document.fileUrl,
            document,
          })),
      );
    } catch (error) {
      setLibraryError(
        error instanceof Error ? error.message : "Failed to load images",
      );
      setTemplates([]);
      setUploadedImages([]);
    } finally {
      setLibraryLoading(false);
    }
  }, [patientId]);

  // ── Reset when opening ──
  useEffect(() => {
    if (!open) return;
    const resetTimer = window.setTimeout(() => {
      setPhase("pick");
      setSelectedImage(null);
      setBgImage(null);
      setHistory([]);
      setHistoryIndex(-1);
      setShowBrushPanel(false);
      setCanvasObjects([]);
      setEditingDocumentId(initialDocument?.id ?? null);
      void loadLibrary();
    }, 0);
    return () => window.clearTimeout(resetTimer);
  }, [open, initialDocument?.id, loadLibrary]);

  // ── Load image into bg canvas ──
  const selectImage = useCallback((img: CanvasImage) => {
    setSelectedImage(img);
    setEditingDocumentId(img.document?.canvasDataAvailable ? img.document.id : null);
    setCanvasObjects((img.document?.canvasData?.objects as PatientEducationCanvasObject[] | undefined) ?? []);
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      setBgImage(image);
      setPhase("draw");
    };
    image.src = img.url;
  }, []);

  const startBlankCanvas = useCallback(() => {
    setSelectedImage(null);
    setBgImage(null);
    setCanvasObjects([]);
    setEditingDocumentId(null);
    setPhase("draw");
  }, []);

  // ── Draw background ──
  useEffect(() => {
    if (phase !== "draw" || !bgCanvasRef.current || !canvasRef.current || !containerRef.current) return;
    // Small delay to ensure container is rendered
    const t = setTimeout(() => {
      const container = containerRef.current;
      const bgCanvas = bgCanvasRef.current;
      const drawCanvas = canvasRef.current;
      if (!container || !bgCanvas || !drawCanvas) return;

      const cw = container.clientWidth;
      const ch = container.clientHeight;
      const dpr = window.devicePixelRatio || 1;

      bgCanvas.width = cw * dpr;
      bgCanvas.height = ch * dpr;
      bgCanvas.style.width = `${cw}px`;
      bgCanvas.style.height = `${ch}px`;
      drawCanvas.width = cw * dpr;
      drawCanvas.height = ch * dpr;
      drawCanvas.style.width = `${cw}px`;
      drawCanvas.style.height = `${ch}px`;

      const bgCtx = bgCanvas.getContext("2d");
      if (!bgCtx) return;
      bgCtx.scale(dpr, dpr);

      bgCtx.fillStyle = "#111827";
      bgCtx.fillRect(0, 0, cw, ch);

      if (bgImage) {
        const scale = Math.min(cw / bgImage.width, ch / bgImage.height) * 0.92;
        const w = bgImage.width * scale;
        const h = bgImage.height * scale;
        const x = (cw - w) / 2;
        const y = (ch - h) / 2;
        bgCtx.drawImage(bgImage, x, y, w, h);
      }

      const drawCtx = drawCanvas.getContext("2d");
      if (drawCtx) {
        drawCtx.scale(dpr, dpr);
        drawCtx.clearRect(0, 0, cw, ch);
        canvasObjects.forEach((object) => {
          if (object.type === "stroke") {
            if (object.points.length === 0) return;
            drawCtx.globalCompositeOperation =
              object.tool === "eraser" ? "destination-out" : "source-over";
            drawCtx.strokeStyle = object.color;
            drawCtx.lineWidth = object.tool === "eraser" ? object.size * 4 : object.size;
            drawCtx.globalAlpha = object.tool === "highlighter" ? 0.35 : 1;
            drawCtx.lineCap = "round";
            drawCtx.lineJoin = "round";
            drawCtx.beginPath();
            drawCtx.moveTo(object.points[0].x, object.points[0].y);
            object.points.slice(1).forEach((point) => drawCtx.lineTo(point.x, point.y));
            drawCtx.stroke();
          }
          if (object.type === "arrow") {
            drawCtx.globalCompositeOperation = "source-over";
            drawCtx.strokeStyle = object.color;
            drawCtx.lineWidth = object.size;
            drawCtx.globalAlpha = 1;
            drawCtx.lineCap = "round";
            drawCtx.lineJoin = "round";
            drawCtx.beginPath();
            drawCtx.moveTo(object.start.x, object.start.y);
            drawCtx.lineTo(object.end.x, object.end.y);
            drawCtx.stroke();
            const angle = Math.atan2(
              object.end.y - object.start.y,
              object.end.x - object.start.x,
            );
            const headLen = 18;
            drawCtx.beginPath();
            drawCtx.moveTo(object.end.x, object.end.y);
            drawCtx.lineTo(
              object.end.x - headLen * Math.cos(angle - Math.PI / 6),
              object.end.y - headLen * Math.sin(angle - Math.PI / 6),
            );
            drawCtx.moveTo(object.end.x, object.end.y);
            drawCtx.lineTo(
              object.end.x - headLen * Math.cos(angle + Math.PI / 6),
              object.end.y - headLen * Math.sin(angle + Math.PI / 6),
            );
            drawCtx.stroke();
          }
          if (object.type === "text") {
            drawCtx.globalCompositeOperation = "source-over";
            drawCtx.fillStyle = object.color;
            drawCtx.font = `${object.size * 3 + 14}px sans-serif`;
            drawCtx.globalAlpha = 1;
            drawCtx.fillText(object.text, object.position.x, object.position.y);
          }
        });
        drawCtx.globalAlpha = 1;
        drawCtx.globalCompositeOperation = "source-over";
        const initialState = drawCtx.getImageData(0, 0, cw * dpr, ch * dpr);
        setHistory([initialState]);
        setHistoryIndex(0);
      }
    }, 50);
    return () => clearTimeout(t);
  }, [phase, bgImage, canvasObjects]);

  // ── Get pointer position (works for both mouse and touch) ──
  const getPos = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    if ("touches" in e) {
      const touch = e.touches[0] || (e as React.TouchEvent).changedTouches[0];
      return { x: touch.clientX - rect.left, y: touch.clientY - rect.top };
    }
    return { x: (e as React.MouseEvent).clientX - rect.left, y: (e as React.MouseEvent).clientY - rect.top };
  }, []);

  // ── Save state for undo ──
  const saveState = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const state = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const newHistory = history.slice(0, historyIndex + 1);
    newHistory.push(state);
    if (newHistory.length > 40) newHistory.shift();
    setHistory(newHistory);
    setHistoryIndex(newHistory.length - 1);
  }, [history, historyIndex]);

  // ── Unified pointer down ──
  const handlePointerDown = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    if ("touches" in e) e.preventDefault(); // prevent scroll on touch
    const pos = getPos(e);

    if (activeTool === "text") {
      setTextPosition(pos);
      return;
    }
    if (activeTool === "arrow") {
      setShapeStart(pos);
      setIsDrawing(true);
      return;
    }

    setIsDrawing(true);
    lastPoint.current = pos;
    currentStroke.current = [pos];

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (activeTool === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.lineWidth = brushSize * 4;
    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = activeColor;
      ctx.lineWidth = brushSize;
      ctx.globalAlpha = activeTool === "highlighter" ? 0.35 : 1;
    }
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
  }, [activeTool, activeColor, brushSize, getPos]);

  // ── Unified pointer move ──
  const handlePointerMove = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    if (!isDrawing) return;
    if ("touches" in e) e.preventDefault();
    const pos = getPos(e);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (activeTool === "pen" || activeTool === "highlighter" || activeTool === "eraser") {
      ctx.lineTo(pos.x, pos.y);
      ctx.stroke();
      lastPoint.current = pos;
      currentStroke.current?.push(pos);
    }
  }, [isDrawing, activeTool, getPos]);

  // ── Unified pointer up ──
  const handlePointerUp = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    if (!isDrawing) return;
    const pos = getPos(e);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (shapeStart && activeTool === "arrow") {
      ctx.globalCompositeOperation = "source-over";
      ctx.strokeStyle = activeColor;
      ctx.lineWidth = brushSize;
      ctx.globalAlpha = 1;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      ctx.beginPath();
      ctx.moveTo(shapeStart.x, shapeStart.y);
      ctx.lineTo(pos.x, pos.y);
      ctx.stroke();

      const angle = Math.atan2(pos.y - shapeStart.y, pos.x - shapeStart.x);
      const headLen = 18;
      ctx.beginPath();
      ctx.moveTo(pos.x, pos.y);
      ctx.lineTo(pos.x - headLen * Math.cos(angle - Math.PI / 6), pos.y - headLen * Math.sin(angle - Math.PI / 6));
      ctx.moveTo(pos.x, pos.y);
      ctx.lineTo(pos.x - headLen * Math.cos(angle + Math.PI / 6), pos.y - headLen * Math.sin(angle + Math.PI / 6));
      ctx.stroke();
      setCanvasObjects((prev) => [
        ...prev,
        {
          type: "arrow",
          color: activeColor,
          size: brushSize,
          start: shapeStart,
          end: pos,
        },
      ]);
      setShapeStart(null);
    }

    if (
      (activeTool === "pen" || activeTool === "highlighter" || activeTool === "eraser") &&
      currentStroke.current &&
      currentStroke.current.length > 0
    ) {
      setCanvasObjects((prev) => [
        ...prev,
        {
          type: "stroke",
          tool: activeTool,
          color: activeColor,
          size: brushSize,
          points: currentStroke.current ?? [],
        },
      ]);
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    setIsDrawing(false);
    lastPoint.current = null;
    currentStroke.current = null;
    saveState();
  }, [isDrawing, activeTool, activeColor, brushSize, shapeStart, getPos, saveState]);

  // ── Place text ──
  const placeText = useCallback(() => {
    if (!textPosition || !textInput.trim()) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = activeColor;
    ctx.font = `${brushSize * 3 + 14}px sans-serif`;
    ctx.globalAlpha = 1;
    ctx.fillText(textInput, textPosition.x, textPosition.y);
    setCanvasObjects((prev) => [
      ...prev,
      {
        type: "text",
        color: activeColor,
        size: brushSize,
        text: textInput,
        position: textPosition,
      },
    ]);

    setTextInput("");
    setTextPosition(null);
    saveState();
  }, [textPosition, textInput, activeColor, brushSize, saveState]);

  // ── Undo / Redo ──
  const undo = useCallback(() => {
    if (historyIndex <= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.putImageData(history[historyIndex - 1], 0, 0);
    setHistoryIndex(historyIndex - 1);
    setCanvasObjects((prev) => prev.slice(0, -1));
  }, [history, historyIndex]);

  const redo = useCallback(() => {
    if (historyIndex >= history.length - 1) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.putImageData(history[historyIndex + 1], 0, 0);
    setHistoryIndex(historyIndex + 1);
  }, [history, historyIndex]);

  const clearCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setCanvasObjects([]);
    saveState();
    toast.success("Canvas cleared");
  }, [saveState]);

  // ── Download ──
  const getMergedCanvas = useCallback(() => {
    const bgCanvas = bgCanvasRef.current;
    const drawCanvas = canvasRef.current;
    if (!bgCanvas || !drawCanvas) return null;

    const merged = document.createElement("canvas");
    merged.width = bgCanvas.width;
    merged.height = bgCanvas.height;
    const ctx = merged.getContext("2d");
    if (!ctx) return null;

    ctx.drawImage(bgCanvas, 0, 0);
    ctx.drawImage(drawCanvas, 0, 0);
    return merged;
  }, []);

  const downloadCanvas = useCallback(() => {
    const merged = getMergedCanvas();
    if (!merged) return;
    const link = document.createElement("a");
    link.download = `education-${patientName.replace(/\s+/g, "-")}-${Date.now()}.png`;
    link.href = merged.toDataURL("image/png");
    link.click();
    toast.success("Image saved to downloads");
  }, [getMergedCanvas, patientName]);

  const buildCanvasData = useCallback((): PatientEducationCanvasData | null => {
    const drawCanvas = canvasRef.current;
    if (!drawCanvas) return null;
    return {
      version: 1,
      width: drawCanvas.width,
      height: drawCanvas.height,
      background: {
        id: selectedImage?.id ?? null,
        name: selectedImage?.name ?? null,
        url: selectedImage?.url ?? null,
        category: selectedImage?.category ?? null,
        fileId: selectedImage?.fileId ?? null,
      },
      objects: canvasObjects,
    };
  }, [canvasObjects, selectedImage]);

  const saveCanvasToDocuments = useCallback(async (saveAsCopy = false) => {
    const merged = getMergedCanvas();
    const canvasData = buildCanvasData();
    if (!merged || !canvasData) return;
    setIsSaving(true);
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        merged.toBlob(resolve, "image/png"),
      );
      if (!blob) {
        throw new Error("Could not prepare canvas image");
      }
      const title = selectedImage?.name
        ? `${selectedImage.name} education`
        : "Patient education canvas";
      const saved =
        editingDocumentId && !saveAsCopy
          ? await updatePatientEducationCanvas({
              patientId,
              documentId: editingDocumentId,
              title,
              image: blob,
              canvasData,
              appointmentId,
            })
          : await savePatientEducationCanvas({
              patientId,
              title,
              image: blob,
              canvasData,
              appointmentId,
              sourceTemplateId: selectedImage?.fileId ?? null,
            });
      setEditingDocumentId(saved.id);
      toast.success("Canvas saved to patient documents");
      void loadLibrary();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save canvas");
    } finally {
      setIsSaving(false);
    }
  }, [
    appointmentId,
    buildCanvasData,
    editingDocumentId,
    getMergedCanvas,
    loadLibrary,
    patientId,
    selectedImage,
  ]);

  // ── Upload ──
  const handleUpload = useCallback(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = (e: Event) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      void (async () => {
        try {
          const document = await uploadPatientDocument(patientId, file);
          const newImg: CanvasImage = {
            id: document.id,
            name: document.title,
            category: "uploaded",
            url: document.fileUrl,
            thumbnail: document.fileUrl,
            document,
          };
          setUploadedImages((prev) => [newImg, ...prev]);
          selectImage(newImg);
        } catch (error) {
          toast.error(
            error instanceof Error ? error.message : "Failed to upload image",
          );
        }
      })();
    };
    input.click();
  }, [patientId, selectImage]);

  // ── Keyboard shortcuts ──
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === "z") { e.preventDefault(); undo(); }
      if (e.ctrlKey && e.key === "y") { e.preventDefault(); redo(); }
      if (e.key === "Escape") {
        if (textPosition) { setTextPosition(null); setTextInput(""); }
        else if (phase === "draw") setPhase("pick");
        else onClose();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, undo, redo, onClose, textPosition, phase]);

  if (!open) return null;

  const allImages = [...templates, ...uploadedImages];
  const anatomyImages = allImages.filter((i) => i.category === "anatomy");
  const scanImages = allImages.filter((i) => i.category === "scan");
  const uploadedImgs = allImages.filter((i) => i.category === "uploaded");

  const tools: { tool: Tool; icon: typeof Pen; label: string }[] = [
    { tool: "pen", icon: Pen, label: "Draw" },
    { tool: "highlighter", icon: Highlighter, label: "Highlight" },
    { tool: "eraser", icon: Eraser, label: "Erase" },
    { tool: "arrow", icon: ArrowUpRight, label: "Arrow" },
    { tool: "text", icon: Type, label: "Label" },
  ];

  // ═══════════════════════════════════════════════════
  // PHASE 1: IMAGE PICKER
  // ═══════════════════════════════════════════════════
  if (phase === "pick") {
    return (
      <div className="fixed inset-0 z-50 bg-[#0f0f1a] flex flex-col" style={{ zIndex: 9999 }}>
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-4 py-3 bg-[#161625] border-b border-[#2a2a4a]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center" style={{ backgroundColor: "var(--brand-primary)" }}>
              <Pen className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="text-white text-sm" style={{ fontWeight: 600 }}>Patient Education Canvas</h2>
              <p className="text-[0.6875rem] text-gray-400">Choose an image to annotate for {patientName}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-10 h-10 rounded-lg flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto px-4 py-5 space-y-6">
          {/* Quick actions */}
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={startBlankCanvas}
              className="flex items-center gap-3 p-4 rounded-xl border-2 border-dashed border-[#2a2a4a] hover:border-[var(--brand-primary)] bg-[#161625] transition-colors group"
            >
              <div className="w-11 h-11 rounded-lg bg-[#1e1e35] flex items-center justify-center group-hover:bg-[var(--brand-primary)]/20 transition-colors">
                <Pen className="w-5 h-5 text-gray-500 group-hover:text-[var(--brand-primary)]" />
              </div>
              <div className="text-left">
                <p className="text-sm text-white" style={{ fontWeight: 600 }}>Blank Canvas</p>
                <p className="text-[0.6875rem] text-gray-500">Free-hand drawing</p>
              </div>
            </button>
            <button
              onClick={handleUpload}
              className="flex items-center gap-3 p-4 rounded-xl border-2 border-dashed border-[#2a2a4a] hover:border-[var(--brand-primary)] bg-[#161625] transition-colors group"
            >
              <div className="w-11 h-11 rounded-lg bg-[#1e1e35] flex items-center justify-center group-hover:bg-[var(--brand-primary)]/20 transition-colors">
                <Upload className="w-5 h-5 text-gray-500 group-hover:text-[var(--brand-primary)]" />
              </div>
              <div className="text-left">
                <p className="text-sm text-white" style={{ fontWeight: 600 }}>Upload Image</p>
                <p className="text-[0.6875rem] text-gray-500">X-ray, MRI, scan</p>
              </div>
            </button>
          </div>

          {libraryLoading && (
            <div className="flex items-center justify-center py-10 text-sm text-gray-400">
              Loading education images...
            </div>
          )}

          {libraryError && (
            <div className="flex items-center justify-between rounded-xl border border-red-500/30 bg-red-500/10 p-4">
              <p className="text-sm text-red-200">{libraryError}</p>
              <button
                onClick={() => void loadLibrary()}
                className="h-9 px-3 rounded-lg text-xs text-white bg-red-500/20 hover:bg-red-500/30 flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Retry
              </button>
            </div>
          )}

          {/* Anatomy section */}
          {!libraryLoading && !libraryError && anatomyImages.length > 0 && (
          <div>
            <p className="text-[0.6875rem] text-gray-400 mb-3 px-1" style={{ fontWeight: 600 }}>ANATOMY DIAGRAMS</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {anatomyImages.map((img) => (
                <button
                  key={img.id}
                  onClick={() => selectImage(img)}
                  className="rounded-xl overflow-hidden border-2 border-transparent hover:border-[var(--brand-primary)] transition-all group bg-[#161625]"
                >
                  <div className="relative aspect-[3/2]">
                    <img src={img.thumbnail} alt={img.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200" crossOrigin="anonymous" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent" />
                    <p className="absolute bottom-2 left-2.5 text-xs text-white" style={{ fontWeight: 500 }}>{img.name}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
          )}

          {/* Scans section */}
          {!libraryLoading && !libraryError && scanImages.length > 0 && (
          <div>
            <p className="text-[0.6875rem] text-gray-400 mb-3 px-1" style={{ fontWeight: 600 }}>SCANS & X-RAYS</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {scanImages.map((img) => (
                <button
                  key={img.id}
                  onClick={() => selectImage(img)}
                  className="rounded-xl overflow-hidden border-2 border-transparent hover:border-[var(--brand-primary)] transition-all group bg-[#161625]"
                >
                  <div className="relative aspect-[3/2]">
                    <img src={img.thumbnail} alt={img.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200" crossOrigin="anonymous" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent" />
                    <p className="absolute bottom-2 left-2.5 text-xs text-white" style={{ fontWeight: 500 }}>{img.name}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
          )}

          {/* Uploaded section */}
          {uploadedImgs.length > 0 && (
            <div>
              <p className="text-[0.6875rem] text-gray-400 mb-3 px-1" style={{ fontWeight: 600 }}>PATIENT UPLOADS</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {uploadedImgs.map((img) => (
                  <button
                    key={img.id}
                    onClick={() => selectImage(img)}
                    className="rounded-xl overflow-hidden border-2 border-transparent hover:border-[var(--brand-primary)] transition-all group bg-[#161625]"
                  >
                    <div className="relative aspect-[3/2]">
                      <img src={img.thumbnail} alt={img.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200" crossOrigin="anonymous" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent" />
                      <p className="absolute bottom-2 left-2.5 text-xs text-white truncate max-w-[90%]" style={{ fontWeight: 500 }}>{img.name}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {!libraryLoading && !libraryError && allImages.length === 0 && (
            <div className="text-center py-12 text-sm text-gray-500">
              No education templates or patient images found
            </div>
          )}
        </div>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════
  // PHASE 2: DRAWING CANVAS
  // ═══════════════════════════════════════════════════
  return (
    <div className="fixed inset-0 z-50 bg-[#0f0f1a] flex flex-col" style={{ zIndex: 9999 }}>
      {/* ── Top bar — minimal ── */}
      <div className="shrink-0 flex items-center justify-between px-3 h-12 bg-[#161625] border-b border-[#2a2a4a]">
        <button
          onClick={() => setPhase("pick")}
          className="flex items-center gap-1.5 h-9 px-3 rounded-lg text-gray-300 hover:text-white hover:bg-white/10 transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
          <span className="text-xs hidden sm:inline" style={{ fontWeight: 500 }}>Images</span>
        </button>

        <div className="flex items-center gap-1">
          {selectedImage && (
            <span className="text-xs text-gray-400 mr-2 hidden sm:inline">{selectedImage.name}</span>
          )}
          <span className="text-xs text-gray-500 mr-1">{patientName}</span>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => void saveCanvasToDocuments(false)}
            disabled={isSaving}
            className="flex items-center gap-1.5 h-9 px-3 rounded-lg text-gray-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <Save className="w-4 h-4" />
            <span className="text-xs hidden sm:inline" style={{ fontWeight: 500 }}>{isSaving ? "Saving..." : "Save"}</span>
          </button>
          {editingDocumentId && (
            <button
              onClick={() => void saveCanvasToDocuments(true)}
              disabled={isSaving}
              className="flex items-center gap-1.5 h-9 px-3 rounded-lg text-gray-300 hover:text-white hover:bg-white/10 transition-colors"
            >
              <Save className="w-4 h-4" />
              <span className="text-xs hidden sm:inline" style={{ fontWeight: 500 }}>Save Copy</span>
            </button>
          )}
          <button
            onClick={downloadCanvas}
            className="flex items-center gap-1.5 h-9 px-3 rounded-lg text-gray-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <Download className="w-4 h-4" />
            <span className="text-xs hidden sm:inline" style={{ fontWeight: 500 }}>Download</span>
          </button>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-gray-400 hover:text-white hover:bg-red-500/20 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* ── Canvas area ── */}
      <div className="flex-1 relative overflow-hidden">
        <div
          ref={containerRef}
          className="absolute inset-0"
          style={{ touchAction: "none", cursor: activeTool === "text" ? "text" : activeTool === "eraser" ? "cell" : "crosshair" }}
        >
          <canvas ref={bgCanvasRef} className="absolute inset-0" />
          <canvas
            ref={canvasRef}
            className="absolute inset-0"
            onMouseDown={handlePointerDown}
            onMouseMove={handlePointerMove}
            onMouseUp={handlePointerUp}
            onMouseLeave={() => { if (isDrawing) { setIsDrawing(false); saveState(); } }}
            onTouchStart={handlePointerDown}
            onTouchMove={handlePointerMove}
            onTouchEnd={handlePointerUp}
          />

          {/* Text input overlay */}
          {textPosition && (
            <div className="absolute z-20" style={{ left: textPosition.x, top: textPosition.y - 48 }}>
              <div className="flex items-center gap-1.5 bg-[#1e1e35] border border-[#2a2a4a] rounded-xl shadow-2xl p-1.5">
                <input
                  autoFocus
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") placeText();
                    if (e.key === "Escape") { setTextPosition(null); setTextInput(""); }
                  }}
                  placeholder="Type label..."
                  className="bg-transparent text-white text-sm px-3 py-2 outline-none w-44 sm:w-52"
                />
                <button onClick={placeText} className="h-9 px-3 rounded-lg text-white text-xs flex items-center justify-center" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}>Add</button>
                <button onClick={() => { setTextPosition(null); setTextInput(""); }} className="w-9 h-9 rounded-lg text-gray-400 hover:text-white flex items-center justify-center"><X className="w-4 h-4" /></button>
              </div>
            </div>
          )}
        </div>

        {/* Backdrop to close brush panel on outside click/tap */}
        {showBrushPanel && (
          <div
            className="absolute inset-0 z-20 cursor-pointer"
            onClick={() => setShowBrushPanel(false)}
            onTouchEnd={(e) => { e.preventDefault(); setShowBrushPanel(false); }}
          />
        )}

        {/* ── Floating bottom toolbar ── */}
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2">
          {/* Brush size / color panel — shown above toolbar */}
          {showBrushPanel && (
            <div className="relative z-10 bg-[#1e1e35]/95 backdrop-blur-md border border-[#2a2a4a] rounded-2xl p-3 shadow-2xl">
              {/* Colors — hide for eraser */}
              {activeTool !== "eraser" && (
                <>
                  <p className="text-[0.625rem] text-gray-500 mb-2" style={{ fontWeight: 600 }}>COLOR</p>
                  <div className="flex items-center gap-2 mb-3">
                    {colors.map((c) => (
                      <button
                        key={c}
                        onClick={() => setActiveColor(c)}
                        className={`w-9 h-9 rounded-full border-[3px] transition-all ${
                          activeColor === c ? "border-white scale-110 shadow-lg" : "border-transparent hover:border-gray-600"
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </>
              )}
              {/* Size */}
              <p className="text-[0.625rem] text-gray-500 mb-2" style={{ fontWeight: 600 }}>
                {activeTool === "eraser" ? "ERASER SIZE" : "SIZE"}
              </p>
              <div className="flex items-center gap-2">
                {(activeTool === "eraser" ? eraserOptions : brushOptions).map((b) => (
                  <button
                    key={b.label}
                    onClick={() => setBrushSize(b.size)}
                    className={`flex items-center justify-center w-14 h-10 rounded-xl text-xs transition-all ${
                      brushSize === b.size
                        ? "bg-[var(--brand-primary)] text-white"
                        : "bg-[#12122a] text-gray-400 hover:text-white hover:bg-[#2a2a4a]"
                    }`}
                    style={{ fontWeight: 600 }}
                  >
                    <span className="rounded-full bg-current mr-1.5" style={{ width: (activeTool === "eraser" ? b.size : b.size + 2), height: (activeTool === "eraser" ? b.size : b.size + 2) }} />
                    {b.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Main toolbar */}
          <div className="flex items-center gap-1 bg-[#1e1e35]/95 backdrop-blur-md border border-[#2a2a4a] rounded-2xl p-1.5 shadow-2xl">
            {/* Drawing tools */}
            {tools.map((t) => {
              const Icon = t.icon;
              const isActive = activeTool === t.tool;
              return (
                <button
                  key={t.tool}
                  onClick={() => { setActiveTool(t.tool); setShowBrushPanel(false); }}
                  className={`flex flex-col items-center justify-center w-12 h-12 sm:w-14 sm:h-12 rounded-xl transition-all ${
                    isActive ? "bg-[var(--brand-primary)] text-white shadow-lg" : "text-gray-400 hover:text-white hover:bg-white/10"
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[0.5rem] mt-0.5" style={{ fontWeight: 500 }}>{t.label}</span>
                </button>
              );
            })}

            {/* Divider */}
            <div className="w-px h-8 bg-[#2a2a4a] mx-0.5" />

            {/* Color/Size toggle */}
            <button
              onClick={() => setShowBrushPanel(!showBrushPanel)}
              className={`flex flex-col items-center justify-center w-12 h-12 sm:w-14 sm:h-12 rounded-xl transition-all ${
                showBrushPanel ? "bg-white/10 text-white" : "text-gray-400 hover:text-white hover:bg-white/10"
              }`}
            >
              {activeTool === "eraser" ? (
                <Eraser className="w-5 h-5" />
              ) : (
                <div className="w-5 h-5 rounded-full border-2 border-current flex items-center justify-center">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: activeColor }} />
                </div>
              )}
              <span className="text-[0.5rem] mt-0.5" style={{ fontWeight: 500 }}>{activeTool === "eraser" ? "Size" : "Color"}</span>
            </button>

            {/* Divider */}
            <div className="w-px h-8 bg-[#2a2a4a] mx-0.5" />

            {/* Undo */}
            <button
              onClick={undo}
              disabled={historyIndex <= 0}
              className="flex flex-col items-center justify-center w-12 h-12 sm:w-14 sm:h-12 rounded-xl text-gray-400 hover:text-white hover:bg-white/10 disabled:opacity-25 disabled:cursor-not-allowed transition-all"
            >
              <Undo2 className="w-5 h-5" />
              <span className="text-[0.5rem] mt-0.5" style={{ fontWeight: 500 }}>Undo</span>
            </button>

            {/* Redo */}
            <button
              onClick={redo}
              disabled={historyIndex >= history.length - 1}
              className="flex flex-col items-center justify-center w-12 h-12 sm:w-14 sm:h-12 rounded-xl text-gray-400 hover:text-white hover:bg-white/10 disabled:opacity-25 disabled:cursor-not-allowed transition-all"
            >
              <Redo2 className="w-5 h-5" />
              <span className="text-[0.5rem] mt-0.5" style={{ fontWeight: 500 }}>Redo</span>
            </button>

            {/* Clear */}
            <button
              onClick={clearCanvas}
              className="flex flex-col items-center justify-center w-12 h-12 sm:w-14 sm:h-12 rounded-xl text-gray-400 hover:text-red-400 hover:bg-white/10 transition-all"
            >
              <Trash2 className="w-5 h-5" />
              <span className="text-[0.5rem] mt-0.5" style={{ fontWeight: 500 }}>Clear</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
