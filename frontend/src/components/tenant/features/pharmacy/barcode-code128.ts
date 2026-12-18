/**
 * Code 128 as bar widths.
 *
 * A shelf label with the code only printed as text is a label somebody has to
 * read and type; the point of labelling a shelf is that a scanner can settle
 * what was picked without anybody reading anything. So the label needs a real
 * symbology, not a monospace font pretending to be one.
 *
 * Code 128 B rather than a QR code: shelf codes are short, ASCII, and printed
 * on a strip a couple of centimetres tall, which is exactly the shape a linear
 * barcode wants and exactly the shape a QR code does not. Every warehouse
 * scanner reads it out of the box.
 *
 * Rendered as widths rather than as SVG here so the same encoding can back a
 * label sheet, a canvas, and a test that checks the check digit without
 * parsing markup.
 */

/**
 * The 107 symbols, as bar/space run lengths.
 *
 * Index is the code value; each entry is six digits, alternating bar then
 * space, summing to 11 modules.
 */
const PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213',
  '122312', '132212', '221213', '221312', '231212', '112232', '122132',
  '122231', '113222', '123122', '123221', '223211', '221132', '221231',
  '213212', '223112', '312131', '311222', '321122', '321221', '312212',
  '322112', '322211', '212123', '212321', '232121', '111323', '131123',
  '131321', '112313', '132113', '132311', '211313', '231113', '231311',
  '112133', '112331', '132131', '113123', '113321', '133121', '313121',
  '211331', '231131', '213113', '213311', '213131', '311123', '311321',
  '331121', '312113', '312311', '332111', '314111', '221411', '431111',
  '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114',
  '413111', '241112', '134111', '111242', '121142', '121241', '114212',
  '124112', '124211', '411212', '421112', '421211', '212141', '214121',
  '412121', '111143', '111341', '131141', '114113', '114311', '411113',
  '411311', '113141', '114131', '311141', '411131', '211412', '211214',
  '211232', '2331112',
] as const;

const START_B = 104;
const STOP = 106;

/** The printable ASCII range Code 128 B covers, space (32) to DEL−1 (126). */
const MIN_CHAR = 32;
const MAX_CHAR = 126;

export function isEncodableCode128B(value: string): boolean {
  if (!value) return false;
  for (const char of value) {
    const point = char.charCodeAt(0);
    if (point < MIN_CHAR || point > MAX_CHAR) return false;
  }
  return true;
}

/**
 * The modulo-103 check symbol.
 *
 * Weighted by position starting at one, with the start symbol counted once
 * unweighted — this is the part a hand-rolled encoder usually gets wrong, and
 * a wrong check digit fails silently: the bars look right and no scanner
 * beeps.
 */
export function code128Checksum(values: readonly number[]): number {
  const [start, ...rest] = values;
  const weighted = rest.reduce(
    (sum, value, index) => sum + value * (index + 1),
    start,
  );
  return weighted % 103;
}

/**
 * Bar and space widths for a value, starting with a bar.
 *
 * Widths are in modules; the caller decides how wide a module is in pixels or
 * millimetres, because that depends on the printer and not on the data.
 */
export function encodeCode128B(value: string): number[] {
  if (!isEncodableCode128B(value)) {
    throw new Error(
      'Code 128 B encodes printable ASCII only — this value has a character ' +
        'outside that range.',
    );
  }

  const values = [START_B];
  for (const char of value) {
    values.push(char.charCodeAt(0) - MIN_CHAR);
  }
  values.push(code128Checksum(values));
  values.push(STOP);

  return values.flatMap((symbol) =>
    PATTERNS[symbol].split('').map((digit) => Number(digit)),
  );
}

export interface Code128Svg {
  /** Total width in modules, before any scaling. */
  moduleWidth: number;
  /** The `d` attribute of a single path holding every bar. */
  path: string;
}

/**
 * The bars as one SVG path.
 *
 * One path rather than a rect per bar: a sheet of forty labels is a few
 * thousand bars, and forty paths print and reflow noticeably faster than a few
 * thousand elements.
 */
export function code128Path(value: string, height = 100): Code128Svg {
  const widths = encodeCode128B(value);
  const segments: string[] = [];
  let cursor = 0;

  widths.forEach((width, index) => {
    // Even indices are bars, odd are spaces — the pattern table alternates.
    if (index % 2 === 0) {
      segments.push(`M${cursor} 0h${width}v${height}h-${width}z`);
    }
    cursor += width;
  });

  return { moduleWidth: cursor, path: segments.join('') };
}

/**
 * A quiet zone of ten modules either side.
 *
 * The spec asks for ten; leaving it out is the other quiet failure, because
 * the symbol still looks like a barcode and still will not scan when printed
 * flush against a border.
 */
export const CODE128_QUIET_ZONE = 10;
