"use client";

import { appointmentsService } from "@/services/appointments.service";
import { billingService } from "@/services/billing.service";
import { getPatients } from "@/services/patients.service";
import { pharmacyService } from "@/services/pharmacy.service";
import { usersService } from "@/services/users.service";
import {
  formatSearchCurrency,
  formatSearchDate,
  getPermittedGlobalSearchSources,
  isSearchableGlobalQuery,
  joinHitParts,
  searchHitImageUrl,
  type GlobalSearchGroupKey,
  type GlobalSearchGroupResult,
  type GlobalSearchHit,
} from "@/services/global-search.helpers";
import type { TenantAccessManifest } from "@/lib/tenant-navigation-manifest";

/**
 * Quick Search data layer.
 *
 * There is no single global-search endpoint on the backend; instead this fans
 * out to the existing permission-guarded list endpoints (each already
 * tenant-scoped from the JWT and each supporting nestjs-paginate's `search`
 * param). Two consequences are deliberate:
 *
 *  - a group is only queried when the signed-in user can reach its module, so
 *    Quick Search never hints at data the user cannot open;
 *  - a group whose request fails is dropped rather than failing the whole
 *    search, so one unavailable module cannot break the palette.
 */

export {
  GLOBAL_SEARCH_MIN_QUERY_LENGTH,
  type GlobalSearchGroupKey,
  type GlobalSearchGroupResult,
  type GlobalSearchHit,
} from "@/services/global-search.helpers";

type SourceRunner = (query: string, limit: number) => Promise<GlobalSearchHit[]>;

const RUNNERS: Record<GlobalSearchGroupKey, SourceRunner> = {
  patients: async (query, limit) => {
    const response = await getPatients({ search: query }, { pageSize: limit });
    return response.data.map((patient) => ({
      id: patient.id,
      group: "patients",
      title: patient.name,
      subtitle: joinHitParts([
        patient.patientNumber,
        patient.phone,
        patient.email,
      ]),
      badge: patient.status,
      imageUrl: patient.avatarUrl,
      url: `/patients/all-patients/${patient.id}`,
    }));
  },

  appointments: async (query, limit) => {
    const response = await appointmentsService.getAppointments(
      { search: query },
      { pageSize: limit },
    );
    return response.data.map((appointment) => ({
      id: appointment.id,
      group: "appointments",
      title: appointment.patientName,
      subtitle: joinHitParts([
        formatSearchDate(appointment.appointmentDate),
        appointment.startTime,
        appointment.doctorName,
      ]),
      badge: appointment.status,
      url: `/opd/appointments/${appointment.id}`,
    }));
  },

  invoices: async (query, limit) => {
    const response = await billingService.getInvoices({ search: query, limit });
    return response.data.map((invoice) => ({
      id: invoice.id,
      group: "invoices",
      title: invoice.invoiceNumber,
      subtitle: joinHitParts([
        invoice.patientName,
        formatSearchDate(invoice.date),
        formatSearchCurrency(invoice.total),
      ]),
      badge: invoice.status,
      url: `/billing/invoices/${invoice.id}`,
    }));
  },

  medicines: async (query, limit) => {
    const response = await pharmacyService.listMedicines({
      search: query,
      page: 1,
      limit,
    });
    return response.data.map((medicine) => ({
      id: medicine.id,
      group: "medicines",
      title: medicine.name,
      subtitle: joinHitParts([
        medicine.code,
        medicine.strength,
        medicine.genericName,
      ]),
      badge: `${medicine.totalStockQty ?? medicine.stockQty ?? 0} in stock`,
      url: `/pharmacy/medicines/${medicine.id}`,
    }));
  },

  staff: async (query, limit) => {
    const response = await usersService.getUsers(
      { search: query },
      { pageSize: limit },
    );
    return response.data.map((user) => {
      const name = [user.profile?.firstName, user.profile?.lastName]
        .filter(Boolean)
        .join(" ")
        .trim();
      return {
        id: user.id,
        group: "staff",
        title: name || user.email,
        subtitle: joinHitParts([
          user.role?.name,
          user.profile?.department,
          user.email,
        ]),
        badge: user.isActive ? "Active" : "Inactive",
        imageUrl: searchHitImageUrl(user.profile?.avatar),
        url: `/team/staff/${user.id}`,
      };
    });
  },
};

export async function searchTenantData({
  access,
  query,
  permissionSlugs,
  planFeatureSlugs,
  limitPerGroup = 5,
}: {
  access: TenantAccessManifest;
  query: string;
  permissionSlugs: Set<string>;
  planFeatureSlugs?: Set<string>;
  limitPerGroup?: number;
}): Promise<GlobalSearchGroupResult[]> {
  const trimmed = query.trim();
  if (!isSearchableGlobalQuery(trimmed)) {
    return [];
  }

  const sources = getPermittedGlobalSearchSources(
    access,
    permissionSlugs,
    planFeatureSlugs,
  );
  const settled = await Promise.allSettled(
    sources.map((source) => RUNNERS[source.key](trimmed, limitPerGroup)),
  );

  return settled
    .map((result, index) => {
      const source = sources[index];
      // A module that errors (permission drift, feature disabled, backend not
      // deployed) is simply absent from the palette.
      const hits = result.status === "fulfilled" ? result.value : [];
      return {
        key: source.key,
        label: source.label,
        modulePath: source.modulePath,
        hits,
      };
    })
    .filter((group) => group.hits.length > 0);
}
