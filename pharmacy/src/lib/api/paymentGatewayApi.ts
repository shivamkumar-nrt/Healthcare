/**
 * Calls behind the Payment Gateway screen and "Send payment link". See
 * `@/lib/paymentGateway` for which permission each route takes.
 *
 * Reads throw, so a screen can say it failed rather than show an empty list
 * that looks like "no links yet".
 */

import { apiGet, apiGetPaginated, apiPost } from '../http';
import {
  buildEventsQuery,
  buildLinksQuery,
  type GatewayEventRow,
  type GatewayEventStatus,
  type GatewayStatus,
  type PaymentLinkFilters,
  type PaymentLinkRow,
  type ReconcileResult,
  type SalePaymentLinkResult,
} from '../paymentGateway';

const G = '/pharmacy/payment-gateway';

export const paymentGatewayApi = {
  status() {
    return apiGet<GatewayStatus>(`${G}/status`);
  },

  /** `sortBy` is nestjs-paginate's `column:DIR`; the API's newest-first when left out. */
  links(filters: PaymentLinkFilters, page: number, limit: number, sortBy?: string) {
    return apiGetPaginated<PaymentLinkRow>(`${G}/links${buildLinksQuery(filters, page, limit, sortBy)}`);
  },

  events(status: GatewayEventStatus | '', page: number, limit: number) {
    return apiGetPaginated<GatewayEventRow>(`${G}/events${buildEventsQuery(status, page, limit)}`);
  },

  reconcile(linkId: string) {
    return apiPost<ReconcileResult>(`${G}/links/${encodeURIComponent(linkId)}/reconcile`);
  },

  /** The amount is the bill's due on the server; nothing is sent. */
  salePaymentLink(saleId: string) {
    return apiPost<SalePaymentLinkResult>(`/pharmacy/pos/sales/${encodeURIComponent(saleId)}/payment-link`);
  },
};
