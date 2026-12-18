'use client';

import React, { useState } from 'react';
import { Check, Loader2, PackageCheck } from 'lucide-react';
import { useToast } from '@/lib/toast';
import type { PurchaseOrder } from '@/lib/pharmacyApi';
import { purchaseDocsApi } from '@/lib/api/purchaseApi';
import {
  buildReceivePayload,
  readNumber,
  receiveDraftLines,
  RATE_TOLERANCE_PERCENT,
  type ReceiveHeader,
  type ReceiveLineDraft,
  describeBatchWarnings,
} from '@/lib/purchaseDocs';
import { formatDate, money, showPackQty, todayIso, unitWord, type QtyUnits } from '@/lib/format';
import { formatExpiryTyping } from '@/lib/purchaseEntry';
import {
  Field,
  FormGrid,
  Modal,
  Notice,
  buttonClass,
  compactInputClass,
  inputClass,
  QtyUnit,
} from '@/components/ui/form';
import {
  ReceivingLocationSelect,
  hasReceivingChoice,
  receivingTarget,
  useReceivingLocations,
} from './purchaseParts';

const CELL = `${compactInputClass} px-2! tabular-nums`;

/**
 * Booking a delivery in against an order.
 *
 * One line per order line still pending, pre-filled with what is still to
 * come. The batch, its expiry and MRP are captured here because this is the
 * moment the pack is in someone's hand; a line set to 0 is not part of this
 * delivery and stays pending. The server checks the delivery before writing
 * anything (expired or short-dated stock, a rate above the order, the
 * supplier's drug licence) and refuses the whole receipt on a hard failure,
 * so nothing is half-received.
 */
export function ReceiveForm({
  order,
  onClose,
  onReceived,
}: {
  order: PurchaseOrder;
  onClose: () => void;
  onReceived: () => void;
}) {
  const toast = useToast();
  const locations = useReceivingLocations();
  // `warehouse:<id>` / `pharmacy:<id>`; split into the header's ids on change.
  const [receiveInto, setReceiveInto] = useState<string | null>(null);
  const receiveIntoValue = receiveInto ?? locations.defaultValue;
  const [lines, setLines] = useState<ReceiveLineDraft[]>(() => receiveDraftLines(order));
  const [header, setHeader] = useState<ReceiveHeader>({
    receivedDate: todayIso(),
    supplierInvoiceNo: '',
    supplierInvoiceDate: '',
    warehouseId: '',
    notes: '',
  });
  const [isSaving, setIsSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const patchHeader = (next: Partial<ReceiveHeader>) => {
    setProblem(null);
    setHeader((current) => ({ ...current, ...next }));
  };
  const patchLine = (itemId: string, next: Partial<ReceiveLineDraft>) => {
    setProblem(null);
    setLines((current) => current.map((line) => (line.itemId === itemId ? { ...line, ...next } : line)));
  };

  const receivingValue = lines.reduce(
    (sum, line) => sum + (readNumber(line.receivedQty) ?? 0) * (readNumber(line.unitPrice) ?? 0),
    0,
  );

  const save = async () => {
    const target = receivingTarget(receiveIntoValue);
    const built = buildReceivePayload(lines, {
      ...header,
      warehouseId: target.warehouseId ?? '',
      pharmacyId: target.pharmacyId ?? '',
    });
    if (built.error !== null) {
      setProblem(built.error);
      return;
    }
    setIsSaving(true);
    const saved = await toast.run(() => purchaseDocsApi.receivePurchaseOrder(order.id, built.payload), {
      success: (result) =>
        result.status === 'Received'
          ? `${order.code} fully received. The goods receipt is in the GRN register.`
          : `${order.code} part-received. What is still pending stays on the order.`,
      failure: 'The delivery was refused.',
    });
    setIsSaving(false);
    // The delivery is booked; this only says a batch's details moved.
    const changedBatches = describeBatchWarnings(saved);
    if (changedBatches) toast.error(changedBatches);
    if (saved) onReceived();
  };

  return (
    <Modal
      title={`Receive against ${order.code}`}
      description={`${order.supplierName} · order date ${formatDate(order.orderDate)}. Batch and expiry are required on every line received.`}
      icon={PackageCheck}
      tone="success"
      size="full"
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto text-[13px] text-muted-foreground tabular-nums">
            Receiving <span className="font-bold text-foreground">{money(receivingValue)}</span> before tax
          </span>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={isSaving || lines.length === 0}
            className={buttonClass.primary}
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Book the delivery in
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <FormGrid columns={hasReceivingChoice(locations) ? 4 : 3}>
          <Field label="Received on" required>
            <input
              type="date"
              value={header.receivedDate}
              max={todayIso()}
              onChange={(event) => patchHeader({ receivedDate: event.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Supplier invoice no." hint="Carried onto every batch, and how a bill is matched to this delivery.">
            <input
              value={header.supplierInvoiceNo}
              maxLength={120}
              onChange={(event) => patchHeader({ supplierInvoiceNo: event.target.value })}
              className={inputClass}
            />
          </Field>
          <Field label="Invoice date" hint="The supplier's date, which input GST is claimed against.">
            <input
              type="date"
              value={header.supplierInvoiceDate}
              max={header.receivedDate || undefined}
              onChange={(event) => patchHeader({ supplierInvoiceDate: event.target.value })}
              className={inputClass}
            />
          </Field>
          {hasReceivingChoice(locations) && (
            <Field label="Receive into">
              <ReceivingLocationSelect
                value={receiveIntoValue}
                onChange={setReceiveInto}
                locations={locations}
              />
            </Field>
          )}
        </FormGrid>

        {lines.length === 0 ? (
          <Notice tone="info">Nothing is pending on this order.</Notice>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-[13px]">
              <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="text-left px-3 py-2 font-medium">Item</th>
                  <th className="text-right px-3 py-2 font-medium">Ordered / received</th>
                  <th className="text-right px-3 py-2 font-medium w-32">Receive</th>
                  <th className="text-right px-3 py-2 font-medium w-28">Free</th>
                  <th className="text-right px-3 py-2 font-medium w-24">Rate</th>
                  <th className="text-left px-3 py-2 font-medium w-32">Batch</th>
                  <th className="text-left px-3 py-2 font-medium w-24">Expiry</th>
                  <th className="text-right px-3 py-2 font-medium w-24 whitespace-nowrap">MRP / pack</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => {
                  const rate = readNumber(line.unitPrice);
                  const rateMoved =
                    rate !== null &&
                    line.orderedRate > 0 &&
                    Math.abs((rate - line.orderedRate) / line.orderedRate) * 100 > RATE_TOLERANCE_PERCENT;
                  const item = order.items.find((entry) => entry.id === line.itemId);
                  const units: QtyUnits = {
                    unitsPerPack: item?.unitsPerPurchaseUnit,
                    packLabel: line.unitLabel,
                    unitLabel: item?.salesUnitLabel,
                  };
                  return (
                    <tr key={line.itemId} className="border-t border-border align-middle">
                      <td className="px-3 py-2">
                        <div className="font-medium text-foreground">{line.medicineName}</div>
                        <div className="text-[11px] text-muted-foreground tabular-nums">
                          {showPackQty(line.pending, units)} pending ·{' '}
                          {line.orderedRate > 0 ? (
                            <>
                              ordered at {money(line.orderedRate)}
                              {line.unitLabel ? ` / ${unitWord(line.unitLabel, 1)}` : ''}
                            </>
                          ) : (
                            'rate on the bill'
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-muted-foreground whitespace-nowrap">
                        {showPackQty(line.orderedQty, units)} / {showPackQty(line.alreadyReceived, units)}
                      </td>
                      <td className="px-3 py-1.5">
                        <QtyUnit unit={line.unitLabel} qty={line.receivedQty}>
                            <input
                            inputMode="numeric"
                            value={line.receivedQty}
                            onChange={(event) => patchLine(line.itemId, { receivedQty: event.target.value })}
                            aria-label={`Quantity of ${line.medicineName} received`}
                            className={`${CELL} text-right`}
                          />
                        </QtyUnit>
                      </td>
                      <td className="px-3 py-1.5">
                        <QtyUnit unit={line.unitLabel} qty={line.freeQty}>
                            <input
                            inputMode="numeric"
                            value={line.freeQty}
                            placeholder="0"
                            onChange={(event) => patchLine(line.itemId, { freeQty: event.target.value })}
                            aria-label={`Free quantity of ${line.medicineName}`}
                            className={`${CELL} text-right`}
                          />
                        </QtyUnit>
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          inputMode="decimal"
                          value={line.unitPrice}
                          onChange={(event) => patchLine(line.itemId, { unitPrice: event.target.value })}
                          aria-label={`Invoice rate of ${line.medicineName}`}
                          className={`${CELL} text-right ${rateMoved ? 'border-warning!' : ''}`}
                        />
                        {rateMoved && (
                          <span className="block mt-0.5 text-[10px] text-warning-emphasis text-right">
                            differs from order
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          value={line.batchNo}
                          maxLength={120}
                          onChange={(event) => patchLine(line.itemId, { batchNo: event.target.value })}
                          aria-label={`Batch of ${line.medicineName}`}
                          className={CELL}
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          value={line.expiryText}
                          placeholder="MM/YY"
                          onChange={(event) =>
                            patchLine(line.itemId, { expiryText: formatExpiryTyping(event.target.value, line.expiryText) })
                          }
                          aria-label={`Expiry of ${line.medicineName}`}
                          className={CELL}
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          inputMode="decimal"
                          value={line.mrp}
                          onChange={(event) => patchLine(line.itemId, { mrp: event.target.value })}
                          placeholder="As printed"
                          aria-label={`MRP of ${line.medicineName}, per ${line.unitLabel || 'pack'}`}
                          className={`${CELL} text-right`}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <Field label="Notes">
          <input
            value={header.notes}
            maxLength={3000}
            onChange={(event) => patchHeader({ notes: event.target.value })}
            placeholder="Anything the next person should know about this delivery"
            className={inputClass}
          />
        </Field>

        <Notice tone="muted">
          Warnings the server raises but does not refuse on — a short-dated batch, a rate above the order —
          are written onto the goods receipt, where the GRN register shows them.
        </Notice>

        {problem && <Notice tone="danger">{problem}</Notice>}
      </div>
    </Modal>
  );
}
