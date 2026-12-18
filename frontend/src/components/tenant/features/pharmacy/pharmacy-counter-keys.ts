/**
 * Keyboard-first billing, and telling a barcode scanner apart from a person.
 *
 * §14 names "completable without a mouse" a hard acceptance criterion, and the
 * counter that has to hit it is a busy retail desk. Both pieces here are pure
 * so they can be tested without a browser: what a keystroke means, and whether
 * a burst of keystrokes came from a human or a scanner.
 */

export type CounterAction =
  | 'focusSearch'
  | 'addFirstResult'
  | 'completeSale'
  | 'holdBill'
  | 'newBill'
  | 'payCash'
  | 'payCard'
  | 'payUpi'
  | 'focusDiscount'
  | 'focusPaid'
  | 'removeLastLine'
  | 'printLast'
  | 'showHelp'
  | 'dismiss';

export interface KeyChord {
  key: string;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
}

export interface ShortcutBinding {
  action: CounterAction;
  chord: KeyChord;
  label: string;
  /**
   * Whether the shortcut still fires while the caret is in a text field.
   *
   * Almost nothing should: a pharmacist typing a medicine name must be able to
   * type the letter "c" without paying for it. Function keys and chorded keys
   * are safe because no name contains them.
   */
  worksWhileTyping: boolean;
}

/**
 * The bindings.
 *
 * Function keys carry the actions used mid-flow, because they are the only
 * keys guaranteed not to collide with typing a drug name. `Escape` is the one
 * bare key that fires while typing, since getting out of something must never
 * require a chord.
 */
export const COUNTER_SHORTCUTS: ShortcutBinding[] = [
  {
    action: 'focusSearch',
    chord: { key: 'F2' },
    label: 'Search medicines',
    worksWhileTyping: true,
  },
  {
    action: 'addFirstResult',
    chord: { key: 'Enter' },
    label: 'Add the top result',
    worksWhileTyping: true,
  },
  {
    action: 'focusDiscount',
    chord: { key: 'F3' },
    label: 'Discount',
    worksWhileTyping: true,
  },
  {
    action: 'focusPaid',
    chord: { key: 'F4' },
    label: 'Amount paid',
    worksWhileTyping: true,
  },
  {
    action: 'payCash',
    chord: { key: 'F5' },
    label: 'Pay cash',
    worksWhileTyping: true,
  },
  {
    action: 'payCard',
    chord: { key: 'F6' },
    label: 'Pay card',
    worksWhileTyping: true,
  },
  {
    action: 'payUpi',
    chord: { key: 'F7' },
    label: 'Pay UPI',
    worksWhileTyping: true,
  },
  {
    action: 'holdBill',
    chord: { key: 'F8' },
    label: 'Hold bill',
    worksWhileTyping: true,
  },
  {
    action: 'completeSale',
    chord: { key: 'F9' },
    label: 'Complete sale',
    worksWhileTyping: true,
  },
  {
    action: 'printLast',
    chord: { key: 'F10' },
    label: 'Print last bill',
    worksWhileTyping: true,
  },
  {
    action: 'newBill',
    chord: { key: 'Delete', ctrl: true },
    label: 'Clear the bill',
    worksWhileTyping: true,
  },
  {
    action: 'removeLastLine',
    chord: { key: 'Backspace', ctrl: true },
    label: 'Remove the last line',
    worksWhileTyping: true,
  },
  {
    action: 'showHelp',
    chord: { key: '/', ctrl: true },
    label: 'Shortcut help',
    worksWhileTyping: true,
  },
  {
    action: 'dismiss',
    chord: { key: 'Escape' },
    label: 'Close / clear search',
    worksWhileTyping: true,
  },
];

export interface KeyEventLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

const chordMatches = (chord: KeyChord, event: KeyEventLike): boolean => {
  if (chord.key.toLowerCase() !== event.key.toLowerCase()) return false;
  // Ctrl and Cmd are treated as the same modifier: the counter may be a Mac,
  // and a shortcut that only works on one platform is not a shortcut.
  const wantsCtrl = chord.ctrl === true;
  const hasCtrl = event.ctrlKey || event.metaKey;
  if (wantsCtrl !== hasCtrl) return false;
  if ((chord.alt === true) !== event.altKey) return false;
  if ((chord.shift === true) !== event.shiftKey) return false;
  return true;
};

/**
 * What a keystroke means, or null if it means nothing here.
 *
 * `isTyping` says the caret is in a field. Bindings that would steal a
 * character from a drug name are refused in that state — the whole point of a
 * keyboard-first counter is that typing still works.
 */
export function resolveShortcut(
  event: KeyEventLike,
  options: { isTyping: boolean } = { isTyping: false },
): CounterAction | null {
  for (const binding of COUNTER_SHORTCUTS) {
    if (!chordMatches(binding.chord, event)) continue;
    if (options.isTyping && !binding.worksWhileTyping) continue;
    return binding.action;
  }
  return null;
}

/** How a chord reads on a help card. */
export function formatChord(chord: KeyChord): string {
  const parts: string[] = [];
  if (chord.ctrl) parts.push('Ctrl');
  if (chord.alt) parts.push('Alt');
  if (chord.shift) parts.push('Shift');
  parts.push(chord.key === ' ' ? 'Space' : chord.key);
  return parts.join(' + ');
}

/* ─────────────────────────── barcode scanning ─────────────────────────── */

/**
 * A USB or Bluetooth scanner is a keyboard that types very fast and presses
 * Enter.
 *
 * §14 asks for scanner support "designed around", not merely tolerated. The
 * difference is this: a scan must add the item wherever the caret happens to
 * be, without the pharmacist first clicking into the search box. That needs the
 * burst recognised for what it is.
 *
 * The test is inter-keystroke timing. A person types at perhaps 5–10 characters
 * a second; a scanner emits a whole code in tens of milliseconds. Anything
 * arriving faster than the threshold, long enough to be a code, and terminated
 * by Enter, is treated as a scan.
 */
export interface ScanDetectorOptions {
  /** Max gap between characters for the burst to still count as machine-typed. */
  maxGapMs?: number;
  /** Shortest string worth treating as a barcode. */
  minLength?: number;
}

export interface ScanState {
  buffer: string;
  lastAt: number | null;
}

export const emptyScanState = (): ScanState => ({ buffer: '', lastAt: null });

export interface ScanResult {
  state: ScanState;
  /** Set only on the Enter that closes a burst fast enough to be a scan. */
  scanned: string | null;
}

/**
 * Feed one keystroke to the detector.
 *
 * Deliberately does not consume the keystroke: the caller decides whether to
 * swallow it. A scan into the search box should still type there — if the code
 * matches nothing, the pharmacist can see what was read rather than watching
 * keystrokes vanish.
 */
export function feedScanner(
  state: ScanState,
  event: { key: string },
  now: number,
  options: ScanDetectorOptions = {},
): ScanResult {
  const maxGapMs = options.maxGapMs ?? 35;
  const minLength = options.minLength ?? 4;

  if (event.key === 'Enter') {
    const buffer = state.buffer;
    const fastEnough = state.lastAt !== null;
    return {
      state: emptyScanState(),
      scanned:
        fastEnough && buffer.length >= minLength ? buffer : null,
    };
  }

  // Only single printable characters can be part of a code; a modifier or an
  // arrow key means a person is involved, so the burst is abandoned.
  if (event.key.length !== 1) {
    return { state: emptyScanState(), scanned: null };
  }

  const gap = state.lastAt === null ? 0 : now - state.lastAt;
  const continues = state.lastAt === null || gap <= maxGapMs;

  return {
    state: continues
      ? { buffer: state.buffer + event.key, lastAt: now }
      : // Too slow to be a machine: start again from this character, which may
        // itself begin a scan.
        { buffer: event.key, lastAt: now },
    scanned: null,
  };
}
