"use client";

import { createContext, useContext, useState, ReactNode } from "react";
import sidebarData from "@/data/sidebar.json";

// Define Types
type Module = (typeof sidebarData)[0];
type Tab = Module["tabs"][0];

interface DashboardContextType {
  activeModule: Module;
  setActiveModule: (module: Module) => void;
  activeTab: Tab;
  setActiveTab: (tab: Tab) => void;
  isHeaderPinned: boolean;
  setIsHeaderPinned: (pinned: boolean) => void;
}

const DashboardContext = createContext<DashboardContextType | undefined>(
  undefined,
);

export function DashboardProvider({ children }: { children: ReactNode }) {
  const [activeModule, setActiveModule] = useState<Module>(sidebarData[0]);
  const [activeTab, setActiveTab] = useState<Tab>(sidebarData[0].tabs[0]);
  const [isHeaderPinned, setIsHeaderPinned] = useState(true);

  return (
    <DashboardContext.Provider
      value={{
        activeModule,
        setActiveModule,
        activeTab,
        setActiveTab,
        isHeaderPinned,
        setIsHeaderPinned,
      }}
    >
      {children}
    </DashboardContext.Provider>
  );
}

export function useDashboard() {
  const context = useContext(DashboardContext);
  if (context === undefined) {
    throw new Error("useDashboard must be used within a DashboardProvider");
  }
  return context;
}
