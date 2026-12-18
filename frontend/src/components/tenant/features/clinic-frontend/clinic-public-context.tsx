"use client";

import { createContext, useContext } from "react";
import {
  PUBLIC_CLINIC_SETTINGS_FALLBACK,
  type PublicClinicBranch,
  type PublicClinicSettings,
} from "@/services/clinic-public.service";

const ClinicPublicContext = createContext<PublicClinicSettings>(
  PUBLIC_CLINIC_SETTINGS_FALLBACK,
);

const ClinicBranchesContext = createContext<PublicClinicBranch[]>([]);

export function ClinicPublicProvider({
  children,
  settings,
  branches = [],
}: {
  children: React.ReactNode;
  settings: PublicClinicSettings;
  /** Address, phone and hours per branch, for the header, footer and contact blocks. */
  branches?: PublicClinicBranch[];
}) {
  return (
    <ClinicPublicContext.Provider value={settings}>
      <ClinicBranchesContext.Provider value={branches}>
        {children}
      </ClinicBranchesContext.Provider>
    </ClinicPublicContext.Provider>
  );
}

export function useClinicPublic() {
  return useContext(ClinicPublicContext);
}

/** The clinic's public branches; empty when none are set up. */
export function useClinicBranches() {
  return useContext(ClinicBranchesContext);
}
