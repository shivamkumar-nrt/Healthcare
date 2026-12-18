'use client';

import React, { useState } from 'react';
import { Package } from 'lucide-react';
import { purchaseDocsApi } from '@/lib/api/purchaseApi';
import { Field, FormGrid, FormSection } from '@/components/ui/form';
import { ImportColumns, ImportUploader, type ImportColumn } from '@/components/FileImport';
import {
  ReceivingLocationSelect,
  hasReceivingChoice,
  receivingTarget,
  useReceivingLocations,
} from '@/app/(app)/purchase/orders/purchaseParts';

/** A billing system's stock register, as `pharmacy.stock-register-import.ts` reads it. */
const ITEM_COLUMNS: ReadonlyArray<ImportColumn> = [
  ['Product name', 'item name', true],
  ['Pack size', '1*15, PCK-45, 100ML', true],
  ['Unit', 'STRI/TAB/CAP = strip, PCS/UNIT = whole', true],
  ['Current stock', '12.3 = 12 strips + 3 loose', true],
  ['MRP', 'per pack', true],
  ['Purchase price', 'per pack, before GST', true],
  ['Batch', '', true],
  ['EXP', 'runs to month end', true],
  ['Sales price', 'not used — items sell at MRP', false],
  ['HSN / GST rate', '', false],
  ['Company', 'manufacturer', false],
  ['Supplier / Inv.No', 'matched to the directory by name', false],
];

/**
 * Items & opening stock from the old billing software, for the day a clinic
 * moves across (`POST medicines/import`, `tenant:pharmacy.inventory:stock`).
 * The Import tab of Products / Medicines; the caller checks the permission.
 */
export function ItemsImport({ onImported }: { onImported?: () => void }) {
  const locations = useReceivingLocations();
  const [receiveInto, setReceiveInto] = useState<string | null>(null);
  const receiveIntoValue = receiveInto ?? locations.defaultValue;

  return (
    <FormSection
      icon={Package}
      title="Items & opening stock"
      hint="A stock register from your old billing software — one batch per line. Strips become tablets and pack prices become per-tablet prices; each product's first line adds the item, later lines add their batch. Re-running the file sets every batch back to the file's quantity, so nothing is counted twice."
    >
      <div className="space-y-5">
        {hasReceivingChoice(locations) && (
          <FormGrid columns={2}>
            <Field label="Opening stock into">
              <ReceivingLocationSelect value={receiveIntoValue} onChange={setReceiveInto} locations={locations} />
            </Field>
          </FormGrid>
        )}
        <ImportColumns columns={ITEM_COLUMNS} />
        <ImportUploader
          noun="items"
          upload={async (file) => {
            const result = await purchaseDocsApi.importItems(file, receivingTarget(receiveIntoValue));
            onImported?.();
            return result;
          }}
        />
      </div>
    </FormSection>
  );
}
