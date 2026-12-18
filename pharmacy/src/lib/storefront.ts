/**
 * The E-commerce screen's rules: turning the settings form into the request
 * the API accepts, the catalogue filters into query parameters, and a
 * selection into what may actually be listed.
 *
 * Pure, so they are tested without a browser. The server enforces every one
 * of these again - the OTC gate above all - so these only save a round trip.
 */

import type { StorefrontCatalogueItem, StorefrontSettings, StorefrontSettingsInput } from './api/storefrontApi';

/** Shown for any item that is not OTC (backend `PRESCRIPTION_COUNTER_MESSAGE`). */
export const PRESCRIPTION_COUNTER_MESSAGE = 'Available at the pharmacy counter with a prescription';

const PINCODE = /^[1-9][0-9]{5}$/;

/** The settings form as typed: every number is still text. */
export interface StorefrontSettingsDraft {
  enabled: boolean;
  fulfilmentPharmacyId: string;
  fulfilmentBranchId: string;
  deliveryCharge: string;
  freeDeliveryAbove: string;
  minOrderValue: string;
  pincodes: string;
  allowPickup: boolean;
  allowHomeDelivery: boolean;
  holdHours: string;
  notes: string;
}

export function toSettingsDraft(settings: StorefrontSettings): StorefrontSettingsDraft {
  return {
    enabled: settings.enabled,
    fulfilmentPharmacyId: settings.fulfilmentPharmacyId ?? '',
    fulfilmentBranchId: settings.fulfilmentBranchId ?? '',
    deliveryCharge: String(settings.deliveryCharge ?? 0),
    freeDeliveryAbove: settings.freeDeliveryAbove === null ? '' : String(settings.freeDeliveryAbove),
    minOrderValue: String(settings.minOrderValue ?? 0),
    pincodes: (settings.serviceablePincodes ?? []).join(', '),
    allowPickup: settings.allowPickup,
    allowHomeDelivery: settings.allowHomeDelivery,
    holdHours: String(settings.holdHours ?? 48),
    notes: settings.notes ?? '',
  };
}

/** Splits a typed list on commas, spaces or new lines. */
export function parsePincodes(text: string): { valid: string[]; invalid: string[] } {
  const valid = new Set<string>();
  const invalid: string[] = [];
  for (const token of text.split(/[\s,;]+/)) {
    const code = token.trim();
    if (!code) continue;
    if (PINCODE.test(code)) valid.add(code);
    else invalid.push(code);
  }
  return { valid: [...valid].sort(), invalid };
}

const asMoney = (text: string): number | null => {
  if (!text.trim()) return null;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : Number.NaN;
};

/**
 * The request, or the first problem that stops it. Problems are phrased for
 * the pharmacist and in the order the form reads, top to bottom.
 */
export function buildSettingsPayload(
  draft: StorefrontSettingsDraft,
  options: { multiplePharmacies: boolean },
): { payload: StorefrontSettingsInput; problem: null } | { payload: null; problem: string } {
  const fail = (problem: string) => ({ payload: null, problem }) as const;

  if (draft.enabled && options.multiplePharmacies && !draft.fulfilmentPharmacyId) {
    return fail('Choose the counter that fulfils online orders.');
  }
  if (draft.enabled && !draft.allowPickup && !draft.allowHomeDelivery) {
    return fail('Offer pickup, home delivery or both before opening the storefront.');
  }

  const deliveryCharge = asMoney(draft.deliveryCharge) ?? 0;
  if (Number.isNaN(deliveryCharge)) return fail('Delivery charge must be zero or more.');
  const freeDeliveryAbove = asMoney(draft.freeDeliveryAbove);
  if (freeDeliveryAbove !== null && Number.isNaN(freeDeliveryAbove)) {
    return fail('Free delivery threshold must be zero or more, or left blank.');
  }
  const minOrderValue = asMoney(draft.minOrderValue) ?? 0;
  if (Number.isNaN(minOrderValue)) return fail('Minimum order must be zero or more.');

  const holdHours = Number(draft.holdHours);
  if (!Number.isInteger(holdHours) || holdHours < 1 || holdHours > 720) {
    return fail('Hold orders for 1 to 720 hours.');
  }

  const { valid, invalid } = parsePincodes(draft.pincodes);
  if (invalid.length) {
    return fail(`Not a 6-digit PIN code: ${invalid.slice(0, 5).join(', ')}.`);
  }

  return {
    problem: null,
    payload: {
      enabled: draft.enabled,
      fulfilmentPharmacyId: options.multiplePharmacies ? draft.fulfilmentPharmacyId || null : null,
      fulfilmentBranchId: draft.fulfilmentBranchId || null,
      deliveryCharge,
      freeDeliveryAbove,
      minOrderValue,
      serviceablePincodes: valid,
      allowPickup: draft.allowPickup,
      allowHomeDelivery: draft.allowHomeDelivery,
      holdHours,
      notes: draft.notes.trim() || null,
    },
  };
}

export const CATALOGUE_FILTERS = ['all', 'listed', 'unlisted', 'otc', 'in-stock'] as const;
export type CatalogueFilter = (typeof CATALOGUE_FILTERS)[number];

export const CATALOGUE_FILTER_LABEL: Record<CatalogueFilter, string> = {
  all: 'All items',
  listed: 'Listed online',
  unlisted: 'Not listed',
  otc: 'OTC only',
  'in-stock': 'In stock',
};

/** The nestjs-paginate query for one page of the catalogue. */
export function catalogueQuery(input: {
  page: number;
  limit: number;
  search: string;
  filter: CatalogueFilter;
}): Record<string, string | number> {
  const query: Record<string, string | number> = {
    page: input.page,
    limit: input.limit,
    sortBy: 'name:ASC',
  };
  if (input.search.trim()) query.search = input.search.trim();
  switch (input.filter) {
    case 'listed':
      query['filter.onlineListed'] = '$eq:true';
      break;
    case 'unlisted':
      query['filter.onlineListed'] = '$eq:false';
      break;
    case 'otc':
      query['filter.schedule'] = '$eq:OTC';
      break;
    case 'in-stock':
      query['filter.stockQty'] = '$gt:0';
      break;
    default:
      break;
  }
  return query;
}

/**
 * Of the ticked rows, which can be listed. Non-OTC rows are split out so the
 * screen can say why they were left, instead of sending a request the server
 * will refuse as a whole.
 */
export function splitListable(rows: readonly StorefrontCatalogueItem[]): {
  listable: StorefrontCatalogueItem[];
  refused: StorefrontCatalogueItem[];
} {
  const listable: StorefrontCatalogueItem[] = [];
  const refused: StorefrontCatalogueItem[] = [];
  for (const row of rows) {
    if (row.notListableReason) refused.push(row);
    else listable.push(row);
  }
  return { listable, refused };
}
