'use client';

import React, { useState } from 'react';
import { Check, ClipboardList, Loader2, Pill, Search, Trash2, X } from 'lucide-react';
import { useToast } from '@/lib/toast';
import { useRBAC } from '@/lib/rbacStore';
import { inventoryApi, type Medicine } from '@/lib/pharmacyApi';
import { purchaseIndentApi, type PurchaseIndentDetail } from '@/lib/api/purchaseIndentApi';
import {
  buildIndentPayload,
  draftFromIndent,
  type IndentDraft,
  type IndentDraftLine,
} from '@/lib/purchaseIndent';
import { useTypeahead } from '@/lib/useTypeahead';
import { count, showQty } from '@/lib/format';
import {
  Field,
  FormGrid,
  Modal,
  Notice,
  buttonClass,
  compactInputClass,
  inputClass,
  textareaClass,
  QtyUnit,
} from '@/components/ui/form';
import { SupplierSelect, type SupplierOption } from '../purchase/orders/purchaseParts';

const CELL = `${compactInputClass} px-2! tabular-nums text-right`;

/**
 * A purchase indent, new or being changed: the items needed and how many, by
 * when, and — for a new one — which suppliers to ask. No rates here; the
 * suppliers supply those.
 *
 * Quantities are in purchase units (strips, boxes), as on a purchase order.
 */
export function IndentForm({
  indent,
  initialLines,
  source,
  suppliers,
  onClose,
  onSaved,
}: {
  indent: PurchaseIndentDetail | null;
  initialLines?: IndentDraftLine[];
  source: 'Manual' | 'Reorder';
  suppliers: SupplierOption[];
  onClose: () => void;
  onSaved: (saved: PurchaseIndentDetail) => void;
}) {
  const toast = useToast();
  const { activePharmacyId } = useRBAC();
  const [draft, setDraft] = useState<IndentDraft>(() =>
    indent
      ? draftFromIndent(indent)
      : { requiredBy: '', notes: '', supplierIds: [], lines: initialLines ?? [] },
  );
  const [term, setTerm] = useState('');
  const [pickSupplier, setPickSupplier] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const { results, isSearching } = useTypeahead<Medicine>(term, async (value) => {
    const page = await inventoryApi.searchMedicines(value, {
      limit: 10,
      ...(activePharmacyId ? { pharmacyId: activePharmacyId } : {}),
    });
    return page.data;
  });

  const patch = (next: Partial<IndentDraft>) => {
    setProblem(null);
    setDraft((current) => ({ ...current, ...next }));
  };

  const patchLine = (key: string, next: Partial<IndentDraftLine>) => {
    setProblem(null);
    setDraft((current) => ({
      ...current,
      lines: current.lines.map((line) => (line.key === key ? { ...line, ...next } : line)),
    }));
  };

  // Picking an item already listed adds one more rather than a second line.
  const addMedicine = (medicine: Medicine) => {
    setTerm('');
    setProblem(null);
    setDraft((current) => {
      const existing = current.lines.find((line) => line.medicineId === medicine.id);
      if (existing) {
        return {
          ...current,
          lines: current.lines.map((line) =>
            line.key === existing.key ? { ...line, qty: String((Number(line.qty) || 0) + 1) } : line,
          ),
        };
      }
      return {
        ...current,
        lines: [
          ...current.lines,
          {
            key: `${medicine.id}-${Date.now()}`,
            medicineId: medicine.id,
            medicineName: medicine.name,
            unitLabel: medicine.purchaseUnitLabel ?? '',
            qty: '1',
            notes: '',
          },
        ],
      };
    });
  };

  const addSupplier = (supplierId: string) => {
    setPickSupplier('');
    if (!supplierId || draft.supplierIds.includes(supplierId)) return;
    patch({ supplierIds: [...draft.supplierIds, supplierId] });
  };

  const save = async () => {
    const built = buildIndentPayload(draft, source);
    if (built.error !== null) {
      setProblem(built.error);
      return;
    }
    setIsSaving(true);
    const saved = await toast.run(
      () =>
        indent
          ? purchaseIndentApi.updateIndent(indent.id, {
              items: built.payload.items,
              requiredBy: built.payload.requiredBy,
              notes: built.payload.notes,
            })
          : purchaseIndentApi.createIndent(built.payload),
      {
        success: (result) => (indent ? `${result.code} saved.` : `${result.code} raised.`),
        failure: 'The indent was not saved.',
      },
    );
    setIsSaving(false);
    if (saved) onSaved(saved);
  };

  const supplierName = (id: string) => suppliers.find((option) => option.id === id)?.name ?? 'Supplier';
  const remainingSuppliers = suppliers.filter((option) => !draft.supplierIds.includes(option.id));

  return (
    <Modal
      title={indent ? `Edit ${indent.code}` : 'New purchase indent'}
      description={
        indent
          ? 'Changing the lines replaces them. Suppliers already sent the request should be sent it again.'
          : 'List what is needed. The suppliers you pick are asked for their rates; nothing is ordered yet.'
      }
      icon={ClipboardList}
      size="xl"
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto text-[13px] text-muted-foreground tabular-nums">
            {count(draft.lines.length)} item{draft.lines.length === 1 ? '' : 's'}
            {!indent && ` · ${count(draft.supplierIds.length)} supplier${draft.supplierIds.length === 1 ? '' : 's'}`}
          </span>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            {indent ? 'Save changes' : 'Raise indent'}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <FormGrid columns={3}>
          <Field label="Required by" hint="When the stock is needed. Printed on the request.">
            <input
              type="date"
              value={draft.requiredBy}
              onChange={(event) => patch({ requiredBy: event.target.value })}
              className={inputClass}
            />
          </Field>
          {!indent && (
            <Field label="Ask these suppliers" span={2} hint="Optional now; suppliers can be added from the indent later.">
              <SupplierSelect
                value={pickSupplier}
                onChange={addSupplier}
                options={remainingSuppliers}
                placeholder={remainingSuppliers.length ? 'Add a supplier…' : 'No more suppliers'}
                aria-label="Add a supplier to ask"
              />
              {draft.supplierIds.length > 0 && (
                <span className="mt-2 flex flex-wrap gap-1.5">
                  {draft.supplierIds.map((id) => (
                    <span
                      key={id}
                      className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-foreground"
                    >
                      {supplierName(id)}
                      <button
                        type="button"
                        onClick={() => patch({ supplierIds: draft.supplierIds.filter((value) => value !== id) })}
                        aria-label={`Do not ask ${supplierName(id)}`}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </span>
              )}
            </Field>
          )}
        </FormGrid>

        <div className="space-y-2">
          <div className="relative">
            <Search className="pointer-events-none w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && results[0]) {
                  event.preventDefault();
                  addMedicine(results[0]);
                }
              }}
              placeholder="Add an item: type two letters of its name or code…"
              aria-label="Add an item to the indent"
              className={`${inputClass} pl-10 pr-10`}
            />
            {isSearching && (
              <Loader2 className="w-4 h-4 animate-spin text-primary-emphasis absolute right-3.5 top-1/2 -translate-y-1/2" />
            )}
          </div>
          {results.length > 0 && (
            <ul className="max-h-56 overflow-y-auto divide-y divide-border rounded-lg border border-border text-[13px]">
              {results.map((medicine) => (
                <li key={medicine.id}>
                  <button
                    type="button"
                    onClick={() => addMedicine(medicine)}
                    className="w-full text-left px-3 py-2 hover:bg-muted flex items-center justify-between gap-3"
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold text-foreground truncate">{medicine.name}</span>
                      <span className="block text-xs text-muted-foreground truncate">
                        {medicine.code} • {medicine.manufacturer} • {medicine.packSize}
                      </span>
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                      {showQty(medicine.stockQty, {
                        unitsPerPack: medicine.unitsPerPurchaseUnit,
                        packLabel: medicine.purchaseUnitLabel,
                        unitLabel: medicine.salesUnitLabel,
                      })}{' '}
                      in stock
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Item</th>
                <th className="text-right px-3 py-2 font-medium w-36">Qty needed</th>
                <th className="text-left px-3 py-2 font-medium">Note for the supplier</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {draft.lines.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-3 py-10 text-center text-muted-foreground">
                    <Pill className="w-5 h-5 mx-auto mb-2 opacity-60" />
                    No items yet. Search above to add one.
                  </td>
                </tr>
              ) : (
                draft.lines.map((line) => (
                  <tr key={line.key} className="border-t border-border">
                    <td className="px-3 py-1.5 font-medium text-foreground">{line.medicineName}</td>
                    <td className="px-3 py-1.5">
                      <QtyUnit unit={line.unitLabel} qty={line.qty}>
                          <input
                          inputMode="numeric"
                          value={line.qty}
                          onChange={(event) => patchLine(line.key, { qty: event.target.value })}
                          aria-label={`Quantity of ${line.medicineName}`}
                          className={CELL}
                        />
                      </QtyUnit>
                    </td>
                    <td className="px-3 py-1.5">
                      <input
                        value={line.notes}
                        maxLength={255}
                        onChange={(event) => patchLine(line.key, { notes: event.target.value })}
                        placeholder="e.g. 6 months expiry or more"
                        aria-label={`Note on ${line.medicineName}`}
                        className={compactInputClass}
                      />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((current) => ({
                            ...current,
                            lines: current.lines.filter((candidate) => candidate.key !== line.key),
                          }))
                        }
                        aria-label={`Remove ${line.medicineName}`}
                        className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <Field label="Notes for the suppliers">
          <textarea
            value={draft.notes}
            onChange={(event) => patch({ notes: event.target.value })}
            maxLength={3000}
            placeholder="Printed on the request, e.g. delivery address or terms"
            className={textareaClass}
          />
        </Field>

        {problem && <Notice tone="danger">{problem}</Notice>}
      </div>
    </Modal>
  );
}
