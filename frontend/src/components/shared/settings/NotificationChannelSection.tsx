"use client";

import { useState } from "react";
import { CheckCircle2, Eye, EyeOff, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";

/**
 * One channel block of the notification settings (icon, title, connection
 * badge, show-secrets eye, on/off switch, body). Used by the clinic's
 * Notifications page for every channel and by the Super Admin's Email (SMTP)
 * page. Without `onToggle` there is no switch and the body is always shown.
 */
export function NotificationChannelSection({ icon: Icon,
  iconColor,
  title,
  description,
  enabled,
  onToggle,
  connected,
  children,
}: { icon: React.ElementType;
  iconColor: string;
  title: string;
  description: string;
  enabled: boolean;
  onToggle?: () => void;
  connected?: boolean;
  children: React.ReactNode | ((showSecrets: boolean) => React.ReactNode);
  isFirst?: boolean;
  isLast?: boolean;
}) { const [showSecrets, setShowSecrets] = useState(false);

  return (
    <div>
      {/* Section Header */}
      <div className="px-4 md:px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${iconColor}`}>
            <Icon className="w-4.5 h-4.5" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <span className="text-sm text-gray-900 dark:text-white">{title}</span>
              {connected !== undefined && (
                <Badge
                  variant="secondary"
                  className={`text-[0.625rem] px-1.5 py-0 ${ connected
                      ? "bg-green-500/10 text-green-600 dark:text-green-400"
                      : "bg-red-500/10 text-red-600 dark:text-red-400"
                  }`}
                >
                  <span className="flex items-center gap-1">
                    {connected ? (
                      <CheckCircle2 className="w-3 h-3" />
                    ) : (
                      <XCircle className="w-3 h-3" />
                    )}
                    {connected ? "Connected" : "Not Connected"}
                  </span>
                </Badge>
              )}
            </div>
            <p className="text-xs text-gray-500 dark:text-zinc-500 mt-0.5">{description}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {children && (
            <button
              onClick={() => setShowSecrets(!showSecrets)}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-zinc-300 transition-colors"
              title={showSecrets ? "Hide secrets" : "Show secrets"}
            >
              {showSecrets ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          )}
          {onToggle && <Switch checked={enabled} onCheckedChange={onToggle} />}
        </div>
      </div>

      {/* Section Body */}
      {enabled && (
        <div className="px-4 md:px-6 py-4">
          {typeof children === "function"
            ? (children as (showSecrets: boolean) => React.ReactNode)(showSecrets)
            : children}
        </div>
      )}
    </div>
  );
}
