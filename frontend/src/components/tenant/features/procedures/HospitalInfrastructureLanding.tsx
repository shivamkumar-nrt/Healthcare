"use client";

import { Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { LegacyProcedureRedirect } from "./LegacyProcedureRedirect";
import {
  HOSPITAL_INFRASTRUCTURE_PATH,
  HOSPITAL_INFRASTRUCTURE_ROOMS_PATH,
} from "./hospital-infrastructure-routes";

/**
 * The module's tab address, `/hospital-infrastructure/manage`.
 *
 * It has no screen of its own: it opens Buildings, the top of the hierarchy,
 * for anyone who can manage the infrastructure masters, and Rooms for a role
 * that may only see rooms (the tab is reachable with either permission).
 */
export function HospitalInfrastructureLanding() {
  const { permissionSlugs, permissionsLoading } = useAuth();

  if (permissionsLoading) {
    return (
      <div className="flex h-64 w-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-gray-400 dark:text-zinc-500" />
        <span className="sr-only">Loading</span>
      </div>
    );
  }

  const to = hasPermissionSlug(permissionSlugs, "tenant:procedure.room-masters:read")
    ? `${HOSPITAL_INFRASTRUCTURE_PATH}/buildings`
    : HOSPITAL_INFRASTRUCTURE_ROOMS_PATH;
  return <LegacyProcedureRedirect to={to} />;
}
