"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Check, Maximize2, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  MODAL_HEADER_BAND_CLASS,
  MODAL_HEADER_CLOSE_CLASS,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { ConsultationSummaryView } from "@/services/appointments.service";
import { ConsultationSummaryPreview } from "@/components/tenant/features/consultations/print-templates/ConsultationSummaryPreview";
import {
  CONSULTATION_PRINT_TEMPLATE_OPTIONS,
  type ConsultationPrintTemplate,
} from "@/components/tenant/features/consultations/consultation-print-templates";

/**
 * Previews of the consultation print designs in Settings > Consultation Layout
 * (17-11-2026): a thumbnail under each design and a full-screen view on click.
 * Drawn by the same sheets as the consultation's own print preview, on a
 * sample consultation in the clinic's branding.
 */

// The round arrows in the header band, beside the title rather than pinned
// to the corner like its close button.
const BAND_ARROW_CLASS =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-white/40 bg-white/15 text-white transition-colors hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-hidden [&_svg]:size-4";

// The sheets are A4 at 96 dpi.
const SHEET_WIDTH = 794;
const SHEET_HEIGHT = 1123;

/** A sheet at its print size, scaled down to the width it is given. */
export function ScaledSheet({
  view,
  maxScale = 1,
}: {
  view: ConsultationSummaryView;
  maxScale?: number;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const [sheetHeight, setSheetHeight] = useState(SHEET_HEIGHT);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    const sheet = sheetRef.current;
    if (!frame || !sheet) return;
    const update = () => {
      setScale(Math.min(maxScale, frame.clientWidth / SHEET_WIDTH));
      setSheetHeight(Math.max(SHEET_HEIGHT, sheet.offsetHeight));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(frame);
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [maxScale]);

  return (
    <div ref={frameRef} className="w-full">
      <div
        className="relative mx-auto overflow-hidden"
        style={{ width: SHEET_WIDTH * scale, height: sheetHeight * scale }}
      >
        <div
          ref={sheetRef}
          className="absolute left-0 top-0"
          style={{
            width: SHEET_WIDTH,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
          }}
        >
          <ConsultationSummaryPreview view={view} />
        </div>
      </div>
    </div>
  );
}

/** The top of the sheet under a design's card; opens it full screen. */
export function PrintDesignThumbnail({
  view,
  label,
  onOpen,
}: {
  view: ConsultationSummaryView;
  label: string;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Preview ${label} full screen`}
      className="group relative block h-52 w-full overflow-hidden rounded-md border border-gray-200 bg-gray-100 dark:border-zinc-800 dark:bg-zinc-900 cursor-zoom-in"
    >
      {/* Not interactive: it is a picture of the page. */}
      <div className="pointer-events-none select-none" aria-hidden="true">
        <ScaledSheet view={view} />
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-white/95 to-transparent dark:from-zinc-900/95" />
      <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-full bg-gray-900/80 px-2.5 py-1 text-[0.6875rem] font-medium text-white opacity-90 transition-opacity group-hover:opacity-100">
        <Maximize2 className="h-3 w-3" aria-hidden="true" />
        Preview
      </span>
    </button>
  );
}

/** One design at full size, with the others a click away. */
export function PrintDesignFullPreview({
  template,
  viewFor,
  selectedTemplate,
  canSelect,
  onSelect,
  onNavigate,
  onClose,
}: {
  template: ConsultationPrintTemplate | null;
  viewFor: (template: ConsultationPrintTemplate) => ConsultationSummaryView;
  selectedTemplate: ConsultationPrintTemplate;
  canSelect: boolean;
  onSelect: (template: ConsultationPrintTemplate) => void;
  onNavigate: (template: ConsultationPrintTemplate) => void;
  onClose: () => void;
}) {
  const index = CONSULTATION_PRINT_TEMPLATE_OPTIONS.findIndex(
    (option) => option.value === template,
  );
  const option = index >= 0 ? CONSULTATION_PRINT_TEMPLATE_OPTIONS[index] : null;
  const count = CONSULTATION_PRINT_TEMPLATE_OPTIONS.length;
  const step = (by: number) =>
    onNavigate(
      CONSULTATION_PRINT_TEMPLATE_OPTIONS[(index + by + count) % count].value,
    );

  return (
    <Dialog open={Boolean(option)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="flex h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-[calc(100vw-2rem)] sm:max-w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden p-0 [&>button]:hidden"
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") step(1);
          if (event.key === "ArrowLeft") step(-1);
        }}
      >
        {option ? (
          <>
            <DialogTitle className="sr-only">
              {option.label} preview
            </DialogTitle>
            <DialogDescription className="sr-only">
              {option.description} Sample consultation.
            </DialogDescription>
            <div
              className={`m-3 mb-0 flex shrink-0 items-center justify-between gap-3 ${MODAL_HEADER_BAND_CLASS}`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => step(-1)}
                  aria-label="Previous design"
                  className={BAND_ARROW_CLASS}
                >
                  <ChevronLeft />
                </button>
                <div className="min-w-0">
                  <h2 className="truncate text-lg font-semibold leading-tight tracking-tight">
                    {option.label}
                  </h2>
                  <p className="truncate text-xs opacity-80">
                    {index + 1} of {count} · Sample consultation
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => step(1)}
                  aria-label="Next design"
                  className={BAND_ARROW_CLASS}
                >
                  <ChevronRight />
                </button>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {canSelect ? (
                  option.value === selectedTemplate ? (
                    <span className="hidden sm:inline-flex items-center gap-1 text-xs font-medium">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Selected
                    </span>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 border-white/30 bg-white/10 text-xs text-white hover:bg-white/20"
                      onClick={() => onSelect(option.value)}
                    >
                      Use this design
                    </Button>
                  )
                ) : null}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close preview"
                className={MODAL_HEADER_CLOSE_CLASS}
              >
                <X />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-gray-100 p-3 sm:p-6 dark:bg-zinc-900">
              <div className="mx-auto max-w-[794px] shadow-2xl">
                <ScaledSheet view={viewFor(option.value)} />
              </div>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
