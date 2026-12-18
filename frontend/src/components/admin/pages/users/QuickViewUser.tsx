"use client";

import {
  X,
  Mail,
  Phone,
  Calendar,
  Shield,
  CheckCircle,
  Ban,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  phone?: string;
  status: string;
  lastActive: string;
  joinedDate: string;
  avatar: string;
}

interface QuickViewUserProps {
  user: User | null;
  open: boolean;
  onClose: () => void;
  onViewFull?: (userId: string) => void;
}

export function QuickViewUser({
  user,
  open,
  onClose,
  onViewFull,
}: QuickViewUserProps) {
  if (!user) return null;

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen">
        {/* Fixed Header */}
        <SheetHeader variant="brand">
          <div className="flex items-start justify-between">
            <SheetTitle>
              {user.name}
            </SheetTitle>
          </div>
          <SheetDescription className="sr-only">
            Quick view of user details
          </SheetDescription>
        </SheetHeader>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto">
          <div className="p-6 space-y-6">
            {/* User Profile */}
            <div className="flex flex-col items-center text-center pb-6 border-b border-gray-200 dark:border-zinc-800">
              <Avatar className="w-20 h-20 mb-3">
                <AvatarFallback
                  className="text-white text-2xl"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  {user.avatar}
                </AvatarFallback>
              </Avatar>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                {user.name}
              </h3>
              <p className="text-sm text-gray-600 dark:text-zinc-400 mb-3">
                {user.email}
              </p>
              <Badge
                variant={user.status === "Active" ? "default" : "secondary"}
                className={
                  user.status === "Active"
                    ? "bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-400"
                    : "bg-gray-100 dark:bg-zinc-800 text-gray-800 dark:text-zinc-400"
                }
              >
                {user.status === "Active" ? (
                  <CheckCircle className="w-3 h-3 mr-1" />
                ) : (
                  <Ban className="w-3 h-3 mr-1" />
                )}
                {user.status}
              </Badge>
            </div>

            {/* Information Sections */}
            <div className="space-y-4">
              {/* Role */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Shield className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Role
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {user.role}
                  </p>
                </div>
              </div>

              {/* Email */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Mail className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Email Address
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white break-all">
                    {user.email}
                  </p>
                </div>
              </div>

              {/* Phone */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Phone className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Phone Number
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {user.phone || "Not provided"}
                  </p>
                </div>
              </div>

              {/* Joined Date */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Joined Date
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {user.joinedDate}
                  </p>
                </div>
              </div>

              {/* Last Active */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <CheckCircle className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Last Active
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {user.lastActive}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Fixed Bottom Button */}
        {onViewFull && (
          <div className="flex-shrink-0 px-6 py-4 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
            <Button
              className="w-full"
              variant="outline"
              onClick={() => onViewFull(user.id)}
            >
              View Full Details
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
