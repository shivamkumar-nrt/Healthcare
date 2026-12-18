"use client";

import { Routes } from "@/config/routes";

import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Check, RotateCcw, Info, Globe, Clock } from "lucide-react";

export function SystemSettings() {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canSettingUpdate = can("setting", "update");

  // Initial values
  const initialValues = {
    appName: "Klinivate",
    appUrl: "https://app.klinivate.com",
    timezone: "UTC",
    dateFormat: "MM/DD/YYYY",
    timeFormat: "12h",
    language: "en",
    currency: "USD",
    itemsPerPage: "25",
    sessionTimeout: "30",
  };

  const [formData, setFormData] = useState(initialValues);

  const handleReset = () => {
    setFormData(initialValues);
  };

  const handleChange = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };
  return (
    <div className="flex flex-col flex-1 overflow-hidden">
      <PageHeader
        title="System Settings"
        description="Configure global system settings and preferences"
        breadcrumbs={[
          { label: "Dashboard", onClick: () => router.push(Routes.Dashboard) },
          {
            label: "Settings",
            onClick: () => router.push(Routes.SystemSettings),
          },
          { label: "System" },
        ]}
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="flex-1 overflow-auto">
        <div className="p-6 space-y-6">
          {/* General Settings */}
          <Card className="p-6 border border-gray-200 dark:border-zinc-800">
            <div className="flex items-center gap-2 mb-6">
              <Globe className="w-5 h-5 text-[var(--brand-primary)]" />
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                General Settings
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <Label htmlFor="appName">
                  Application Name
                  <Info className="inline-block w-3 h-3 ml-1 text-gray-400" />
                </Label>
                <Input
                  id="appName"
                  value={formData.appName}
                  disabled={!canSettingUpdate}
                  onChange={(e) => handleChange("appName", e.target.value)}
                  placeholder="Enter application name"
                />
                <p className="text-xs text-gray-600 dark:text-zinc-400 mt-1">
                  The name displayed across the application
                </p>
              </div>

              <div>
                <Label htmlFor="appUrl">
                  Application URL
                  <Info className="inline-block w-3 h-3 ml-1 text-gray-400" />
                </Label>
                <Input
                  id="appUrl"
                  value={formData.appUrl}
                  disabled={!canSettingUpdate}
                  onChange={(e) => handleChange("appUrl", e.target.value)}
                  placeholder="https://app.example.com"
                />
                <p className="text-xs text-gray-600 dark:text-zinc-400 mt-1">
                  Base URL for the application
                </p>
              </div>

              <div>
                <Label htmlFor="language">
                  Default Language
                  <Info className="inline-block w-3 h-3 ml-1 text-gray-400" />
                </Label>
                <Select
                  disabled={!canSettingUpdate}
                  value={formData.language}
                  onValueChange={(val) => handleChange("language", val)}
                >
                  <SelectTrigger id="language">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="en">English</SelectItem>
                    <SelectItem value="es">Spanish</SelectItem>
                    <SelectItem value="fr">French</SelectItem>
                    <SelectItem value="de">German</SelectItem>
                    <SelectItem value="hi">Hindi</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label htmlFor="currency">Default Currency</Label>
                <Select
                  disabled={!canSettingUpdate}
                  value={formData.currency}
                  onValueChange={(val) => handleChange("currency", val)}
                >
                  <SelectTrigger id="currency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="USD">USD - US Dollar</SelectItem>
                    <SelectItem value="EUR">EUR - Euro</SelectItem>
                    <SelectItem value="GBP">GBP - British Pound</SelectItem>
                    <SelectItem value="INR">INR - Indian Rupee</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </Card>

          {/* Date & Time Settings */}
          <Card className="p-6 border border-gray-200 dark:border-zinc-800">
            <div className="flex items-center gap-2 mb-6">
              <Clock className="w-5 h-5 text-[var(--brand-primary)]" />
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
                Date & Time Settings
              </h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <Label htmlFor="timezone">
                  Timezone
                  <Info className="inline-block w-3 h-3 ml-1 text-gray-400" />
                </Label>
                <Select
                  disabled={!canSettingUpdate}
                  value={formData.timezone}
                  onValueChange={(val) => handleChange("timezone", val)}
                >
                  <SelectTrigger id="timezone">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="UTC">
                      UTC - Coordinated Universal Time
                    </SelectItem>
                    <SelectItem value="America/New_York">
                      EST - Eastern Time
                    </SelectItem>
                    <SelectItem value="America/Los_Angeles">
                      PST - Pacific Time
                    </SelectItem>
                    <SelectItem value="Europe/London">GMT - London</SelectItem>
                    <SelectItem value="Asia/Kolkata">IST - India</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label htmlFor="dateFormat">Date Format</Label>
                <Select
                  disabled={!canSettingUpdate}
                  value={formData.dateFormat}
                  onValueChange={(val) => handleChange("dateFormat", val)}
                >
                  <SelectTrigger id="dateFormat">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MM/DD/YYYY">MM/DD/YYYY</SelectItem>
                    <SelectItem value="DD/MM/YYYY">DD/MM/YYYY</SelectItem>
                    <SelectItem value="YYYY-MM-DD">YYYY-MM-DD</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label htmlFor="timeFormat">Time Format</Label>
                <Select
                  disabled={!canSettingUpdate}
                  value={formData.timeFormat}
                  onValueChange={(val) => handleChange("timeFormat", val)}
                >
                  <SelectTrigger id="timeFormat">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="12h">12-hour (AM/PM)</SelectItem>
                    <SelectItem value="24h">24-hour</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </Card>

          {/* Display Settings */}
          <Card className="p-6 border border-gray-200 dark:border-zinc-800">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-6">
              Display Settings
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <Label htmlFor="itemsPerPage">
                  Items Per Page
                  <Info className="inline-block w-3 h-3 ml-1 text-gray-400" />
                </Label>
                <Select
                  disabled={!canSettingUpdate}
                  value={formData.itemsPerPage}
                  onValueChange={(val) => handleChange("itemsPerPage", val)}
                >
                  <SelectTrigger id="itemsPerPage">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10">10</SelectItem>
                    <SelectItem value="25">25</SelectItem>
                    <SelectItem value="50">50</SelectItem>
                    <SelectItem value="100">100</SelectItem>
                  </SelectContent>
                </Select>
                <p className="text-xs text-gray-600 dark:text-zinc-400 mt-1">
                  Default number of items to display per page in tables
                </p>
              </div>

              <div>
                <Label htmlFor="sessionTimeout">
                  Session Timeout (minutes)
                  <Info className="inline-block w-3 h-3 ml-1 text-gray-400" />
                </Label>
                <Input
                  id="sessionTimeout"
                  type="number"
                  value={formData.sessionTimeout}
                  disabled={!canSettingUpdate}
                  onChange={(e) =>
                    handleChange("sessionTimeout", e.target.value)
                  }
                  placeholder="30"
                />
                <p className="text-xs text-gray-600 dark:text-zinc-400 mt-1">
                  Automatically log out users after inactivity
                </p>
              </div>
            </div>
          </Card>

          {/* Action Buttons */}
          {canSettingUpdate && (
            <div className="flex gap-3">
              <Button>
                <Check className="w-4 h-4 mr-2" />
                Save Changes
              </Button>
              <Button variant="outline" onClick={handleReset}>
                <RotateCcw className="w-4 h-4 mr-2" />
                Reset to Defaults
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
