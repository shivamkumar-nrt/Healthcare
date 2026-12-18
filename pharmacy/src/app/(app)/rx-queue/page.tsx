'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import EMRRxQueue from '@/components/EMRRxQueue';

export default function RxQueuePage() {
  const router = useRouter();

  return (
    <EMRRxQueue
      onLoadRxToBill={(rx) => {
        // The counter picks up the bill with the patient and prescription
        // already attached, so the dispense is linked to the consultation
        // rather than keyed in again as a fresh walk-in sale.
        const params = new URLSearchParams({
          patientId: rx.patientId,
          prescriptionId: rx.id,
          consultationId: rx.consultationId,
        });
        router.push(`/pos?${params.toString()}`);
      }}
    />
  );
}
