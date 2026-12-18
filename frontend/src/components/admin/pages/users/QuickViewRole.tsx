"use client";

import { Shield, Users, Calendar, CheckCircle } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface Role {
  id: string;
  name: string;
  description: string;
  userCount: number;
  permissions: {
    key: string;
    label: string;
    description: string;
  }[];
  createdDate: string;
  color: string;
}

interface QuickViewRoleProps {
  role: Role | null;
  open: boolean;
  onClose: () => void;
  onViewUsers?: (roleName: string) => void;
}

export function QuickViewRole({
  role,
  open,
  onClose,
  onViewUsers,
}: QuickViewRoleProps) {
  if (!role) return null;

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen">
        {/* Fixed Header */}
        <SheetHeader variant="brand">
          <div className="flex items-start justify-between">
            <SheetTitle>
              {role.name}
            </SheetTitle>
          </div>
          <SheetDescription className="sr-only">
            Quick view of role details
          </SheetDescription>
        </SheetHeader>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto">
          <div className="p-6 space-y-6">
            {/* Role Profile */}
            <div className="flex flex-col items-center text-center pb-6 border-b border-gray-200 dark:border-zinc-800">
              <div
                className="w-20 h-20 rounded-lg flex items-center justify-center mb-3"
                style={{ backgroundColor: `${role.color}20` }}
              >
                <Shield className="w-10 h-10" style={{ color: role.color }} />
              </div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                {role.name}
              </h3>
              <p className="text-sm text-gray-600 dark:text-zinc-400 mb-3">
                {role.description}
              </p>
              <Badge className="bg-gray-100 dark:bg-zinc-900 text-gray-800 dark:text-zinc-400 border border-gray-200 dark:border-zinc-800">
                <Users className="w-3 h-3 mr-1" />
                {role.userCount} {role.userCount === 1 ? "User" : "Users"}
              </Badge>
            </div>

            {/* Information Sections */}
            <div className="space-y-4">
              {/* User Count */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Users className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Total Users
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {role.userCount} {role.userCount === 1 ? "User" : "Users"}
                  </p>
                </div>
              </div>

              {/* Created Date */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Created Date
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {role.createdDate}
                  </p>
                </div>
              </div>

              {/* Permissions */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Shield className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-2">
                    Permissions ({role.permissions.length})
                  </p>
                  <div className="space-y-1.5">
                    {role.permissions.map((permission, index) => (
                      <div
                        key={permission.key || index}
                        className="flex items-start gap-2 text-sm text-gray-900 dark:text-white"
                      >
                        <CheckCircle className="w-3.5 h-3.5 mt-1 text-green-600 dark:text-green-400 flex-shrink-0" />
                        <div>
                          <p className="font-semibold">{permission.label}</p>
                          <p className="text-xs text-gray-500 dark:text-zinc-500">
                            {permission.description}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Fixed Bottom Button */}
        {onViewUsers && (
          <div className="flex-shrink-0 px-6 py-4 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
            <Button
              className="w-full"
              variant="outline"
              onClick={() => onViewUsers(role.name)}
            >
              <Users className="w-4 h-4 mr-2" />
              View All Users
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
