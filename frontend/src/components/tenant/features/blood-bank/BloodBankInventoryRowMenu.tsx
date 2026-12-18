"use client";

import {
  ArrowRightLeft,
  Eye,
  MoreHorizontal,
  Printer,
  QrCode,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { InventoryRowAction } from "./inventory.helpers";

const MENU_ITEMS: Record<
  InventoryRowAction,
  { label: string; icon: typeof Eye; danger?: boolean }
> = {
  view: { label: "View", icon: Eye },
  qr: { label: "View QR", icon: QrCode },
  label: { label: "Print label", icon: Printer },
  quarantine: { label: "Quarantine", icon: ShieldAlert, danger: true },
  release: { label: "Release from quarantine", icon: ShieldCheck },
  move: { label: "Move location", icon: ArrowRightLeft },
};

export function BloodBankInventoryRowMenu({
  actions,
  onSelect,
}: {
  actions: InventoryRowAction[];
  onSelect: (action: InventoryRowAction) => void;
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
