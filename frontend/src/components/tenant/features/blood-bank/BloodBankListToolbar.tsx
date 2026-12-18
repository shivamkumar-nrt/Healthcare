"use client";

import { RefreshCw, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/** Refresh icon (with tooltip) and Reset button shared by in-page list toolbars. */
export function BloodBankListToolbarActions({
  onReload,
  onReset,
  loading,
  refreshLabel,
}: {
  onReload: () => void;
  onReset: () => void;
  loading: boolean;
  refreshLabel: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 w-9 p-0"
            onClick={onReload}
            aria-label={refreshLabel}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{refreshLabel}</TooltipContent>
      </Tooltip>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-9"
        onClick={onReset}
      >
        <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Reset
      </Button>
    </div>
  );
}
