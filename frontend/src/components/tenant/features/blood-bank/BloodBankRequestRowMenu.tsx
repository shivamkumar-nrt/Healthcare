"use client";

import {
  Ban,
  CheckCheck,
  CheckCircle2,
  Eye,
  MoreHorizontal,
  Pencil,
  Send,
  ThumbsUp,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { RequestRowAction } from "./request.helpers";

const MENU_ITEMS: Record<
  RequestRowAction,
  { label: string; icon: typeof Eye; danger?: boolean }
> = {
  view: { label: "View", icon: Eye },
  edit: { label: "Edit", icon: Pencil },
  submit: { label: "Submit", icon: Send },
  acknowledge: { label: "Acknowledge", icon: CheckCircle2 },
  approve: { label: "Approve", icon: ThumbsUp },
  reject: { label: "Reject", icon: XCircle, danger: true },
  cancel: { label: "Cancel request", icon: Ban, danger: true },
  complete: { label: "Complete", icon: CheckCheck },
};

export function BloodBankRequestRowMenu({
  actions,
  onSelect,
}: {
  actions: RequestRowAction[];
  onSelect: (action: RequestRowAction) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 w-7 p-0"
          aria-label="Row actions"
          onClick={(event) => event.stopPropagation()}
        >
          <MoreHorizontal className="w-4 h-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48" onClick={(event) => event.stopPropagation()}>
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
