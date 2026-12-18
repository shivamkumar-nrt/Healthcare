'use client';

import React, { useState } from 'react';
import { CornerDownLeft, Package } from 'lucide-react';
import { countOf, showQty, unitWord, type QtyUnits } from '@/lib/format';
import { lineUnitsPerPack, packStep, qtyFromParts, splitQty, type BilledItem } from '@/lib/posTypes';
import { buttonClass, inputClass, labelTextClass, Modal, Notice, QtyUnit } from './ui/form';

/**
 * The quantity of one cart line, typed the way the counter counts it: whole
 * strips and loose tablets ("2 strips + 5"), or plain units for an item sold
 * as bought. An item that leaves only in whole packs asks for packs alone.
 *
 * Opens on the strips box with the line's quantity in it, selected, so typing
 * replaces it; Enter saves, Esc leaves the line as it was.
 */
export default function PosLineQtyModal({
  line,
  ceiling,
  onClose,
  onSave,
}: {
  line: BilledItem;
  /** The most this line may bill (the batch's stock, unless negative stock is allowed). */
  ceiling: number;
  onClose: () => void;
  onSave: (qty: number) => void;
}) {
  const { batch } = line;
  const perPack = lineUnitsPerPack(batch);
  const packsOnly = packStep(batch) > 1;
  const inPacks = perPack > 1;
  const start = splitQty(line.quantity, perPack);
  const [packs, setPacks] = useState(inPacks ? String(start.packs || '') : '');
  const [loose, setLoose] = useState(inPacks ? String(start.loose || '') : String(line.quantity));
  const [problem, setProblem] = useState<string | null>(null);

  const packLabel = batch.packLabel ?? 'pack';
  const units: QtyUnits = { unitsPerPack: perPack, packLabel, unitLabel: batch.salesUnitLabel };
  const total = inPacks ? qtyFromParts(packs, packsOnly ? 0 : loose, perPack) : qtyFromParts(0, loose, 1);

  const save = () => {
    if (total < 1) {
      setProblem('Enter a quantity of at least 1.');
      return;
    }
    if (total > ceiling) {
      setProblem(
        `Only ${showQty(batch.stockQuantity, units)} left in batch ${batch.batchNumber}.`,
      );
      return;
    }
    onSave(total);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      save();
    }
  };

  const select = (event: React.FocusEvent<HTMLInputElement>) => event.target.select();

  return (
    <Modal
      title={batch.medicineName}
      description={`Batch ${batch.batchNumber} · Exp ${batch.expiryDate} · ${showQty(batch.stockQuantity, units)} here${inPacks ? ` · 1 ${unitWord(packLabel, 1)} = ${countOf(perPack, batch.salesUnitLabel)}` : ''}`}
      icon={Package}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={save} className={buttonClass.primary}>
            <CornerDownLeft className="w-4 h-4" /> Set quantity
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className={labelTextClass}>Quantity</div>
        <div className="flex items-center gap-2">
          {inPacks && (
            <QtyUnit unit={packLabel} qty={packs}>
              <input
                autoFocus
                type="number"
                min={0}
                step={1}
                value={packs}
                placeholder="0"
                onChange={(event) => {
                  setPacks(event.target.value);
                  setProblem(null);
                }}
                onFocus={select}
                onKeyDown={onKeyDown}
                aria-label={`Whole ${unitWord(packLabel, 2)}`}
                className={`${inputClass} text-center text-lg font-semibold tabular-nums`}
              />
            </QtyUnit>
          )}
          {inPacks && !packsOnly && <span className="text-muted-foreground">+</span>}
          {!packsOnly && (
            <QtyUnit unit={batch.salesUnitLabel} qty={loose}>
              <input
                autoFocus={!inPacks}
                type="number"
                min={0}
                step={1}
                value={loose}
                placeholder="0"
                onChange={(event) => {
                  setLoose(event.target.value);
                  setProblem(null);
                }}
                onFocus={select}
                onKeyDown={onKeyDown}
                aria-label={inPacks ? `Loose ${unitWord(batch.salesUnitLabel, 2)}` : 'Quantity'}
                className={`${inputClass} text-center text-lg font-semibold tabular-nums`}
              />
            </QtyUnit>
          )}
        </div>
        <p className="text-[13px] text-muted-foreground tabular-nums">
          Bills{' '}
          <strong className="text-foreground">{showQty(total, units, 'loose')}</strong>
          {packsOnly && ` — sold in whole ${unitWord(packLabel, 2)} only`}
        </p>
        {problem && <Notice tone="danger">{problem}</Notice>}
      </div>
    </Modal>
  );
}
