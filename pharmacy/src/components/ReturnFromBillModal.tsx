'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { Loader2, RotateCcw } from 'lucide-react';
import { inventoryApi, type Medicine, type MedicineBatch } from '@/lib/pharmacyApi';
import { purchaseDocsApi, type GoodsReceiptDetail, type GoodsReceiptLine } from '@/lib/api/purchaseApi';
import { formatDate, money, showPackQty, showQty, type QtyUnits } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { Modal, Notice, QtyUnit, buttonClass, compactInputClass } from '@/components/ui/form';

/** One line picked off the bill, ready to become a return line. */
export interface ReturnPick {
  medicine: Medicine;
  batch: MedicineBatch;
  /** Every batch of the item with stock, so the line can still switch batch. */
  choices: MedicineBatch[];
  /** Loose units, as the return grid counts them. */
  qty: number;
  /** The rate to return at; the batch's purchase price when left out. */
  unitPrice?: number;
}

interface Row {
  line: GoodsReceiptLine;
  medicine: Medicine | null;
  batch: MedicineBatch | null;
  choices: MedicineBatch[];
  /** Loose units that came on this bill, scheme goods included. */
  receivedUnits: number;
}

/**
 * Which of a bill's items go back.
 *
 * Opened by picking the original bill on a purchase return: lists what came on
 * that delivery, batch by batch, with what is still on the shelf now. A ticked
 * line comes back at most what is on hand, starting at what was received.
 */
export function ReturnFromBillModal({
  receiptId,
  pharmacyId,
  existingBatchIds,
  onClose,
  onPick,
}: {
  receiptId: string;
  pharmacyId?: string | null;
  /** Batches already on the return, which are not offered again. */
  existingBatchIds: ReadonlySet<string>;
  onClose: () => void;
  onPick: (picks: ReturnPick[]) => void;
}) {
  const [receipt, setReceipt] = useState<GoodsReceiptDetail | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Record<string, number>>({});

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const detail = await purchaseDocsApi.getGoodsReceipt(receiptId);
      const lines = (detail.items ?? []).filter((line) => line.batchId);
      const medicineIds = [...new Set(lines.map((line) => line.medicineId))];
      const loaded = await Promise.all(
        medicineIds.map(async (id) => {
          const [medicine, batches] = await Promise.all([
            inventoryApi.getMedicine(id).catch(() => null),
            inventoryApi.listBatches(id, pharmacyId ? { pharmacyId } : {}),
          ]);
          return [id, { medicine, batches }] as const;
        }),
      );
      const byMedicine = new Map(loaded);
      setReceipt(detail);
      setRows(
        lines.map((line) => {
          const found = byMedicine.get(line.medicineId);
          const perPack = Math.max(1, Math.trunc(Number(line.unitsPerPurchaseUnit)) || 1);
          const choices = (found?.batches ?? []).filter((batch) => Number(batch.availableQty) > 0);
          return {
            line,
            medicine: found?.medicine ?? null,
            batch: (found?.batches ?? []).find((batch) => batch.id === line.batchId) ?? null,
            choices,
            receivedUnits: (Number(line.chargedQty) + Number(line.freeQty ?? 0)) * perPack,
          };
        }),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The bill could not be opened.');
    } finally {
      setIsLoading(false);
    }
  }, [receiptId, pharmacyId]);
  useLoadEffect(load, [load]);

  const onHand = (row: Row) => Number(row.batch?.availableQty ?? 0);
  const returnable = (row: Row) =>
    Boolean(row.medicine && row.batch) && onHand(row) > 0 && !existingBatchIds.has(row.line.batchId as string);
  const defaultQty = (row: Row) => Math.max(1, Math.min(row.receivedUnits, onHand(row)));

  const toggle = (row: Row) =>
    setPicked((current) => {
      const next = { ...current };
      if (row.line.id in next) delete next[row.line.id];
      else next[row.line.id] = defaultQty(row);
      return next;
    });

  const chosen = useMemo(() => rows.filter((row) => row.line.id in picked), [rows, picked]);

  const confirm = () => {
    onPick(
      chosen.map((row) => ({
        medicine: row.medicine as Medicine,
        batch: row.batch as MedicineBatch,
        choices: row.choices.length ? row.choices : [row.batch as MedicineBatch],
        qty: picked[row.line.id],
      })),
    );
  };

  const title = receipt
    ? `Return from bill ${receipt.supplierInvoiceNo?.trim() || receipt.code}`
    : 'Return from bill';

  return (
    <Modal
      title={title}
      description={
        receipt
          ? `${receipt.code} · received ${formatDate(receipt.receiptDate)}. Tick what goes back to the supplier.`
          : 'Loading what came on this bill…'
      }
      icon={RotateCcw}
      tone="danger"
      size="xl"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={confirm} disabled={chosen.length === 0} className={buttonClass.primary}>
            Add {chosen.length || ''} item{chosen.length === 1 ? '' : 's'} to the return
          </button>
        </>
      }
    >
      {isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-8 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" /> Opening the bill…
        </div>
      ) : error ? (
        <Notice tone="danger">{error}</Notice>
      ) : rows.length === 0 ? (
        <Notice tone="info">No batch-wise lines on this bill to return.</Notice>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="w-8 px-3 py-2" />
                <th className="text-left px-3 py-2 font-medium">Item</th>
                <th className="text-left px-3 py-2 font-medium">Batch</th>
                <th className="text-right px-3 py-2 font-medium">Received</th>
                <th className="text-right px-3 py-2 font-medium">On hand now</th>
                <th className="text-center px-3 py-2 font-medium">Return qty</th>
                <th className="text-right px-3 py-2 font-medium">Rate / pack</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const unitsPerPack = Math.max(1, Math.trunc(Number(row.line.unitsPerPurchaseUnit)) || 1);
                const packLabel = row.line.purchaseUnitLabel ?? row.medicine?.purchaseUnitLabel ?? '';
                const unitLabel = row.medicine?.salesUnitLabel || row.batch?.salesUnitLabel || '';
                const units: QtyUnits = { unitsPerPack, packLabel, unitLabel };
                const can = returnable(row);
                const isPicked = row.line.id in picked;
                const why = !row.batch
                  ? 'Batch no longer on file'
                  : existingBatchIds.has(row.line.batchId as string)
                    ? 'Already on this return'
                    : onHand(row) <= 0
                      ? 'Nothing left on hand'
                      : null;
                return (
                  <tr key={row.line.id} className={`border-t border-border align-middle ${can ? '' : 'opacity-60'}`}>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={isPicked}
                        disabled={!can}
                        onChange={() => toggle(row)}
                        aria-label={`Return ${row.line.medicineName}`}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-foreground">{row.line.medicineName}</div>
                      {why && <div className="text-[11px] text-warning-emphasis">{why}</div>}
                    </td>
                    <td className="px-3 py-2 tabular-nums">
                      <div className="font-semibold text-primary-emphasis">{row.line.batchNo ?? '—'}</div>
                      <div className="text-[11px] text-muted-foreground">exp {formatDate(row.line.expiryDate)}</div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      {showPackQty(Number(row.line.chargedQty) + Number(row.line.freeQty ?? 0), units)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      {showQty(onHand(row), units)}
                    </td>
                    <td className="px-3 py-2 text-center">
                      {isPicked ? (
                        <>
                          <QtyUnit unit={unitLabel} qty={picked[row.line.id]}>
                            <input
                              type="number"
                              min={1}
                              max={onHand(row)}
                              value={picked[row.line.id]}
                              onChange={(event) =>
                                setPicked((current) => ({
                                  ...current,
                                  [row.line.id]: Math.max(
                                    1,
                                    Math.min(onHand(row), Math.trunc(Number(event.target.value)) || 1),
                                  ),
                                }))
                              }
                              aria-label={`Return quantity for ${row.line.medicineName}`}
                              className={`${compactInputClass} w-20 text-center tabular-nums font-semibold`}
                            />
                          </QtyUnit>
                          {unitsPerPack > 1 && packLabel && picked[row.line.id] >= unitsPerPack && (
                            <div className="text-[11px] mt-0.5 text-muted-foreground whitespace-nowrap">
                              = {showQty(picked[row.line.id], units, 'both')}
                            </div>
                          )}
                        </>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
                      {money(Number(row.line.unitPrice))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
