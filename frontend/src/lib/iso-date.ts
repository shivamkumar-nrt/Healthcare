/**
 * Today, as the string an `<input type="date">` speaks.
 *
 * `YYYY-MM-DD` built from the LOCAL calendar, never from `toISOString()`. That
 * method converts to UTC first, so for anyone east of Greenwich it returns
 * yesterday's date through the early hours — an Indian clinic opening at 9am
 * would be fine, but the same code at 4am would cap a date picker a day short.
 * The parts are read off the local date instead, which is the same calendar the
 * picker itself is showing.
 *
 * Lifted here because two screens had already written it out and a third wanted
 * it. Compared as strings, which works because `YYYY-MM-DD` sorts
 * lexicographically in date order — that is the format's whole point.
 */
export function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = `${now.getMonth() + 1}`.padStart(2, "0");
  const day = `${now.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Whether a `YYYY-MM-DD` value is today or earlier.
 *
 * An empty value is "not in the future": whether a date is REQUIRED is a
 * separate question, and answering both here would force every optional date
 * field to either demand a value or write its own check. The caller adds
 * `.min(1, ...)` when it needs one.
 */
export function isNotFutureIsoDate(value: string): boolean {
  return !value.trim() || value.trim() <= getTodayIsoDate();
}
