'use client';

import { useMemo } from 'react';
import { analyticsApi } from '@/lib/api/analyticsApi';
import {
  cashLeftOpen,
  coldChainGapCount,
  expiryAlertCount,
  LOW_STOCK_STATUSES,
  outstandingAlertCount,
  refillAlertCount,
  reorderAlertCount,
  staleTransfers,
  type AlertCounts,
} from '@/lib/analyticsAlerts';
import { daysAgoIso } from '@/lib/format';
import { useReport } from '@/components/analytics/useReport';
import { useGate } from '@/components/analytics/ReportKit';

/**
 * Every read `/alerts` is built from, made once for the whole page.
 *
 * The badges on the tabs and the lists under them come from the same answers,
 * so a badge can never disagree with the list it opens. Each read is made only
 * for a role its route admits; the rest stay `null` and show as unread.
 */
export function useAlertData({
  refreshKey,
  staleDays,
  pharmacyId,
}: {
  /** Bumped by the refresh button. */
  refreshKey: number;
  staleDays: number;
  /** The counter whose drawer is checked; undefined checks the branch's. */
  pharmacyId?: string;
}) {
  const gates = {
    stockStatus: useGate('stockStatus'),
    batchRegister: useGate('batchRegister'),
    reorder: useGate('reorder'),
    refills: useGate('refills'),
    patientCredit: useGate('patientCredit'),
    payablesDueSchedule: useGate('payablesDueSchedule'),
    inTransit: useGate('inTransit'),
    coldChain: useGate('coldChain'),
    cashClosure: useGate('cashClosure'),
  };
  const key = String(refreshKey);
  const yesterday = daysAgoIso(1);

  const lowStock = useReport(gates.stockStatus, () => analyticsApi.medicinesInStatus(LOW_STOCK_STATUSES), key);
  const batches = useReport(gates.batchRegister, () => analyticsApi.batchRegister(), key);
  const reorder = useReport(gates.reorder, () => analyticsApi.reorderSuggestions(), key);
  const refills = useReport(gates.refills, () => analyticsApi.refillWorklist(), key);
  const credit = useReport(gates.patientCredit, () => analyticsApi.patientCredit(), key);
  const dues = useReport(gates.payablesDueSchedule, () => analyticsApi.payablesDueSchedule(), key);
  const transfers = useReport(gates.inTransit, () => analyticsApi.inTransitTransfers(), key);
  const coldChain = useReport(gates.coldChain, () => analyticsApi.coldChainGaps(), key);
  const cash = useReport(
    gates.cashClosure,
    () => analyticsApi.cashClosurePreview({ date: yesterday, ...(pharmacyId ? { pharmacyId } : {}) }),
    `${key}|${yesterday}|${pharmacyId ?? ''}`,
  );

  const stale = useMemo(
    () => (transfers.data ? staleTransfers(transfers.data, staleDays) : null),
    [transfers.data, staleDays],
  );

  const open = cashLeftOpen(cash.data);
  const counts: AlertCounts = {
    'low-stock': lowStock.data ? lowStock.data.meta.totalItems : null,
    expiry: expiryAlertCount(batches.data),
    reorder: reorderAlertCount(reorder.data),
    refill: refillAlertCount(refills.data),
    outstanding: outstandingAlertCount(credit.data, dues.data),
    transfer: stale ? stale.length : null,
    coldChain: coldChainGapCount(coldChain.data),
    cashOpen: open === null ? null : open ? 1 : 0,
  };

  const isLoading = [lowStock, batches, reorder, refills, credit, dues, transfers, coldChain, cash].some(
    (state) => state.isLoading,
  );

  return {
    gates,
    lowStock,
    batches,
    reorder,
    refills,
    credit,
    dues,
    transfers,
    stale,
    coldChain,
    cash,
    counts,
    isLoading,
  };
}

export type AlertData = ReturnType<typeof useAlertData>;
