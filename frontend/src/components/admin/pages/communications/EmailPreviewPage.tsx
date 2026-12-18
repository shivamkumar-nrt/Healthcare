"use client";

import { useDashboard } from "@/contexts/DashboardContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useState } from "react";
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
import { Send, Eye, Code, Mail } from "lucide-react";

export function EmailPreviewPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { appName, primaryColor } = useTheme();

  const [selectedTemplate, setSelectedTemplate] = useState("welcome");
  const [testEmail, setTestEmail] = useState("");
  const [viewMode, setViewMode] = useState<"preview" | "html">("preview");

  return (
    <>
      {/* Header */}
      <PageHeader
        title="Email Preview & Testing"
        breadcrumbs={[
          {
            label: "Communications",
            onClick: () => console.log("Navigate to Communications"),
          },
          { label: "Email Preview" },
        ]}
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      {/* Main Content */}
      <div className={`px-4 pb-4 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Panel - Template Selection & Test Controls */}
          <div className="space-y-6">
            <Card className="p-6 border border-gray-200 dark:border-zinc-800">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                Template Selection
              </h3>
              <div className="space-y-4">
                <div>
                  <Label htmlFor="template">Select Template</Label>
                  <Select
                    value={selectedTemplate}
                    onValueChange={setSelectedTemplate}
                  >
                    <SelectTrigger id="template">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="welcome">Welcome Email</SelectItem>
                      <SelectItem value="password-reset">
                        Password Reset
                      </SelectItem>
                      <SelectItem value="subscription">
                        Subscription Confirmation
                      </SelectItem>
                      <SelectItem value="invoice">Invoice Receipt</SelectItem>
                      <SelectItem value="verification">
                        Account Verification
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label>View Mode</Label>
                  <div className="flex gap-2 mt-2">
                    <Button
                      variant={viewMode === "preview" ? "default" : "outline"}
                      size="sm"
                      onClick={() => setViewMode("preview")}
                      className="flex-1"
                    >
                      <Eye className="w-4 h-4 mr-2" />
                      Preview
                    </Button>
                    <Button
                      variant={viewMode === "html" ? "default" : "outline"}
                      size="sm"
                      onClick={() => setViewMode("html")}
                      className="flex-1"
                    >
                      <Code className="w-4 h-4 mr-2" />
                      HTML
                    </Button>
                  </div>
                </div>
              </div>
            </Card>

            <Card className="p-6 border border-gray-200 dark:border-zinc-800">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                Send Test Email
              </h3>
              <div className="space-y-4">
                <div>
                  <Label htmlFor="testEmail">Test Email Address</Label>
                  <Input
                    id="testEmail"
                    type="email"
                    placeholder="test@example.com"
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                  />
                </div>
                <Button className="w-full">
                  <Send className="w-4 h-4 mr-2" />
                  Send Test Email
                </Button>
              </div>
            </Card>
          </div>

          {/* Right Panel - Email Preview */}
          <div className="lg:col-span-2">
            <Card className="p-6 border border-gray-200 dark:border-zinc-800 h-full">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                Email Preview
              </h3>

              {viewMode === "preview" ? (
                <div className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 rounded-lg p-8 min-h-[600px]">
                  {/* Email Header */}
                  <div className="border-b border-gray-200 dark:border-zinc-700 pb-4 mb-6">
                    <div className="flex items-center gap-3 mb-2">
                      <div className="w-12 h-12 rounded-lg bg-[var(--brand-primary)] flex items-center justify-center text-white">
                        <Mail className="w-6 h-6" />
                      </div>
                      <div>
                        <h4 className="font-semibold text-gray-900 dark:text-white">
                          {appName}
                        </h4>
                        <p className="text-sm text-gray-600 dark:text-zinc-400">
                          noreply@klinivate.com
                        </p>
                      </div>
                    </div>
                    <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
                      Welcome to {appName}!
                    </h2>
                  </div>

                  {/* Email Body */}
                  <div className="space-y-4 text-gray-700 dark:text-zinc-300">
                    <p>Hi [User Name],</p>
                    <p>
                      Welcome to {appName}! We&apos;re excited to have you on board.
                      Your account has been successfully created and you&apos;re
                      ready to get started.
                    </p>
                    <p>
                      Here are some quick steps to help you get the most out of
                      your account:
                    </p>
                    <ul className="list-disc list-inside space-y-2 ml-4">
                      <li>Complete your profile</li>
                      <li>Explore the dashboard</li>
                      <li>Invite team members</li>
                      <li>Set up your first project</li>
                    </ul>
                    <div className="pt-4">
                      <Button>Get Started</Button>
                    </div>
                    <p className="text-sm">
                      If you have any questions, feel free to reach out to our
                      support team.
                    </p>
                    <p>
                      Best regards,
                      <br />
                      The {appName} Team
                    </p>
                  </div>

                  {/* Email Footer */}
                  <div className="border-t border-gray-200 dark:border-zinc-700 mt-8 pt-6 text-center">
                    <p className="text-xs text-gray-500 dark:text-zinc-500">
                      © {new Date().getFullYear()} {appName}. All rights reserved.
                    </p>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mt-2">
                      <a href="#" className="hover:underline">
                        Unsubscribe
                      </a>{" "}
                      |{" "}
                      <a href="#" className="hover:underline">
                        Privacy Policy
                      </a>
                    </p>
                  </div>
                </div>
              ) : (
                <div className="bg-zinc-900 rounded-lg p-4 min-h-[600px] overflow-auto">
                  <pre className="text-xs text-green-400 font-mono">
                    <code>{`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Welcome to ${appName}</title>
</head>
<body style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
  <div style="padding: 40px 20px;">
    <h1 style="color: ${primaryColor};">Welcome to ${appName}!</h1>
    <p>Hi [User Name],</p>
    <p>Welcome to ${appName}! We're excited to have you on board...</p>
    <!-- More HTML content -->
  </div>
</body>
</html>`}</code>
                  </pre>
                </div>
              )}
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}
