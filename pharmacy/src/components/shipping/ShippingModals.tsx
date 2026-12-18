'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Package } from 'lucide-react';
import { useToast } from '@/lib/toast';
import { money, toNumber, todayIso } from '@/lib/format';
import { salesDeliveryApi, type Delivery } from '@/lib/api/salesDeliveryApi';
import { shippingApi, type Courier, type Shipment, type ShipmentMove } from '@/lib/api/shippingApi';
import {
  SHIPMENT_MOVE_LABEL,
  SHIPMENT_STATUS_LABEL,
  awbProblem,
  canShipByCourier,
  codProblem,
  describeNotice,
  moveNeedsNote,
  previewTrackingUrl,
} from '@/lib/shipping';
import {
  Affix,
  Field,
  FormGrid,
  Modal,
  Notice,
  SelectBox,
  buttonClass,
  inputClass,
  textareaClass,
} from '@/components/ui/form';

/**
 * The two dialogs courier shipping needs, shared by the Shipping screen and
 * the Home delivery log: hand a parcel to a courier, and record where the
 * courier says it is.
 *
 * The server decides what may go by courier (no refrigerated or scheduled
 * items, COD only with a courier that collects it) and says why not; these
 * check only what can be known here, so the common mistakes are caught
 * before the round trip.
 */

/** What the ship dialog needs to know about the parcel. */
export type ShippableParcel = Pick<Delivery, 'id' | 'code' | 'recipientName' | 'pincode' | 'codAmount' | 'status'>;

export function ShipByCourierModal({
  delivery: fixedDelivery,
  onClose,
  onSaved,
}: {
  /** Omitted from the Shipping screen, where the parcel is picked here. */
  delivery?: ShippableParcel | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [couriers, setCouriers] = useState<Courier[] | null>(null);
  const [parcels, setParcels] = useState<ShippableParcel[] | null>(fixedDelivery ? [] : null);
  const [deliveryId, setDeliveryId] = useState(fixedDelivery?.id ?? '');
  const [courierId, setCourierId] = useState('');
  const [awb, setAwb] = useState('');
  const [expectedBy, setExpectedBy] = useState('');
  const [weight, setWeight] = useState('');
  const [packages, setPackages] = useState('1');
  const [charge, setCharge] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    shippingApi
      .listCouriers()
      .then((rows) => {
        if (!live) return;
        setCouriers(rows);
        if (rows.length === 1) setCourierId(rows[0].id);
      })
      .catch(() => live && setLoadError('The courier list could not be loaded.'));
    if (!fixedDelivery) {
      // Waiting parcels, and those back after a failed attempt.
      Promise.all([
        salesDeliveryApi.listDeliveries({ status: 'Pending' }),
        salesDeliveryApi.listDeliveries({ status: 'Failed' }),
      ])
        .then(([pending, failed]) => {
          if (live) setParcels([...pending.rows, ...failed.rows].filter(canShipByCourier));
        })
        .catch(() => live && setLoadError('The waiting deliveries could not be loaded.'));
    }
    return () => {
      live = false;
    };
  }, [fixedDelivery]);

  const delivery = fixedDelivery ?? parcels?.find((row) => row.id === deliveryId) ?? null;
  const courier = couriers?.find((row) => row.id === courierId) ?? null;
  const preview = courier ? previewTrackingUrl(courier.trackingUrlTemplate, awb) : null;

  const problem = useMemo(() => {
    if (!delivery) return 'Pick the parcel to ship.';
    if (!courier) return 'Choose the courier.';
    return (
      awbProblem(awb) ??
      codProblem(toNumber(delivery.codAmount), courier) ??
      (expectedBy && expectedBy < todayIso() ? 'The expected date is in the past.' : null)
    );
  }, [delivery, courier, awb, expectedBy]);

  const save = async () => {
    if (!delivery || !courier || problem) return;
    const whole = (value: string) => (value.trim() === '' ? undefined : Math.round(toNumber(value)));
    setIsSaving(true);
    const result = await toast.run(
      () =>
        shippingApi.ship(delivery.id, {
          courierId: courier.id,
          awbNumber: awb.trim().replace(/\s+/g, ''),
          expectedBy: expectedBy || undefined,
          packageWeightGrams: whole(weight),
          packageCount: whole(packages),
          shippingCharge: charge.trim() === '' ? undefined : toNumber(charge),
        }),
      {
        success: (res) =>
          [`${res.shipment.code} booked with ${courier.name}.`, describeNotice(res.notification)].filter(Boolean).join(' '),
        failure: 'Could not ship it.',
      },
    );
    setIsSaving(false);
    if (result) onSaved();
  };

  return (
    <Modal
      title={fixedDelivery ? `Ship ${fixedDelivery.code} by courier` : 'Ship a parcel by courier'}
      description="Book it on the courier's own portal first, then record the AWB here. Refrigerated and prescription-only items go with your own rider."
      icon={Package}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={Boolean(problem) || isSaving}
            className={buttonClass.primary}
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Ship
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {loadError && <Notice tone="danger">{loadError}</Notice>}
        {couriers && couriers.length === 0 && (
          <Notice tone="warning">No couriers are set up. Add one on the Couriers tab of Shipping first.</Notice>
        )}

        {fixedDelivery ? (
          <Notice tone="info">
            <strong>{fixedDelivery.code}</strong> &bull; {fixedDelivery.recipientName}
            {fixedDelivery.pincode ? ` • ${fixedDelivery.pincode}` : ''}
            {toNumber(fixedDelivery.codAmount) > 0 && ` • ${money(fixedDelivery.codAmount)} to collect`}
          </Notice>
        ) : (
          <Field label="Parcel" required hint="Deliveries waiting to go out, or back after a failed attempt.">
            <SelectBox value={deliveryId} onChange={setDeliveryId} disabled={!parcels}>
              <option value="">{parcels ? (parcels.length ? 'Choose a delivery' : 'Nothing is waiting') : 'Loading…'}</option>
              {(parcels ?? []).map((row) => (
                <option key={row.id} value={row.id}>
                  {row.code} — {row.recipientName}
                  {row.pincode ? ` (${row.pincode})` : ''}
                  {row.status === 'Failed' ? ' • re-attempt' : ''}
                </option>
              ))}
            </SelectBox>
          </Field>
        )}

        <FormGrid columns={2}>
          <Field label="Courier" required>
            <SelectBox value={courierId} onChange={setCourierId} disabled={!couriers}>
              <option value="">{couriers ? 'Choose a courier' : 'Loading…'}</option>
              {(couriers ?? []).map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                  {row.supportsCod ? ' (collects COD)' : ''}
                </option>
              ))}
            </SelectBox>
          </Field>
          <Field label="AWB number" required hint={preview ? <span className="break-all">{preview}</span> : undefined}>
            <input
              value={awb}
              onChange={(event) => setAwb(event.target.value)}
              maxLength={60}
              placeholder="As printed on the label"
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Expected by">
            <input
              type="date"
              value={expectedBy}
              min={todayIso()}
              onChange={(event) => setExpectedBy(event.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="Courier charge" hint="What the courier bills you - not the customer's delivery charge.">
            <Affix prefix="₹">
              <input
                type="number"
                min={0}
                step="0.01"
                value={charge}
                onChange={(event) => setCharge(event.target.value)}
                className={`${inputClass} pl-8 tabular-nums`}
              />
            </Affix>
          </Field>
          <Field label="Weight (grams)">
            <input
              type="number"
              min={1}
              step={1}
              value={weight}
              onChange={(event) => setWeight(event.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Packages">
            <input
              type="number"
              min={1}
              max={100}
              step={1}
              value={packages}
              onChange={(event) => setPackages(event.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
        </FormGrid>

        {problem && delivery && courier && <Notice tone="warning">{problem}</Notice>}
      </div>
    </Modal>
  );
}

export function ShipmentMoveModal({
  shipment,
  move,
  onClose,
  onSaved,
}: {
  shipment: Pick<Shipment, 'id' | 'code' | 'recipientName' | 'courierName' | 'awbNumber' | 'codAmount'>;
  move: ShipmentMove;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const needsNote = moveNeedsNote(move);
  const problem = needsNote && !note.trim() ? 'Add a note.' : null;
  const danger = move === 'rto' || move === 'lost';

  const save = async () => {
    if (problem) return;
    setIsSaving(true);
    const result = await toast.run(
      () =>
        shippingApi.updateStatus(shipment.id, {
          status: move,
          ...(needsNote ? { note: note.trim() } : {}),
        }),
      {
        success: (res) =>
          [
            `${res.shipment.code} is now ${SHIPMENT_STATUS_LABEL[move].toLowerCase()}.`,
            describeNotice(res.notification),
          ]
            .filter(Boolean)
            .join(' '),
        failure: 'Could not update it.',
      },
    );
    setIsSaving(false);
    if (result) onSaved();
  };

  return (
    <Modal
      title={`${SHIPMENT_MOVE_LABEL[move]} — ${shipment.code}`}
      description={`${shipment.recipientName} • ${shipment.courierName ?? 'Courier'}${shipment.awbNumber ? ` • AWB ${shipment.awbNumber}` : ''}`}
      icon={Package}
      tone={danger ? 'danger' : move === 'delivered' ? 'success' : 'primary'}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Back
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={Boolean(problem) || isSaving}
            className={danger ? buttonClass.danger : buttonClass.primary}
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            {SHIPMENT_MOVE_LABEL[move]}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {move === 'rto' && (
          <Notice tone="warning">
            The parcel is on its way back. The delivery shows as failed and can be shipped again or sent with a rider.
          </Notice>
        )}
        {move === 'lost' && <Notice tone="warning">Record what the courier reported, for the claim.</Notice>}
        {move === 'delivered' && toNumber(shipment.codAmount) > 0 && (
          // Courier cash becomes collected only through a recorded remittance,
          // which also clears the bill and posts the Receipt.
          <Notice tone="info">
            {money(shipment.codAmount)} stays with the courier until you record its remittance under COD remittances.
          </Notice>
        )}
        {needsNote ? (
          <Field label={move === 'rto' ? 'Why it came back' : 'What the courier reported'} required>
            <textarea
              autoFocus
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={500}
              className={textareaClass}
            />
          </Field>
        ) : (
          <p className="text-foreground">
            {move === 'delivered'
              ? 'The courier reports it handed over at the address.'
              : `The courier's tracking shows it ${SHIPMENT_STATUS_LABEL[move].toLowerCase()}.`}
          </p>
        )}
      </div>
    </Modal>
  );
}
