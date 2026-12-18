"use client";

import type { ComponentType } from "react";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface RowMenuItem<TKey extends string> {
  key: TKey;
  label: string;
  icon: ComponentType<{ className?: string }>;
  danger?: boolean;
}

/** Generic "..." menu shared by the issue, return, transfusion and reaction tables. */
export function BloodBankIssueRowMenu<TKey extends string>({
  items,
  onSelect,
}: {
  items: RowMenuItem<TKey>[];
  onSelect: (key: TKey) => void;
}) {
  return (
    <div onClick={(event) => event.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-7 w-7 p-0" aria-label="Row actions">
            <MoreHorizontal className="w-4 h-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <DropdownMenuItem
                key={item.key}
                onClick={() => onSelect(item.key)}
                className={item.danger ? "text-red-600 focus:text-red-600" : undefined}
              >
                <Icon className="w-3.5 h-3.5 mr-2" /> {item.label}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
