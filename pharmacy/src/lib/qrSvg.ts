import QRCode from 'qrcode';

/**
 * A QR code as one SVG path in module units, with a two-module quiet zone.
 *
 * Drawn synchronously, unlike the library's data-URL helpers, so it is in the
 * markup the moment a bill renders: the print window and the PDF capture
 * both read the page straight away and would otherwise catch it blank.
 */
export function qrSvgPath(value: string): { size: number; path: string } {
  const { modules } = QRCode.create(value, { errorCorrectionLevel: 'M' });
  const quiet = 2;
  const parts: string[] = [];
  for (let row = 0; row < modules.size; row += 1) {
    for (let column = 0; column < modules.size; column += 1) {
      if (modules.get(row, column)) {
        parts.push(`M${column + quiet} ${row + quiet}h1v1h-1z`);
      }
    }
  }
  return { size: modules.size + quiet * 2, path: parts.join('') };
}
