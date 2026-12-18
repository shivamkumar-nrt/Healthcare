"use client";

import { RenderApp } from "@/components/shared/RenderApp";
import { DashboardLayoutContent } from "@/components/shared/layoutComponent";
import { DashboardProvider } from "@/contexts/DashboardContext";
import sidebarData from "@/data/sidebar.json";
import {
  BarChart3,
  CreditCard,
  FileText,
  Headphones,
  Images,
  LayoutDashboard,
  Mail,
  Network,
  Package,
  RefreshCw,
  Settings,
  Users,
} from "lucide-react";

// Icon mapping for sidebar modules
const iconMap: Record<string, React.ElementType> = {
  dashboard: LayoutDashboard,
  users: Users,
  content: FileText,
  products: Package,
  analytics: BarChart3,
  account: Network,
  settings: Settings,
  tenants: Network,
  plans: CreditCard,
  subscriptions: RefreshCw,
  cms: FileText,
  communications: Mail,
  support: Headphones,
  media: Images,
};

// Map sidebar data with icons
const sidebarModules = sidebarData.map((module: { id: string }) => ({
  ...module,
  icon: iconMap[module.id] || LayoutDashboard,
}));

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RenderApp>
    <DashboardProvider>
      <DashboardLayoutContent sidebarModules={sidebarModules}>
        {children}
      </DashboardLayoutContent>
    </DashboardProvider>
    </RenderApp>
  );
}
