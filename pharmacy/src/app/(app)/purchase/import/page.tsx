'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { FileUp, Receipt, Truck, Users } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { purchaseDocsApi } from '@/lib/api/purchaseApi';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { Field, FormGrid, FormSection, buttonClass } from '@/components/ui/form';
import { ImportColumns as Columns, ImportUploader as Uploader } from '@/components/FileImport';
import {
  PageHeader,
  ReceivingLocationSelect,
  SupplierSelect,
  hasReceivingChoice,
  receivingTarget,
  useReceivingLocations,
  useSupplierOptions,
} from '../orders/purchaseParts';

/**
 * The columns each importer recognises, from the alias lists in
 * `backend/src/modules-tenant/pharmacy/pharmacy.importers.ts`. Headers are
 * matched loosely (case and punctuation ignored), so an export from Marg or
 * eVitalRx loads without renaming its columns.
 */
const INVOICE_COLUMNS = [
  ['Item name', 'item, product, medicine', true],
  ['Batch', 'batch no, b.no', true],
  ['Expiry', 'exp, exp date', true],
  ['Quantity', 'qty, billed qty — 0 on a free-goods-only line', true],
  ['Invoice no.', 'bill no — one receipt per invoice number', false],
  ['Invoice date', 'bill date — written on the GRN', false],
  ['Supplier GSTIN', 'party GSTIN — checked against the supplier', false],
  ['Rate', 'PTR per pack, before Dis % and Sch %', false],
  ['Free', 'scheme qty, bonus', false],
  ['Dis %', 'disc, discount — trade discount', false],
  ['Sch %', 'scm, scheme — scheme discount', false],
  ['MRP', 'per pack, as printed', false],
] as const;

const SUPPLIER_COLUMNS = [
  ['Name', 'supplier, party, vendor', true],
  ['GSTIN', 'matched first, so a re-run updates', false],
  ['Phone / email / address', '', false],
  ['Drug licence', 'DL 20, 20B, 21, 21B, valid upto', false],
  ['Credit days / limit', 'payment terms, discount %', false],
] as const;

const BILL_COLUMNS = [
  ['Supplier', 'name or supplier code, as in the directory', true],
  ['Bill no.', 'invoice no — an existing number is skipped', true],
  ['Bill date', 'invoice date', true],
  ['Amount', 'bill amount, net amount, total', true],
  ['Due date', '', false],
  ['Paid', 'what is already paid on it', false],
] as const;

/**
 * Purchase import: distributor files instead of keying them.
 *
 *  - A distributor's invoice file becomes stock received, one numbered goods
 *    receipt (GRN) per invoice number, with batch and expiry read from the
 *    file rather than retyped (`POST goods-receipts/import`; the GRN codes
 *    come back in `receipts`). The supplier is the one chosen, or found by
 *    the file's GSTIN; a GSTIN that disagrees, or an invoice already
 *    received, is refused row by row.
 *  - The supplier master and the opening supplier bills, for the day a clinic
 *    moves across (`POST suppliers/import`, `POST supplier-bills/import`).
 *
 * All three take a CSV, XLSX or XLS as multipart and are
 * `tenant:pharmacy.inventory:purchase` (pharmacy.controller.ts) —
 * CAN_EDIT_PURCHASE_PTR. A row the server cannot read fails alone and comes
 * back with its spreadsheet line, so the file can be fixed and re-run.
 */
export default function PurchaseImportPage() {
  const { currentUser, hasAccess } = useRBAC();
  const canPurchase = hasAccess('CAN_EDIT_PURCHASE_PTR');
  const suppliers = useSupplierOptions(canPurchase);
  const locations = useReceivingLocations();
  const [supplierId, setSupplierId] = useState('');
  const [receiveInto, setReceiveInto] = useState<string | null>(null);
  const receiveIntoValue = receiveInto ?? locations.defaultValue;

  if (!canPurchase) {
    return (
      <PermissionNote>
        {permissionHelp('import purchase files', currentUser?.role, ['tenant:pharmacy.inventory:purchase'])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={FileUp}
        title="Purchase import"
        subtitle="Load a distributor's invoice file, a supplier list or opening supplier bills from CSV or Excel. Items and opening stock are imported from Products / Medicines."
        actions={
          <Link href="/purchase" className={buttonClass.secondary}>
            Key a receipt by hand instead
          </Link>
        }
      />

      <FormSection
        icon={Truck}
        title="Distributor invoice → stock received"
        hint="Each invoice number becomes one goods receipt (GRN) in the register. An item the catalogue does not know stops its own row, not the delivery — add it and re-run the file; an invoice already received is skipped."
      >
        <div className="space-y-5">
          <FormGrid columns={hasReceivingChoice(locations) ? 2 : 1}>
            <Field
              label="Supplier"
              hint="Every delivery is booked to this supplier; a row whose GSTIN is another supplier's is refused. Left empty, each row's supplier is found by its GSTIN."
            >
              <SupplierSelect value={supplierId} onChange={setSupplierId} options={suppliers} />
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
          <Columns columns={INVOICE_COLUMNS} />
          <Uploader
            noun="deliveries booked in"
            upload={(file) =>
              purchaseDocsApi.importGoodsReceipts(file, {
                supplierId: supplierId || undefined,
                ...receivingTarget(receiveIntoValue),
              })
            }
          />
        </div>
      </FormSection>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <FormSection
          icon={Users}
          title="Supplier master"
          hint="Matched on GSTIN first, then name: re-running the same file updates rather than duplicating."
        >
          <div className="space-y-5">
            <Columns columns={SUPPLIER_COLUMNS} />
            <Uploader noun="suppliers" upload={(file) => purchaseDocsApi.importSuppliers(file)} />
          </div>
        </FormSection>

        <FormSection
          icon={Receipt}
          title="Opening supplier bills"
          hint="What is owed to each distributor on the day the clinic switches. Part-paid bills carry their payment."
        >
          <div className="space-y-5">
            <Columns columns={BILL_COLUMNS} />
            <Uploader noun="bills" upload={(file) => purchaseDocsApi.importSupplierBills(file)} />
          </div>
        </FormSection>
      </div>
    </div>
  );
}
