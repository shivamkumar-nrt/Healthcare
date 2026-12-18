'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Ban, Clock, FileText, Loader2, RefreshCw, Stethoscope, Store, Truck, User, Zap } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { apiGetAllPagesSafe, apiPost, toQueryString } from '@/lib/http';
import { useToast } from '@/lib/toast';
import { count, showQty, todayIso, type QtyUnits } from '@/lib/format';
import { subscribeToPharmacyQueue } from '@/lib/queueStream';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import Pagination from '@/components/Pagination';
import { Field, Modal, compactInputClass, smallButtonClass, buttonClass, textareaClass } from '@/components/ui/form';
import { allergyFlagLine, allergyLine, pregnancyLine, qtyNotSet, refillLine } from '@/lib/rxAlerts';

export interface PendingPrescriptionItem {
  id: string;
  medication: string;
  dosage: string | null;
  frequency: string | null;
  duration: string | null;
  instructions: string | null;
  prescribedQty: number;
  dispensedQty: number;
  pendingQty: number;
  matchedMedicineId: string | null;
  matchedMedicineCode: string | null;
  /** What the quantities count ("Tablet"); null when the item is not matched. */
  salesUnitLabel?: string | null;
  /** The pack it comes in ("Strip", 10 to a strip); absent on servers before 2 Nov. */
  purchaseUnitLabel?: string | null;
  unitsPerPurchaseUnit?: number | null;
  /** How the quantity was read from the dose, frequency and duration. */
  prescribedQtyBasis?: string | null;
  /** quantity | calculated | ai | legacy; null when nobody could read it. */
  prescribedQtySource?: string | null;
  /**
   * Sent by servers from the 25 Sep prescription-linkage change on; older
   * ones leave them out. `dispensedQty` is then net of returns.
   */
  returnedQty?: number;
  refillsAuthorised?: number;
  refillsRemaining?: number;
  /** YYYY-MM-DD. */
  refillValidUntil?: string | null;
  /** The patient's allergy entries this medicine may trigger. */
  allergyFlags?: string[];
}

export interface PendingPrescription {
  id: string;
  consultationId: string;
  patientId: string;
  patientNumber: string;
  patientName: string;
  branchId: string;
  branchName: string | null;
  doctorName: string;
  department: string;
  date: string;
  time: string;
  status: string;
  totalPendingQty: number;
  items: PendingPrescriptionItem[];
  reorderRequestId?: string | null;
  /** Pickup or home delivery, as the patient asked (26 Nov on). */
  reorderFulfilmentMode?: 'pickup' | 'delivery' | null;
  reorderDeliveryAddress?: string | null;
  reorderDeliveryPhone?: string | null;
  /** The patient's recorded allergies (25 Sep on; 'nil/none/NKDA' already dropped). */
  allergies?: string[];
  /** Only when meaningful. */
  pregnancyStatus?: string | null;
}

/** Nothing is owed on any line: a refill with no repeat left, typically. */
function nothingToGive(rx: PendingPrescription): boolean {
  return rx.items.every((item) => item.pendingQty <= 0);
}

const DEFAULT_DECLINE_REASON = 'No repeat is authorised on this prescription. Please book a review with the doctor.';

function itemUnits(item: PendingPrescriptionItem): QtyUnits {
  return { unitsPerPack: item.unitsPerPurchaseUnit, packLabel: item.purchaseUnitLabel, unitLabel: item.salesUnitLabel };
}

interface EMRRxQueueProps {
  onLoadRxToBill: (rx: PendingPrescription) => void;
  /** Stock at this counter by medicine, when the counter has it loaded. */
  stockByMedicineId?: ReadonlyMap<string, number> | null;
}

/**
 * The consultation-to-counter hand-off.
 *
 * These are prescriptions a doctor has written that nobody has fully dispensed
 * yet (the last seven days, so a patient who comes back tomorrow is still
 * here), plus any refill a patient has asked for from the portal. The list is
 * scoped by the backend to the branch the operator belongs to, which is why
 * there is no branch picker here: the counter you are standing at is the queue
 * you are meant to work.
 */
export default function EMRRxQueue({ onLoadRxToBill, stockByMedicineId = null }: EMRRxQueueProps) {
  const { activeBranch, hasAccess } = useRBAC();
  const canDispense = hasAccess('CAN_CREATE_POS_BILL');

  const [rows, setRows] = useState<PendingPrescription[]>([]);
  const [pendingTotal, setPendingTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isLive, setIsLive] = useState(false);
  const [date, setDate] = useState(todayIso());
  const [search, setSearch] = useState('');
  const toast = useToast();
  // The refill request being declined, and the reason the patient record gets.
  const [declining, setDeclining] = useState<PendingPrescription | null>(null);
  const [declineReason, setDeclineReason] = useState(DEFAULT_DECLINE_REASON);
  const [isDeclining, setIsDeclining] = useState(false);

  const load = useCallback(async () => {
    if (!canDispense) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    // The whole queue, not its first page: a prescription on page two is a
    // patient standing at the counter that the screen says is not there.
    const queue = await apiGetAllPagesSafe<PendingPrescription>(
      (page) =>
        `/pharmacy/prescriptions/pending${toQueryString({
          date,
          page,
          limit: 100,
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(activeBranch.branchId ? { branchId: activeBranch.branchId } : {}),
        })}`,
    );
    setRows(queue.rows);
    setPendingTotal(queue.totalItems);
    setIsLoading(false);
  }, [canDispense, date, search, activeBranch.branchId]);

  useDebouncedLoadEffect(load, [load], 300);

  // The queue refreshes itself every minute and on every push; the page the
  // pharmacist is on survives that, and only a new date, search or branch
  // starts again at page 1.
  const paged = usePagedRows(rows, `${date}|${search.trim()}|${activeBranch.branchId ?? ''}`, 10);

  // The counter is a queue: a prescription written two minutes ago should be
  // here without anybody reloading the page. The API pushes that as it
  // happens, so the timer below is only what catches the case where the push
  // channel is down.
  useEffect(() => {
    if (!canDispense) return;
    return subscribeToPharmacyQueue({
      onEvent: () => void load(),
      onStatusChange: setIsLive,
    });
  }, [canDispense, load]);

  // The safety net. Kept even while the stream is up, because a stream can go
  // quiet without ever reporting an error - a proxy timing the connection out,
  // say - and a queue that has silently stopped moving is worse at a counter
  // than a queue that is a minute behind. It backs off while the push channel
  // is proving itself.
  useEffect(() => {
    if (!canDispense) return;
    const timer = window.setInterval(() => void load(), isLive ? 300_000 : 60_000);
    return () => window.clearInterval(timer);
  }, [canDispense, load, isLive]);

  const openDecline = (rx: PendingPrescription) => {
    setDeclineReason(DEFAULT_DECLINE_REASON);
    setDeclining(rx);
  };

  const submitDecline = async () => {
    if (!declining?.reorderRequestId) return;
    setIsDeclining(true);
    const done = await toast.run(
      () =>
        apiPost(`/pharmacy/prescriptions/reorder-requests/${declining.reorderRequestId}/decline`, {
          reason: declineReason.trim() || undefined,
        }),
      {
        success: `Refill request for ${declining.patientName} declined.`,
        failure: 'Could not decline the refill request.',
      },
    );
    setIsDeclining(false);
    if (done !== null) {
      setDeclining(null);
      void load();
    }
  };

  if (!canDispense) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center text-xs text-muted-foreground">
        Dispensing rights are needed to see the prescription queue.
      </div>
    );
  }

  return (
    <div className="glass-panel p-5 rounded-2xl border border-info/30 space-y-4 bg-card">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-info/10 border border-info/30 flex items-center justify-center text-info-emphasis">
            <FileText className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-bold text-foreground text-base flex items-center gap-2">
              Prescription queue
              <span className="px-2 py-0.5 rounded-full text-[11px] font-black bg-info/20 text-info-emphasis border border-info/40">
                LIVE
              </span>
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Written in consultation, waiting at {activeBranch.name}.{' '}
              {isLive ? 'Arrives as it is written.' : 'Refreshes every minute.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            aria-label="Prescription date"
            className={`${compactInputClass} w-auto! tabular-nums`}
          />
          <input
            type="search"
            // F5 lands here: type a name, then Tab to the card's Dispense.
            autoFocus
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Patient, token or doctor…"
            aria-label="Search the queue"
            className={`${compactInputClass} w-auto!`}
          />
          <button
            onClick={() => void load()}
            aria-label="Refresh"
            className={`${smallButtonClass.secondary} px-2! text-primary-emphasis`}
          >
            {isLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
          </button>
          <span className="inline-flex h-8 items-center tabular-nums text-[13px] font-semibold text-primary-emphasis px-3 bg-primary/5 border border-primary/30 rounded-md">
            {count(pendingTotal)} pending
          </span>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="py-12 text-center text-xs text-muted-foreground">
          {isLoading ? 'Loading the queue…' : 'Nothing waiting. The counter is clear.'}
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {paged.pageRows.map((rx) => (
            <div
              key={rx.id}
              className="glass-card p-4 rounded-xl border border-border space-y-3 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="tabular-nums text-info-emphasis font-bold text-xs">
                      {rx.patientNumber}
                    </span>
                    <h3 className="font-bold text-foreground text-sm mt-0.5 flex items-center gap-2">
                      <User className="w-3.5 h-3.5 text-primary-emphasis shrink-0" />
                      <span className="truncate">{rx.patientName}</span>
                    </h3>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {rx.date} &bull; {rx.time} &bull; {rx.branchName ?? '—'}
                    </p>
                  </div>

                  <span className="px-2 py-0.5 text-[11px] font-bold bg-warning/20 text-warning-emphasis rounded-sm border border-warning/30 flex items-center gap-1 shrink-0">
                    <Clock className="w-3 h-3" /> {rx.status}
                  </span>
                </div>

                <div className="mt-2 text-xs text-info-emphasis font-medium flex items-center gap-1.5">
                  <Stethoscope className="w-3.5 h-3.5 text-info-emphasis" /> {rx.doctorName}
                  {rx.department ? ` • ${rx.department}` : ''}
                </div>

                {(allergyLine(rx.allergies) || pregnancyLine(rx.pregnancyStatus)) && (
                  <div className="mt-2 text-[11px] font-bold text-danger-emphasis bg-danger/10 border border-danger/30 rounded-sm px-2 py-1 space-y-0.5">
                    {allergyLine(rx.allergies) && <div>{allergyLine(rx.allergies)}</div>}
                    {pregnancyLine(rx.pregnancyStatus) && <div>{pregnancyLine(rx.pregnancyStatus)}</div>}
                  </div>
                )}

                {rx.reorderRequestId && (
                  <div className="mt-2 text-[11px] font-bold text-primary-emphasis bg-primary/10 border border-primary/30 rounded-sm px-2 py-1">
                    Refill requested by the patient.
                    {rx.reorderFulfilmentMode === 'delivery' ? (
                      <span className="block mt-1 font-semibold text-foreground">
                        <Truck className="inline w-3.5 h-3.5 mr-1 -mt-0.5 text-primary-emphasis" />
                        Home delivery: {rx.reorderDeliveryAddress}
                        {rx.reorderDeliveryPhone ? ` · ${rx.reorderDeliveryPhone}` : ''}
                        {!rx.reorderDeliveryPhone && (
                          <span className="block font-semibold text-warning-emphasis">
                            No phone number for this delivery. Get one from the patient before sending it out.
                          </span>
                        )}
                        <span className="block font-normal text-muted-foreground">
                          The bill opens it on Home delivery; dispatch it from there.
                        </span>
                      </span>
                    ) : (
                      <span className="block mt-1 font-semibold text-foreground">
                        <Store className="inline w-3.5 h-3.5 mr-1 -mt-0.5 text-primary-emphasis" />
                        Pickup at the pharmacy
                      </span>
                    )}
                    {nothingToGive(rx) && (
                      <span className="block font-semibold text-danger-emphasis">
                        Nothing left to give: no repeat is authorised. Decline the request.
                      </span>
                    )}
                  </div>
                )}

                <div className="mt-2 pt-2 border-t border-border space-y-1.5">
                  <div className="text-[11px] font-bold text-muted-foreground tracking-wider">
                    Prescribed items
                  </div>
                  {rx.items.map((item) => (
                    <div
                      key={item.id}
                      className="bg-background p-2 rounded-lg border border-border text-xs flex justify-between items-center gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground truncate">{item.medication}</div>
                        <div className="text-[11px] text-muted-foreground truncate">
                          {[item.dosage, item.frequency, item.duration].filter(Boolean).join(' • ') ||
                            '—'}
                        </div>
                        {!item.matchedMedicineId && (
                          <div className="text-[11px] text-warning-emphasis font-bold">
                            Not matched to a stocked item
                          </div>
                        )}
                        {allergyFlagLine(item.allergyFlags) && (
                          <span className="mt-0.5 inline-block px-1.5 py-px text-[11px] font-bold bg-danger/10 text-danger-emphasis rounded-sm border border-danger/30">
                            {allergyFlagLine(item.allergyFlags)}
                          </span>
                        )}
                        {refillLine(item) && (
                          <div className="text-[11px] text-info-emphasis tabular-nums">{refillLine(item)}</div>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        {!item.matchedMedicineId ? null : qtyNotSet(item) ? (
                          <span className="text-xs font-bold text-warning-emphasis whitespace-nowrap">
                            Qty not set
                          </span>
                        ) : (
                          item.pendingQty > 0 && (
                            <span
                              title={item.prescribedQtyBasis ?? undefined}
                              className="tabular-nums font-bold text-primary-emphasis text-xs whitespace-nowrap"
                            >
                              To give{' '}
                              {showQty(item.pendingQty, itemUnits(item))}
                            </span>
                          )
                        )}
                        {(() => {
                          const stock =
                            item.matchedMedicineId && stockByMedicineId
                              ? stockByMedicineId.get(item.matchedMedicineId)
                              : undefined;
                          if (stock === undefined) return null;
                          const inPacks = showQty(Math.max(0, stock), itemUnits(item));
                          const short = !qtyNotSet(item) && stock < item.pendingQty;
                          return (
                            <div
                              className={`text-[11px] tabular-nums whitespace-nowrap ${
                                stock <= 0
                                  ? 'font-bold text-danger-emphasis'
                                  : short
                                    ? 'font-bold text-warning-emphasis'
                                    : 'text-muted-foreground'
                              }`}
                            >
                              {stock <= 0 ? 'Out of stock' : short ? `Only ${inPacks} available` : `${inPacks} available`}
                            </div>
                          );
                        })()}
                        {item.dispensedQty > 0 && (
                          <div className="text-[11px] text-success-emphasis tabular-nums whitespace-nowrap">
                            {showQty(item.dispensedQty, itemUnits(item))} of {showQty(item.prescribedQty, itemUnits(item))} given
                          </div>
                        )}
                        {(item.returnedQty ?? 0) > 0 && (
                          <div className="text-[11px] text-warning-emphasis tabular-nums whitespace-nowrap">
                            {showQty(item.returnedQty ?? 0, itemUnits(item))} returned
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* A refill with nothing to give can only be declined; one that
                  can be filled may still be turned down. */}
              <div className="mt-3 flex gap-2">
                {!nothingToGive(rx) && (
                  <button onClick={() => onLoadRxToBill(rx)} className={`${buttonClass.primary} flex-1`}>
                    <Zap className="w-4 h-4 stroke-[2.5]" /> Dispense at the counter
                  </button>
                )}
                {rx.reorderRequestId && (
                  <button
                    onClick={() => openDecline(rx)}
                    className={`${buttonClass.secondary} text-danger-emphasis ${nothingToGive(rx) ? 'flex-1' : ''}`}
                  >
                    <Ban className="w-4 h-4" /> Decline refill
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <Pagination
        page={paged.page}
        pageSize={paged.pageSize}
        total={paged.total}
        onPageChange={paged.setPage}
        onPageSizeChange={paged.setPageSize}
        pageSizeOptions={[10, 20, 50, 100]}
        noun="prescriptions"
        className="px-0 pb-0"
      />

      {declining && (
        <Modal
          title="Decline refill request"
          description={`${declining.patientName} · ${declining.doctorName}. The request closes and leaves the queue; the reason is kept on the patient record.`}
          icon={Ban}
          size="md"
          onClose={() => !isDeclining && setDeclining(null)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setDeclining(null)}
                disabled={isDeclining}
                className={buttonClass.secondary}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void submitDecline()}
                disabled={isDeclining}
                className={buttonClass.danger}
              >
                {isDeclining ? 'Declining…' : 'Decline request'}
              </button>
            </>
          }
        >
          <Field label="Reason" hint="For the patient record. Up to 500 characters.">
            <textarea
              rows={3}
              maxLength={500}
              autoFocus
              value={declineReason}
              onChange={(event) => setDeclineReason(event.target.value)}
              className={textareaClass}
            />
          </Field>
        </Modal>
      )}
    </div>
  );
}
