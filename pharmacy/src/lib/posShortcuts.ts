/**
 * The counter's keyboard map.
 *
 * One table drives both the key handler and the legend on screen, so a key
 * can't do one thing while the legend says another. Function keys work from
 * anywhere on the screen (the counter types into fields constantly); the
 * cart keys (arrows, +/−, Delete) only when the caret is not in a field, where
 * they would otherwise hijack typing. Enter edits the selected line only when
 * nothing else has focus: on a button it is that button's Enter.
 */

export type PosAction =
  | 'newBill'
  | 'products'
  | 'customer'
  | 'payment'
  | 'pendingRx'
  | 'recent'
  | 'heldBills'
  | 'salesReturn'
  | 'hold'
  | 'reprint'
  | 'help'
  | 'lineUp'
  | 'lineDown'
  | 'qtyUp'
  | 'qtyDown'
  | 'removeLine'
  | 'editLine'
  | 'firstLine'
  | 'lastLine'
  | 'lineDiscount'
  | 'fefoReason'
  | 'substitutes'
  | 'approval';

export interface PosShortcut {
  /** As printed on the legend. */
  keys: string;
  /** Left out for legend rows that stand for several keys or none of ours. */
  action?: PosAction;
  label: string;
  /** Cart keys: ignored while typing in a field. */
  cartOnly?: boolean;
}

export const POS_SHORTCUTS: readonly PosShortcut[] = [
  { keys: 'F1', action: 'newBill', label: 'New bill (clears the cart)' },
  { keys: 'F2', action: 'products', label: 'Product list' },
  { keys: 'F3', action: 'customer', label: 'Customer mobile' },
  { keys: 'F4', action: 'payment', label: 'Payment / save bill' },
  { keys: 'F5', action: 'pendingRx', label: 'Prescription sale' },
  { keys: 'F6', action: 'recent', label: 'Recent activity' },
  { keys: 'F7', action: 'heldBills', label: 'Held bills' },
  { keys: 'F8', action: 'salesReturn', label: 'Sales return' },
  { keys: 'F9', action: 'hold', label: 'Hold bill (also Ctrl+H)' },
  { keys: 'F10', action: 'reprint', label: 'Reprint last bill' },
  { keys: 'Ctrl+/', action: 'help', label: 'Show all shortcuts' },
  { keys: 'Ctrl+↑ ↓', label: 'Previous / next cart line, from anywhere' },
  { keys: '↑ ↓', label: 'Previous / next cart line', cartOnly: true },
  { keys: 'Home End', label: 'First / last cart line', cartOnly: true },
  { keys: 'Q or Enter', action: 'editLine', label: 'Quantity of the selected line', cartOnly: true },
  { keys: '+ −', label: 'Quantity up / down by one', cartOnly: true },
  { keys: 'D', action: 'lineDiscount', label: 'Disc % of the selected line', cartOnly: true },
  { keys: 'E', action: 'fefoReason', label: 'Reason for a not-earliest-expiry batch', cartOnly: true },
  { keys: 'S', action: 'substitutes', label: 'Approved substitutes of the selected line', cartOnly: true },
  { keys: 'A', action: 'approval', label: 'Discount approval', cartOnly: true },
  { keys: 'Del', action: 'removeLine', label: 'Remove the selected line', cartOnly: true },
  { keys: 'Enter', label: 'In Disc %: the next line' },
  { keys: 'Alt+N', label: 'Customer name' },
  { keys: 'Alt+P', label: 'Prescribing doctor' },
  { keys: 'Alt+R', label: 'Remark' },
  { keys: 'Alt+D', label: 'Bill discount %' },
  { keys: 'Alt+1…5', label: 'Payment mode: Cash, Card, UPI, Wallet, Credit' },
  { keys: '↑ ↓ Enter', label: 'Pick a registered patient from the list' },
  { keys: 'Esc', label: 'Close the open window, or leave the field' },
];

/** The payment modes in the order Alt+1…5 picks them, as on the screen. */
export const PAYMENT_MODE_KEYS = ['Cash', 'Card', 'UPI', 'Wallet', 'Credit'] as const;

/** Alt+letter: the field it puts the caret in, by element id. */
const FIELD_KEYS: Record<string, string> = {
  n: 'pos-name',
  p: 'pos-doctor',
  r: 'pos-remark',
  d: 'pos-bill-disc',
};

/** The id of the field an Alt+letter goes to, or null. Works from anywhere, a field included. */
export function fieldKeyFor(event: KeyLike): string | null {
  if (!event.altKey || event.ctrlKey || event.metaKey) return null;
  return FIELD_KEYS[event.key.toLowerCase()] ?? null;
}

/**
 * Which payment mode Alt+digit asks for (0-based into PAYMENT_MODE_KEYS), or
 * null. Alt, not Ctrl: the browser keeps Ctrl+1…5 for switching its tabs.
 */
export function paymentModeKey(event: KeyLike): number | null {
  if (!event.altKey || event.ctrlKey || event.metaKey) return null;
  const index = Number(event.key) - 1;
  return Number.isInteger(index) && index >= 0 && index < PAYMENT_MODE_KEYS.length ? index : null;
}

const FUNCTION_KEYS: Record<string, PosAction> = {
  F1: 'newBill',
  F2: 'products',
  F3: 'customer',
  F4: 'payment',
  F5: 'pendingRx',
  F6: 'recent',
  F7: 'heldBills',
  F8: 'salesReturn',
  F9: 'hold',
  F10: 'reprint',
};

export interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

/**
 * The action a key press asks for, or null.
 *
 * `inField` is whether the caret is in an input, select or textarea: arrows,
 * +/− and Delete belong to that field then. F5 and F1 are claimed on purpose:
 * a counter that reloads the page on F5 loses the cart it was building.
 */
export function shortcutFor(
  event: KeyLike,
  inField: boolean,
  onControl = false,
  inNumberField = false,
): PosAction | null {
  if (event.altKey) return null;
  const modifier = Boolean(event.ctrlKey || event.metaKey);

  if (modifier) {
    const key = event.key.toLowerCase();
    if (key === 'h') return 'hold';
    if (key === '/') return 'help';
    // The cart's lines from anywhere, a field included: a counter typing a
    // name or a discount moves the highlight without leaving the box.
    if (event.key === 'ArrowUp') return 'lineUp';
    if (event.key === 'ArrowDown') return 'lineDown';
    return null;
  }

  const fn = FUNCTION_KEYS[event.key];
  if (fn) return fn;

  // A number box (Disc %, bill disc) takes no letters, so Q, D, E, S and A
  // act straight from it - a discount typed, then Q, opens the quantity. (E
  // used to be left to the box as a number's exponent, and typed "50e" into
  // a discount.)
  if (inField) {
    return inNumberField ? letterAction(event.key) : null;
  }
  switch (event.key) {
    case 'ArrowUp':
      return 'lineUp';
    case 'ArrowDown':
      return 'lineDown';
    case '+':
    case '=':
      return 'qtyUp';
    case '-':
    case '_':
      return 'qtyDown';
    case 'Home':
      return 'firstLine';
    case 'End':
      return 'lastLine';
    case 'Delete':
      return 'removeLine';
    case 'Enter':
      return onControl ? null : 'editLine';
    default:
      break;
  }
  return letterAction(event.key);
}

/** Letters for the selected line: off a field, where nothing is typed. */
function letterAction(key: string): PosAction | null {
  switch (key.toLowerCase()) {
    case 'q':
      return 'editLine';
    case 'd':
      return 'lineDiscount';
    case 'e':
      return 'fefoReason';
    case 's':
      return 'substitutes';
    case 'a':
      return 'approval';
    default:
      return null;
  }
}

/** Whether focus is in a number box, which takes no letters. */
export function isNumberField(target: EventTarget | null): boolean {
  const element = target as { tagName?: unknown; type?: unknown } | null;
  return typeof element?.tagName === 'string' && element.tagName.toUpperCase() === 'INPUT' && element.type === 'number';
}

/** Whether keyboard focus is somewhere typing goes. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as { tagName?: unknown }).tagName !== 'string') return false;
  const element = target as unknown as { tagName: string; isContentEditable?: boolean };
  const tag = element.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(element.isContentEditable);
}

/** Whether keyboard focus is on something Enter already presses (a button, a link). */
export function isControlTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as { tagName?: unknown }).tagName !== 'string') return false;
  const element = target as unknown as { tagName: string; getAttribute?: (name: string) => string | null };
  const tag = element.tagName.toUpperCase();
  return tag === 'BUTTON' || tag === 'A' || element.getAttribute?.('role') === 'button';
}

/**
 * What F4 does to a new bill: open the payment window, or wait for the
 * server's price first.
 *
 * Every edit to the cart (a line's Disc %, a quantity) re-prices it, and the
 * window must not open on a preview total. F4 pressed in that moment used to
 * be dropped without a word — the counter typed a discount, tabbed out, hit
 * F4 and nothing happened. Now it waits, and opens when the price is in.
 */
export function paymentKeyOutcome(lineCount: number, pricingPending: boolean): 'open' | 'wait' | 'none' {
  if (lineCount === 0) return 'none';
  return pricingPending ? 'wait' : 'open';
}
