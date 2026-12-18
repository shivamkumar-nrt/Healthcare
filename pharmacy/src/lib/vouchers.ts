/**
 * Who may record a voucher, and what a voucher has to do to mean anything.
 *
 * The expenses screen used to offer "New voucher" and "Post" to every role that
 * could read the books, while the API lets only roles holding the payment
 * permission write one. The operator filled the form in, pressed Save and got
 * "Permission denied" - no permission named, and nothing in the pharmacy app's
 * own list to check it against.
 */

/** What the API enforces on create, post, cancel and verify. */
export const VOUCHER_WRITE_PERMISSION = 'tenant:pharmacy.billing:payment';

/**
 * Where an admin grants it, in the words the role editor shows. The permission
 * is filed under Pharmacy, row "Pharmacy Billing", checkbox "Payment".
 */
export function voucherPermissionHelp(roleName: string | null | undefined): string {
  const role = roleName?.trim();
  const who = role ? `The ${role} role` : 'Your role';
  const where = role ? `edit ${role}` : 'edit the role';
  return (
    `${who} can view vouchers but not create or post them. ` +
    `An admin can allow it in Team → Roles → ${where} → Pharmacy → ` +
    `Pharmacy Billing → Payment.`
  );
}

interface DraftLine {
  ledgerAccountId: string;
  debit: number;
  credit: number;
}

/**
 * A voucher whose every amount sits on one ledger moves nothing: the debit and
 * the credit cancel. The API accepts it - a Payment only has to credit cash or
 * bank - so it is caught here, before it lands in the books as an expense that
 * is not one.
 */
export function voucherLineProblem(lines: readonly DraftLine[]): string | null {
  const used = new Set(
    lines
      .filter((line) => (line.debit || 0) > 0 || (line.credit || 0) > 0)
      .map((line) => line.ledgerAccountId)
      .filter(Boolean),
  );
  if (used.size === 1) {
    return (
      'Every line is on the same ledger, so the voucher would change nothing. ' +
      'Debit where the money went (an expense ledger) and credit Cash in Hand or the bank.'
    );
  }
  return null;
}
