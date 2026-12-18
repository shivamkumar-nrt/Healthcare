"use client";

import { TenantLiveChat } from "@/components/tenant/dashboard/shell/TenantLiveChat";

export function LiveChatPage() {
  return <TenantLiveChat isOpen onClose={() => undefined} mode="admin" />;
}
