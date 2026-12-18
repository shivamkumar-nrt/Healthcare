'use client';

import React from 'react';
import Link from 'next/link';
import { Info } from 'lucide-react';
import { Notice } from '@/components/ui/form';
import { VoucherRegister } from '@/components/accounts/VoucherRegister';

/**
 * The Payment Book: payment vouchers over a period, and new ones.
 *
 * Supplier payments made from Purchase (`POST supplier-payments`) are not in
 * it: the API offers no list of them and they post no voucher, so the only
 * place they can be read is each supplier's statement.
 */
export default function PaymentsPage() {
  return (
    <VoucherRegister voucherType="Payment">
      <Notice tone="info" icon={Info}>
        Payments to suppliers recorded against their bills in Purchase are not payment vouchers and
        do not appear here. See each supplier&apos;s payments on the{' '}
        <Link href="/accounts/supplier-ledger" className="font-semibold text-primary-emphasis underline">
          supplier ledger
        </Link>
        .
      </Notice>
    </VoucherRegister>
  );
}
