'use client';

import React, { useRef, useState } from 'react';
import { Loader2, Search, Truck } from 'lucide-react';
import { useToast } from '@/lib/toast';
import { GstinRegistration, purchaseApi, Supplier } from '@/lib/pharmacyApi';

/** A GSTIN's shape: state code, PAN, entity number, Z, check character. */
const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
import { Field, FormGrid, Modal, Notice, SelectBox, buttonClass, inputClass, textareaClass } from '@/components/ui/form';
import { creditFieldText, readCreditField } from '@/lib/supplierCredit';
import { contactErrorsFromServer, emailError, phoneDigits, phoneError } from '@/lib/contactFields';

/**
 * Add or edit a supplier. Shared by the Suppliers directory and the purchase
 * entry's "+ Add supplier", so a distributor met for the first time on a bill
 * is added with the same checks as from the directory.
 */
export default function SupplierModal({
  supplier,
  onClose,
  onSaved,
}: {
  supplier: Supplier | null;
  onClose: () => void;
  onSaved: (saved: Supplier) => void;
}) {
  const toast = useToast();
  const [isSaving, setIsSaving] = useState(false);
  const [form, setForm] = useState({
    name: supplier?.name ?? '',
    contactPerson: supplier?.contactPerson ?? '',
    phone: supplier?.phone ?? '',
    email: supplier?.email ?? '',
    address: supplier?.address ?? '',
    gstin: supplier?.gstin ?? '',
    drugLicense: supplier?.drugLicense ?? '',
    paymentTerms: supplier?.paymentTerms ?? '',
    creditDays: creditFieldText(supplier?.creditDays),
    creditLimit: creditFieldText(supplier?.creditLimit),
    status: supplier?.status ?? 'Active',
  });
  const [problem, setProblem] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ phone?: string; email?: string }>({});

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  // The GSTIN lookup: what the GST network says about the typed GSTIN.
  const [lookup, setLookup] = useState<{
    isLoading: boolean;
    found: GstinRegistration | null;
    error: string | null;
  }>({ isLoading: false, found: null, error: null });
  // Only the latest lookup may fill the form; an answer for a GSTIN since
  // retyped is dropped.
  const lookupFor = useRef('');

  const runLookup = async (gstin: string) => {
    lookupFor.current = gstin;
    setLookup({ isLoading: true, found: null, error: null });
    try {
      const found = await purchaseApi.lookupSupplierGstin(gstin);
      if (lookupFor.current !== gstin) return;
      setLookup({ isLoading: false, found, error: null });
      // The registration's names and address replace what was typed; the
      // trade name is what the bill and the counter know them by.
      setForm((prev) => ({
        ...prev,
        name: found.tradeName || found.legalName || prev.name,
        address: found.address || prev.address,
      }));
    } catch (error) {
      if (lookupFor.current !== gstin) return;
      setLookup({
        isLoading: false,
        found: null,
        error: error instanceof Error ? error.message : 'Could not look up this GSTIN.',
      });
    }
  };

  const changeGstin = (value: string) => {
    const gstin = value.replace(/\s+/g, '').toUpperCase();
    set('gstin', gstin);
    // Looked up as soon as it is whole, unless it is the GSTIN already on
    // file for the supplier being edited.
    if (GSTIN_PATTERN.test(gstin) && gstin !== (supplier?.gstin ?? '').toUpperCase()) {
      void runLookup(gstin);
    } else {
      lookupFor.current = '';
      setLookup({ isLoading: false, found: null, error: null });
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    // The API refuses these too (@IsIndiaPhoneNumber, @IsEmail); saying so on
    // the field beats a toast that only says the save failed.
    const contactErrors = {
      phone: phoneError(form.phone) ?? undefined,
      email: emailError(form.email) ?? undefined,
    };
    setFieldErrors(contactErrors);
    if (contactErrors.phone || contactErrors.email) return;
    const creditDays = readCreditField(form.creditDays, supplier?.creditDays, 'days');
    const creditLimit = readCreditField(form.creditLimit, supplier?.creditLimit, 'amount');
    if (!creditDays.ok || !creditLimit.ok) {
      setProblem(!creditDays.ok ? creditDays.error : !creditLimit.ok ? creditLimit.error : null);
      return;
    }
    setProblem(null);
    setIsSaving(true);

    const payload = {
      name: form.name.trim(),
      contactPerson: form.contactPerson.trim() || undefined,
      phone: form.phone.trim() || undefined,
      email: form.email.trim() || undefined,
      address: form.address.trim() || undefined,
      gstin: form.gstin.trim() || undefined,
      drugLicense: form.drugLicense.trim() || undefined,
      paymentTerms: form.paymentTerms.trim() || undefined,
      creditDays: creditDays.value,
      creditLimit: creditLimit.value,
      status: form.status,
    };

    const saved = await toast.run(
      async () => {
        try {
          return supplier
            ? await purchaseApi.updateSupplier(supplier.id, payload)
            : await purchaseApi.createSupplier(payload);
        } catch (error) {
          // An email or phone another supplier already has is refused; the
          // field says which supplier, as well as the toast.
          if (error instanceof Error) setFieldErrors(contactErrorsFromServer(error.message));
          throw error;
        }
      },
      {
        success: supplier ? 'Supplier updated.' : 'Supplier added.',
        failure: 'Could not save the supplier.',
      },
    );

    setIsSaving(false);
    if (saved) onSaved(saved);
  };

  return (
    <Modal
      title={supplier ? `Edit ${supplier.name}` : 'Add a supplier'}
      description="GSTIN and drug licence make a purchase from this distributor claimable."
      icon={Truck}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="submit" form="supplier-form" disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? 'Saving…' : 'Save supplier'}
          </button>
        </>
      }
    >
      <form id="supplier-form" onSubmit={submit}>
        <FormGrid columns={2}>
          {/* First, because the rest is read off it: a valid GSTIN fills the
              name and address from the GST network. */}
          <Field
            label="GSTIN"
            span={2}
            error={lookup.error ?? undefined}
            hint={
              lookup.found ? (
                <span className={lookup.found.status?.toLowerCase() === 'active' ? '' : 'text-warning-emphasis font-semibold'}>
                  {lookup.found.legalName ?? lookup.found.tradeName}
                  {lookup.found.status ? ` · ${lookup.found.status}` : ''}
                  {lookup.found.stateName ? ` · ${lookup.found.stateName}` : ''}
                  {lookup.found.status?.toLowerCase() === 'active' ? '' : ' — check before buying from them'}
                </span>
              ) : (
                'Enter the 15-character GSTIN to fill the name and address.'
              )
            }
          >
            <div className="relative">
              <input
                autoFocus={!supplier}
                value={form.gstin}
                maxLength={15}
                onChange={(event) => changeGstin(event.target.value)}
                placeholder="e.g. 27AAAAA0000A1Z5"
                aria-invalid={Boolean(lookup.error)}
                className={`${inputClass} tabular-nums uppercase pr-24`}
              />
              <button
                type="button"
                onClick={() => runLookup(form.gstin)}
                disabled={lookup.isLoading || !GSTIN_PATTERN.test(form.gstin)}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs! font-semibold text-primary-emphasis hover:bg-primary/10 disabled:opacity-50 disabled:hover:bg-transparent"
              >
                {lookup.isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                {lookup.isLoading ? 'Fetching' : 'Fetch'}
              </button>
            </div>
          </Field>

          <Field label="Name" required span={2}>
            <input
              required
              value={form.name}
              onChange={(event) => set('name', event.target.value)}
              className={`${inputClass} font-semibold`}
            />
          </Field>

          <Field label="Contact person">
            <input
              value={form.contactPerson}
              onChange={(event) => set('contactPerson', event.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="Phone" error={fieldErrors.phone}>
            <input
              type="tel"
              inputMode="numeric"
              maxLength={12}
              value={form.phone}
              onChange={(event) => set('phone', phoneDigits(event.target.value))}
              placeholder="10-digit Indian mobile"
              aria-invalid={Boolean(fieldErrors.phone)}
              className={`${inputClass} tabular-nums`}
            />
          </Field>

          <Field label="Email" span={2} error={fieldErrors.email}>
            <input
              type="email"
              value={form.email}
              onChange={(event) => set('email', event.target.value)}
              aria-invalid={Boolean(fieldErrors.email)}
              className={inputClass}
            />
          </Field>

          <Field label="Address" span={2}>
            <textarea
              rows={2}
              value={form.address}
              onChange={(event) => set('address', event.target.value)}
              className={textareaClass}
            />
          </Field>

          <Field label="Drug licence" span={2}>
            <input
              value={form.drugLicense}
              onChange={(event) => set('drugLicense', event.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </Field>

          <Field label="Payment terms">
            <input
              value={form.paymentTerms}
              onChange={(event) => set('paymentTerms', event.target.value)}
              placeholder="e.g. 30 days credit"
              className={inputClass}
            />
          </Field>
          <Field label="Credit days" hint="Blank reads them from the payment terms.">
            <input
              inputMode="numeric"
              value={form.creditDays}
              onChange={(event) => set('creditDays', event.target.value)}
              placeholder="e.g. 30"
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Credit limit (₹)" hint="Orders past it are flagged, not refused.">
            <input
              inputMode="decimal"
              value={form.creditLimit}
              onChange={(event) => set('creditLimit', event.target.value)}
              placeholder="No limit"
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Status">
            <SelectBox value={form.status} onChange={(value) => set('status', value)}>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </SelectBox>
          </Field>
        </FormGrid>
        {problem && (
          <div className="mt-3">
            <Notice tone="danger">{problem}</Notice>
          </div>
        )}
      </form>
    </Modal>
  );
}
