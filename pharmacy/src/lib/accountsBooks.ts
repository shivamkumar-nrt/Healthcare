/**
 * The arithmetic behind the Cash Book, Bank Book, Receipts and Payments
 * screens, kept free of React so `node --test` can hold it to account.
 *
 * Signs follow the books: a money ledger is debited when money comes in and
 * credited when it goes out, so a positive net debit is money held and a
 * negative one is an overdraft (or cash that was spent before it was entered).
 */

import { toNumber } from './format';
import type {
  BankStatementLine,
  CashBankAccount,
  CashBankBook,
  ReconcilableBookLine,
  Voucher,
  VoucherType,
} from './api/accountsApi';
import { BANK_GROUP, CASH_GROUP } from './api/accountsApi';

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** A signed net debit as the magnitude and side an accountant reads. */
export function balanceSide(netDebit: unknown): { amount: number; side: 'Dr' | 'Cr' } {
  const value = round2(toNumber(netDebit));
  return { amount: Math.abs(value), side: value < 0 ? 'Cr' : 'Dr' };
}

export type MoneyBookKind = 'cash' | 'bank';

/** The accounts of one kind, in the order the API sent them. */
export function accountsOfKind(
  book: CashBankBook | null | undefined,
  kind: MoneyBookKind,
): CashBankAccount[] {
  const group = kind === 'cash' ? CASH_GROUP : BANK_GROUP;
  return (book?.accounts ?? []).filter((account) => account.group === group);
}

export interface BookRow {
  key: string;
  ledgerId: string;
  ledgerName: string;
  voucherId: string;
  voucherNo: string | null;
  voucherType: string;
  date: string;
  narration: string | null;
  referenceNo: string | null;
  /** Money in. */
  receipt: number;
  /** Money out. */
  payment: number;
  /** Running net debit across every account in the view. */
  running: number;
}

export interface BookView {
  opening: number;
  receipts: number;
  payments: number;
  closing: number;
  rows: BookRow[];
}

/**
 * One running book across the chosen accounts.
 *
 * The API gives each ledger its own statement with its own running balance.
 * A Cash Book covering the counter drawer and the petty-cash tin has to run
 * one balance across both, starting from both openings - summing the two
 * running columns row by row would be wrong the moment their dates interleave.
 * Rows are ordered by date; within a date the API's own order is kept, account
 * by account, so a day reads the way each ledger recorded it.
 */
export function combineBook(accounts: readonly CashBankAccount[]): BookView {
  const opening = round2(
    accounts.reduce(
      (sum, account) => sum + toNumber(account.openingDebit) - toNumber(account.openingCredit),
      0,
    ),
  );

  const tagged = accounts.flatMap((account, accountIndex) =>
    (account.rows ?? []).map((row, rowIndex) => ({ account, row, accountIndex, rowIndex })),
  );
  tagged.sort(
    (left, right) =>
      String(left.row.date).localeCompare(String(right.row.date)) ||
      left.accountIndex - right.accountIndex ||
      left.rowIndex - right.rowIndex,
  );

  let running = opening;
  let receipts = 0;
  let payments = 0;
  const rows = tagged.map(({ account, row, rowIndex }) => {
    const receipt = round2(toNumber(row.debit));
    const payment = round2(toNumber(row.credit));
    running = round2(running + receipt - payment);
    receipts = round2(receipts + receipt);
    payments = round2(payments + payment);
    return {
      key: `${account.ledgerId}:${row.voucherId}:${rowIndex}`,
      ledgerId: account.ledgerId,
      ledgerName: account.name,
      voucherId: row.voucherId,
      voucherNo: row.voucherNo,
      voucherType: row.voucherType,
      date: row.date,
      narration: row.narration,
      referenceNo: row.referenceNo,
      receipt,
      payment,
      running,
    };
  });

  return { opening, receipts, payments, closing: running, rows };
}

// ---------------------------------------------------------------------------
// Vouchers
// ---------------------------------------------------------------------------

const MONEY_GROUPS = new Set([CASH_GROUP, BANK_GROUP]);

/**
 * Who a receipt or payment was with, and which cash or bank account moved.
 *
 * A voucher is a set of lines, and the register wants two names: the party
 * (every line that is not cash or bank) and the account the money went
 * through. Listed in line order, each name once.
 */
export function voucherParties(voucher: Pick<Voucher, 'lines'>): {
  party: string;
  money: string;
} {
  const party: string[] = [];
  const money: string[] = [];
  for (const line of voucher.lines ?? []) {
    const name = line.ledgerName ?? 'Unnamed ledger';
    const target = MONEY_GROUPS.has(line.ledgerGroup ?? '') ? money : party;
    if (!target.includes(name)) target.push(name);
  }
  return { party: party.join(', ') || '—', money: money.join(', ') || '—' };
}

export interface RegisterTotals {
  count: number;
  draft: number;
  posted: number;
  cancelled: number;
  unverified: number;
  /** Everything not cancelled: a cancelled voucher moved no money. */
  amount: number;
  postedAmount: number;
}

export function registerTotals(vouchers: readonly Voucher[]): RegisterTotals {
  const totals: RegisterTotals = {
    count: vouchers.length,
    draft: 0,
    posted: 0,
    cancelled: 0,
    unverified: 0,
    amount: 0,
    postedAmount: 0,
  };
  for (const voucher of vouchers) {
    const value = toNumber(voucher.totalDebit);
    if (voucher.status === 'Cancelled') {
      totals.cancelled += 1;
      continue;
    }
    totals.amount = round2(totals.amount + value);
    if (voucher.status === 'Draft') totals.draft += 1;
    if (voucher.status === 'Posted') {
      totals.posted += 1;
      totals.postedAmount = round2(totals.postedAmount + value);
      if (!voucher.verifiedAt) totals.unverified += 1;
    }
  }
  return totals;
}

export interface CounterLine {
  ledgerAccountId: string;
  amount: number;
  narration?: string;
}

export interface MoneyVoucherLines {
  lines: Array<{ ledgerAccountId: string; debit: number; credit: number; narration?: string }>;
  total: number;
  problem: string | null;
}

/**
 * The double entry behind a receipt or a payment, from the way the counter
 * thinks of one: which cash or bank account, and against whom.
 *
 * A receipt debits the money account and credits each party; a payment is
 * the mirror. The money account takes one line for the whole, so the voucher
 * reads as one sum in the cash book rather than one row per party.
 */
export function buildMoneyVoucherLines(
  type: Extract<VoucherType, 'Receipt' | 'Payment'>,
  moneyLedgerId: string,
  counter: readonly CounterLine[],
): MoneyVoucherLines {
  const used = counter
    .map((line) => ({ ...line, amount: round2(toNumber(line.amount)) }))
    .filter((line) => line.ledgerAccountId || line.amount > 0);
  const total = round2(used.reduce((sum, line) => sum + line.amount, 0));

  const problem = !moneyLedgerId
    ? `Pick the cash or bank account the money ${type === 'Receipt' ? 'came into' : 'left from'}.`
    : used.length === 0
      ? `Add who the ${type.toLowerCase()} was ${type === 'Receipt' ? 'from' : 'to'}.`
      : used.some((line) => !line.ledgerAccountId)
        ? 'Every line needs a ledger.'
        : used.some((line) => line.amount <= 0)
          ? 'Every line needs an amount above zero.'
          : used.some((line) => line.ledgerAccountId === moneyLedgerId)
            ? 'A line is on the same account the money moves through, so it would cancel itself out.'
            : null;

  const partyLines = used.map((line) => ({
    ledgerAccountId: line.ledgerAccountId,
    debit: type === 'Payment' ? line.amount : 0,
    credit: type === 'Receipt' ? line.amount : 0,
    ...(line.narration?.trim() ? { narration: line.narration.trim() } : {}),
  }));
  const moneyLine = {
    ledgerAccountId: moneyLedgerId,
    debit: type === 'Receipt' ? total : 0,
    credit: type === 'Payment' ? total : 0,
  };

  return {
    lines: type === 'Receipt' ? [moneyLine, ...partyLines] : [...partyLines, moneyLine],
    total,
    problem,
  };
}

// ---------------------------------------------------------------------------
// Bank reconciliation
// ---------------------------------------------------------------------------

/** Money out of the bank is positive on both sides, the way the API compares them. */
export function statementAmount(line: Pick<BankStatementLine, 'withdrawal' | 'deposit'>): number {
  return round2(toNumber(line.withdrawal) - toNumber(line.deposit));
}

export function bookAmount(line: Pick<ReconcilableBookLine, 'credit' | 'debit'>): number {
  return round2(toNumber(line.credit) - toNumber(line.debit));
}

function dayNumber(iso: string): number {
  const parsed = Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(parsed) ? 0 : Math.round(parsed / 86_400_000);
}

/**
 * The book entries a statement line could be matched to.
 *
 * The API refuses a match unless the amounts agree to the paisa, so offering
 * anything else is offering a refusal. Nearest date first - the bank moves
 * money a day or three after the voucher, rarely before.
 */
export function matchCandidates(
  statementLine: Pick<BankStatementLine, 'withdrawal' | 'deposit' | 'statementDate'>,
  bookLines: readonly ReconcilableBookLine[],
): ReconcilableBookLine[] {
  const amount = statementAmount(statementLine);
  const day = dayNumber(statementLine.statementDate);
  return bookLines
    .filter((line) => line.matchStatus !== 'Matched' && bookAmount(line) === amount)
    .map((line, index) => ({ line, index, gap: Math.abs(dayNumber(line.voucherDate) - day) }))
    .sort((left, right) => left.gap - right.gap || left.index - right.index)
    .map((entry) => entry.line);
}

export interface ParsedStatement {
  rows: Array<{
    statementDate: string;
    description: string;
    referenceNo?: string;
    withdrawal?: number;
    deposit?: number;
    runningBalance?: number;
  }>;
  /** Lines that could not be read, by their line number in the file. */
  errors: string[];
}

/** Splits one CSV record, honouring quotes and doubled quotes. */
export function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        current += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      cells.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/**
 * A statement date as `YYYY-MM-DD`, or `null`.
 *
 * Indian bank exports write the day first (`05/09/2026`, `05-09-26`,
 * `05 Sep 2026`); ISO is accepted as is. Never read month-first: `05/09` is
 * the fifth of September on every statement this clinic will import.
 */
export function normaliseStatementDate(raw: string): string | null {
  const text = raw.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  const dayFirst = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(text);
  const named = /^(\d{1,2})[\s-]([A-Za-z]{3})[A-Za-z]*[\s,-]*(\d{2}|\d{4})$/.exec(text);

  let year: number;
  let month: number;
  let day: number;
  if (iso) {
    [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  } else if (dayFirst) {
    [day, month, year] = [Number(dayFirst[1]), Number(dayFirst[2]), Number(dayFirst[3])];
  } else if (named && MONTHS[named[2].toLowerCase()]) {
    [day, month, year] = [Number(named[1]), MONTHS[named[2].toLowerCase()], Number(named[3])];
  } else {
    return null;
  }
  if (year < 100) year += 2000;

  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** `"1,23,456.50"`, `"₹ 500"`, `""` → a number, or `null` for blank. */
export function parseStatementAmount(raw: string | undefined): number | null {
  const text = (raw ?? '').replace(/[₹,\s]/g, '').replace(/(cr|dr)$/i, '');
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) ? round2(value) : null;
}

const HEADER_KEYS: Record<keyof ParsedStatement['rows'][number], RegExp> = {
  statementDate: /^(txn |transaction |value )?date$|^date/i,
  description: /description|narration|particulars|details|remarks/i,
  referenceNo: /ref|cheque|chq|utr|instrument/i,
  withdrawal: /withdraw|debit|paid out|dr\b/i,
  deposit: /deposit|credit|paid in|cr\b/i,
  runningBalance: /balance/i,
};

/**
 * A bank statement exported as CSV, as the rows `bank/import` takes.
 *
 * The header row is found by its names rather than by position, because every
 * bank orders its columns differently and some put three lines of account
 * details above the table. A row that cannot be read is reported with its
 * line number, never dropped quietly: a missing line is exactly the kind of
 * gap a reconciliation exists to surface.
 */
export function parseBankStatementCsv(text: string): ParsedStatement {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const errors: string[] = [];
  const rows: ParsedStatement['rows'] = [];

  let headerIndex = -1;
  let columns: Partial<Record<keyof ParsedStatement['rows'][number], number>> = {};
  for (let index = 0; index < lines.length && headerIndex < 0; index += 1) {
    const cells = splitCsvLine(lines[index]).map((cell) => cell.toLowerCase());
    const found: typeof columns = {};
    (Object.keys(HEADER_KEYS) as Array<keyof typeof HEADER_KEYS>).forEach((key) => {
      const at = cells.findIndex(
        (cell, cellIndex) =>
          cell && HEADER_KEYS[key].test(cell) && !Object.values(found).includes(cellIndex),
      );
      if (at >= 0) found[key] = at;
    });
    if (found.statementDate !== undefined && found.description !== undefined &&
        (found.withdrawal !== undefined || found.deposit !== undefined)) {
      headerIndex = index;
      columns = found;
    }
  }

  if (headerIndex < 0) {
    return {
      rows,
      errors: ['No header row found. The file needs Date, Description, and Withdrawal or Deposit columns.'],
    };
  }

  for (let index = headerIndex + 1; index < lines.length; index += 1) {
    const raw = lines[index];
    if (!raw.trim()) continue;
    const cells = splitCsvLine(raw);
    const cell = (key: keyof typeof columns) =>
      columns[key] === undefined ? undefined : cells[columns[key] as number];

    const lineNo = index + 1;
    const date = normaliseStatementDate(cell('statementDate') ?? '');
    const description = (cell('description') ?? '').trim();
    const withdrawal = parseStatementAmount(cell('withdrawal'));
    const deposit = parseStatementAmount(cell('deposit'));
    const balance = parseStatementAmount(cell('runningBalance'));

    if (!date) {
      // Trailing "Closing balance" / "Total" lines have no date; say so once.
      errors.push(`Line ${lineNo}: no readable date ("${cell('statementDate') ?? ''}").`);
      continue;
    }
    if (!description) {
      errors.push(`Line ${lineNo}: no description.`);
      continue;
    }
    const out = Math.abs(withdrawal ?? 0);
    const into = Math.abs(deposit ?? 0);
    if (out > 0 && into > 0) {
      errors.push(`Line ${lineNo}: both a withdrawal and a deposit.`);
      continue;
    }
    if (out === 0 && into === 0) {
      errors.push(`Line ${lineNo}: no amount.`);
      continue;
    }

    const reference = (cell('referenceNo') ?? '').trim();
    rows.push({
      statementDate: date,
      description: description.slice(0, 500),
      ...(reference ? { referenceNo: reference.slice(0, 60) } : {}),
      ...(out > 0 ? { withdrawal: out } : {}),
      ...(into > 0 ? { deposit: into } : {}),
      ...(balance !== null ? { runningBalance: balance } : {}),
    });
  }

  return { rows, errors };
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

/**
 * Rows sorted by one accessor. Blanks sort last in both directions - an
 * unknown due date is never "earliest".
 */
export function sortRows<T>(
  rows: readonly T[],
  accessor: (row: T) => string | number | null | undefined,
  direction: 'ASC' | 'DESC',
): T[] {
  const factor = direction === 'ASC' ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, value: accessor(row) }))
    .sort((left, right) => {
      const a = left.value;
      const b = right.value;
      const aBlank = a === null || a === undefined || a === '';
      const bBlank = b === null || b === undefined || b === '';
      if (aBlank || bBlank) return aBlank === bBlank ? left.index - right.index : aBlank ? 1 : -1;
      const order =
        typeof a === 'number' && typeof b === 'number'
          ? a - b
          : String(a).localeCompare(String(b), 'en-IN', { numeric: true, sensitivity: 'base' });
      return order * factor || left.index - right.index;
    })
    .map((entry) => entry.row);
}

/** Rows as CSV, with every cell quoted so a narration's comma stays in its cell. */
export function toCsv(
  rows: ReadonlyArray<object>,
  columns?: ReadonlyArray<{ key: string; label: string }>,
): string {
  const header = columns ?? Object.keys(rows[0] ?? {}).map((key) => ({ key, label: key }));
  if (header.length === 0) return '';
  const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  return [
    header.map((column) => escape(column.label)).join(','),
    ...rows.map((row) =>
      header.map((column) => escape((row as Record<string, unknown>)[column.key])).join(','),
    ),
  ].join('\r\n');
}
