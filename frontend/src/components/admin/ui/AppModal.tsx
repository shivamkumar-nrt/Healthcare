"use client";

import { ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface AppModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  maxWidthClassName?: string;
}

export function AppModal({
  open,
  onOpenChange,
  title,
  description,
  children,
  maxWidthClassName = "sm:max-w-[500px]",
}: AppModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={`${maxWidthClassName} border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-0 overflow-hidden`}
      >
        <DialogHeader className="m-4 mb-0">
          <DialogTitle>{title}</DialogTitle>
          {description ? (
            <DialogDescription className="text-xs">
              {description}
            </DialogDescription>
          ) : null}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
