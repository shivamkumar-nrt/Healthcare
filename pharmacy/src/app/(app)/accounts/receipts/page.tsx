'use client';

import React from 'react';
import { VoucherRegister } from '@/components/accounts/VoucherRegister';

/**
 * The Receipt Book: receipt vouchers over a period, and new ones.
 *
 * Gated inside the register on CAN_VIEW_ACCOUNTING (GET accounting/vouchers)
 * and CAN_RECORD_PAYMENTS (create, post, cancel, verify).
 */
export default function ReceiptsPage() {
  return <VoucherRegister voucherType="Receipt" />;
}
