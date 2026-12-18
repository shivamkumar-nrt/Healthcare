'use client';

import React, { useState } from 'react';
import { Copy, ExternalLink, Link2, Loader2 } from 'lucide-react';
import type { PosSale } from '@/lib/pharmacyApi';
import { money, formatDateTime } from '@/lib/format';
import { useToast } from '@/lib/toast';
import { paymentGatewayApi } from '@/lib/api/paymentGatewayApi';
import { paymentLinkMessage, type SalePaymentLinkResult } from '@/lib/paymentGateway';
import { Modal, Notice, buttonClass, inputClass, labelTextClass } from '@/components/ui/form';

/**
 * Sends a Razorpay payment link for what a bill still owes.
 *
 * The amount is not typed here: the server reads the bill's stored due and
 * raises the link for exactly that, so the screen cannot ask a customer for
 * more (or less) than the bill says. Pressing it again while a link for the
 * same amount is open hands back that link rather than raising a second one.
 * When the customer pays, the payment is recorded against the bill as an
 * Online collection by the gateway's webhook - nobody has to press anything.
 */
export default function PaymentLinkModal({
  sale,
  onClose,
}: {
  sale: PosSale;
  onClose: () => void;
}) {
  const toast = useToast();
  const [isCreating, setIsCreating] = useState(false);
  const [result, setResult] = useState<SalePaymentLinkResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const label = sale.invoiceNumber ?? sale.code;

  const create = async () => {
    setIsCreating(true);
    setError(null);
    try {
      const created = await paymentGatewayApi.salePaymentLink(sale.id);
      setResult(created);
      toast.success(created.reused ? 'The open payment link for this bill.' : 'Payment link created.');
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'The payment link could not be created.');
    } finally {
      setIsCreating(false);
    }
  };

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} copied.`);
    } catch {
      toast.info(text);
    }
  };

  const link = result?.link ?? null;

  return (
    <Modal
      title={`Payment link for ${label}`}
      description={`${sale.customerName ?? 'Customer'}${sale.customerMobile ? ` • ${sale.customerMobile}` : ''}`}
      icon={Link2}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Close
          </button>
          {!link && (
            <button type="button" onClick={() => void create()} disabled={isCreating} className={buttonClass.primary}>
              {isCreating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
              Create link for {money(sale.dueAmount)}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {!link ? (
          <Notice tone="muted">
            The link asks for the {money(sale.dueAmount)} still owed on this bill. When the customer pays, the
            payment is added to the bill as <strong>Online</strong> - it is not counted in the cash drawer.
          </Notice>
        ) : (
          <>
            <div>
              <span className={labelTextClass}>Link</span>
              <div className="flex gap-2">
                <input readOnly value={link.shortUrl ?? ''} aria-label="Payment link" className={inputClass} />
                <button
                  type="button"
                  onClick={() => void copy(link.shortUrl ?? '', 'Payment link')}
                  className={buttonClass.secondary}
                  aria-label="Copy payment link"
                  title="Copy"
                >
                  <Copy className="w-4 h-4" />
                </button>
                {link.shortUrl && (
                  <a
                    href={link.shortUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonClass.secondary}
                    aria-label="Open payment link"
                    title="Open"
                  >
                    <ExternalLink className="w-4 h-4" />
                  </a>
                )}
              </div>
            </div>
            <Notice tone={result?.reused ? 'info' : 'success'}>
              {result?.reused ? 'This bill already had an open link for this amount; it was reused. ' : ''}
              {money(link.amount)}
              {link.expiresAt ? `, payable until ${formatDateTime(link.expiresAt)}` : ''}.
              {link.testMode ? ' Test mode - no real money will move.' : ''}
            </Notice>
            <button
              type="button"
              onClick={() => void copy(paymentLinkMessage(link), 'Message')}
              className={buttonClass.secondary}
            >
              <Copy className="w-4 h-4" /> Copy message with link
            </button>
          </>
        )}
        {error && <Notice tone="warning">{error}</Notice>}
      </div>
    </Modal>
  );
}
