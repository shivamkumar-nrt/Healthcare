export type CurrencyAmount = {
  amount: number;
  currency?: string | null;
};

const DEFAULT_CURRENCY = "INR";
const INR_LOCALE = "en-IN";
const DEFAULT_LOCALE = "en-US";

function sanitizeAmount(amount: number): number {
  return Number.isFinite(amount) ? amount : 0;
}

function resolveFractionDigits(amount: number): number {
  return Number.isInteger(amount) ? 0 : 2;
}

export function normalizeCurrencyCode(currency?: string | null): string {
  const normalized = currency?.trim().toUpperCase();
  return normalized && /^[A-Z]{3}$/.test(normalized)
    ? normalized
    : DEFAULT_CURRENCY;
}

function resolveCurrencyLocale(currency: string): string {
  return currency === DEFAULT_CURRENCY ? INR_LOCALE : DEFAULT_LOCALE;
}

export function formatCurrencyAmount(
  amount: number,
  currency?: string | null,
  options: Intl.NumberFormatOptions = {},
): string {
  const safeAmount = sanitizeAmount(amount);
  const fractionDigits = resolveFractionDigits(safeAmount);
  const currencyCode = normalizeCurrencyCode(currency);

  return new Intl.NumberFormat(resolveCurrencyLocale(currencyCode), {
    style: "currency",
    currency: currencyCode,
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
    ...options,
  }).format(safeAmount);
}

export function formatCurrencySummary(
  amounts: CurrencyAmount[],
  options: Intl.NumberFormatOptions = {},
): string {
  if (!amounts.length) {
    return formatCurrencyAmount(0, DEFAULT_CURRENCY, options);
  }

  const grouped = amounts.reduce<Map<string, number>>((totals, entry) => {
    const currency = normalizeCurrencyCode(entry.currency);
    const nextTotal = (totals.get(currency) ?? 0) + sanitizeAmount(entry.amount);
    totals.set(currency, nextTotal);
    return totals;
  }, new Map<string, number>());

  const entries = [...grouped.entries()].sort(([left], [right]) =>
    left.localeCompare(right),
  );

  if (entries.length === 1) {
    const [currency, total] = entries[0];
    return formatCurrencyAmount(total, currency, options);
  }

  return entries
    .map(([currency, total]) =>
      formatCurrencyAmount(total, currency, {
        ...options,
        currencyDisplay: "code",
      }),
    )
    .join(" + ");
}
