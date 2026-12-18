"use client";

import {
  Ban,
  Check,
  Eye,
  MoreHorizontal,
  PackageCheck,
  Pencil,
  Send,
  Truck,
  X,
  Route,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { TransferAction } from "./transfer.helpers";

const MENU_ITEMS: Record<
  TransferAction,
  { label: string; icon: typeof Eye; danger?: boolean }
> = {
  view: { label: "View", icon: Eye },
  edit: { label: "Edit draft", icon: Pencil },
  request: { label: "Request approval", icon: Send },
  approve: { label: "Approve", icon: Check },
  reject: { label: "Reject", icon: X, danger: true },
  dispatch: { label: "Dispatch", icon: Truck },
  "in-transit": { label: "Mark in transit", icon: Route },
  receive: { label: "Receive", icon: PackageCheck },
  cancel: { label: "Cancel transfer", icon: Ban, danger: true },
};

export function BloodBankTransferRowMenu({
  actions,
  onSelect,
}: {
  actions: TransferAction[];
  onSelect: (action: TransferAction) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 w-7 p-0" aria-label="Row actions">
          <MoreHorizontal className="w-4 h-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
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

export { MENU_ITEMS as TRANSFER_MENU_ITEMS };
