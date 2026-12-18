/**
 * How the open-vial register talks about what the backend did.
 */

import { countOf } from './format';
import type { VialDrawResult } from './pharmacyApi';

/**
 * What a draw did, in the backend's own terms: which vials, and any it had to
 * open. `unit` is the medicine's sales unit ("ml"); bare when unknown.
 */
export function describeDraw(result: VialDrawResult | null, requested: number, unit = ''): string {
  const draws = result?.draws ?? [];
  if (draws.length === 0 && !(result?.openedVialIds.length ?? 0)) {
    return `Drew ${countOf(requested, unit)}.`;
  }
  const parts = draws.map((draw) => `${countOf(draw.units, unit)} from ${draw.code}`);
  const opened = result?.openedVialIds.length ?? 0;
  if (opened > 0) parts.push(`opened ${opened} new vial${opened === 1 ? '' : 's'}`);
  return `Drew ${parts.join(', ')}.`;
}
