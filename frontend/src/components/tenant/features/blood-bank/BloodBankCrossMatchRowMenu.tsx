"use client";

import { Ban, ClipboardCheck, MoreHorizontal, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { CrossMatchRowAction } from "./crossmatch.helpers";

const MENU_ITEMS: Record<
  CrossMatchRowAction,
  { label: string; icon: typeof Ban; danger?: boolean }
> = {
  result: { label: "Record result", icon: ClipboardCheck },
  verify: { label: "Verify", icon: ShieldCheck },
  cancel: { label: "Cancel cross-match", icon: Ban, danger: true },
};

/** Renders nothing when the user has no valid action for the row. */
export function BloodBankCrossMatchRowMenu({
  actions,
  onSelect,
}: {
  actions: CrossMatchRowAction[];
  onSelect: (action: CrossMatchRowAction) => void;
}) {
  if (actions.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 w-7 p-0" aria-label="Row actions">
          <MoreHorizontal className="w-4 h-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {actions.map((action) => {
          const entry = MENU_ITEMS[action];
          const Icon = entry.icon;
          return (
            <DropdownMenuItem
              key={action}
              onClick={() => onSelect(action)}
              className={entry.danger ? "text-red-600 focus:text-red-600" : undefined}
            >
              <Icon className="w-3.5 h-3.5 mr-2" /> {entry.label}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
