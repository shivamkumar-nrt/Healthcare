"use client";

import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Download, Upload, Database, Check, RotateCcw } from "lucide-react";

export function BackupRestoreSettings() {
  const { activeTab, isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canSettingUpdate = can("setting", "update");

  const [autoBackup, setAutoBackup] = useState("daily");
  const [retentionDays, setRetentionDays] = useState("30");

  // Mock backup history
  const backupHistory = [
    {
      id: 1,
      date: "2024-02-16T10:00:00Z",
      size: "2.4 GB",
      type: "Automatic",
      status: "completed",
    },
    {
      id: 2,
      date: "2024-02-15T10:00:00Z",
      size: "2.3 GB",
      type: "Automatic",
      status: "completed",
    },
    {
      id: 3,
      date: "2024-02-14T15:30:00Z",
      size: "2.2 GB",
      type: "Manual",
      status: "completed",
    },
  ];

  const handleSave = () => {
    console.log("Backup settings saved");
  };

  const handleReset = () => {
    setAutoBackup("daily");
    setRetentionDays("30");
  };

  return (
    <>
      <PageHeader
        title={activeTab.label}
        breadcrumbs={[
          {
            label: "Settings",
            onClick: () => console.log("Navigate"),
          },
          { label: activeTab.label },
        ]}
        actions={[
          ...(canSettingUpdate
            ? [
                {
                  label: "Reset",
                  icon: RotateCcw,
                  onClick: handleReset,
                  variant: "outline" as const,
                },
                {
                  label: "Save Changes",
                  icon: Check,
                  onClick: handleSave,
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 py-4">
        {/* Main Container with Border */}
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          {/* Automatic Backup Configuration Section */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Automatic Backup
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Configure automated backup schedule and retention policies.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Backup Frequency
                  </Label>
                  <Select
                    disabled={!canSettingUpdate}
                    value={autoBackup}
                    onValueChange={setAutoBackup}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="hourly">Hourly</SelectItem>
                      <SelectItem value="daily">Daily (2:00 AM)</SelectItem>
                      <SelectItem value="weekly">
                        Weekly (Sunday 2:00 AM)
                      </SelectItem>
                      <SelectItem value="monthly">
                        Monthly (1st, 2:00 AM)
                      </SelectItem>
                      <SelectItem value="disabled">Disabled</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Retention Period
                  </Label>
                  <Select
                    disabled={!canSettingUpdate}
                    value={retentionDays}
                    onValueChange={setRetentionDays}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="7">7 days</SelectItem>
                      <SelectItem value="14">14 days</SelectItem>
                      <SelectItem value="30">30 days</SelectItem>
                      <SelectItem value="60">60 days</SelectItem>
                      <SelectItem value="90">90 days</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          </div>

          {/* Backup History Section */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Recent Backups
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                View and manage your backup history.
              </p>
            </div>
            <div className="space-y-3">
              {backupHistory.map((backup) => (
                <div
                  key={backup.id}
                  className="flex items-center justify-between p-3 border border-gray-200 dark:border-zinc-800 rounded-lg hover:bg-gray-50 dark:hover:bg-zinc-900 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded bg-[var(--brand-primary)] flex items-center justify-center text-white flex-shrink-0">
                      <Database className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-medium text-gray-900 dark:text-white">
                        {new Date(backup.date).toLocaleString()}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs text-gray-600 dark:text-zinc-400">
                          {backup.size}
                        </span>
                        <span className="text-xs text-gray-600 dark:text-zinc-400">
                          •
                        </span>
                        <Badge
                          variant="secondary"
                          className="bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-0 text-xs h-4 px-1.5"
                        >
                          {backup.type}
                        </Badge>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!canSettingUpdate}
                      className="h-7 border-gray-200 dark:border-zinc-800 hover:bg-gray-50 dark:hover:bg-zinc-900"
                    >
                      <Download className="w-3 h-3 mr-1" />
                      <span className="text-xs">Download</span>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!canSettingUpdate}
                      className="h-7 border-gray-200 dark:border-zinc-800 hover:bg-gray-50 dark:hover:bg-zinc-900"
                    >
                      <Upload className="w-3 h-3 mr-1" />
                      <span className="text-xs">Restore</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
