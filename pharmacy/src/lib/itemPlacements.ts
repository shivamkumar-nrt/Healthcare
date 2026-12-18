/**
 * The shelves one item stands on in a branch - the pure half of the Shelves
 * dialog on Inventory > Rack / Location.
 *
 * A branch can keep an item on several shelves (overflow in the store room),
 * one of them primary: the one a picker is sent to first. Stock is not split
 * by shelf - balances carry no shelf - so the rack view shows the branch's
 * whole stock on each of those shelves and flags it as split.
 */

import type { ItemPlacement, PlacementWriteRow } from './api/placementsApi';

export interface ShelfChoice {
  id: string;
  fullCode: string;
  name: string;
  isRefrigerated: boolean;
  isActive: boolean;
}

/** What the dialog is editing: the chosen shelves in order, and the primary. */
export interface PlacementDraft {
  selected: string[];
  primaryId: string | null;
}

export function draftFromPlacements(placements: readonly ItemPlacement[]): PlacementDraft {
  const ordered = [...placements].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  return {
    selected: ordered.map((placement) => placement.storageLocationId),
    primaryId: ordered.find((placement) => placement.isPrimary)?.storageLocationId ?? ordered[0]?.storageLocationId ?? null,
  };
}

/** Tick or untick a shelf. The first shelf ticked, or the survivor of an untick, becomes primary. */
export function togglePlacement(draft: PlacementDraft, shelfId: string): PlacementDraft {
  if (draft.selected.includes(shelfId)) {
    const selected = draft.selected.filter((id) => id !== shelfId);
    return {
      selected,
      primaryId: draft.primaryId === shelfId ? (selected[0] ?? null) : draft.primaryId,
    };
  }
  return {
    selected: [...draft.selected, shelfId],
    primaryId: draft.primaryId ?? shelfId,
  };
}

/** Make a shelf primary, ticking it if it was not. */
export function setPrimaryPlacement(draft: PlacementDraft, shelfId: string): PlacementDraft {
  return {
    selected: draft.selected.includes(shelfId) ? draft.selected : [...draft.selected, shelfId],
    primaryId: shelfId,
  };
}

/** The PUT body's `locations`: exactly one primary whenever anything is chosen. */
export function placementPayload(draft: PlacementDraft): PlacementWriteRow[] {
  const primaryId = draft.primaryId && draft.selected.includes(draft.primaryId) ? draft.primaryId : draft.selected[0];
  return draft.selected.map((storageLocationId) => ({
    storageLocationId,
    isPrimary: storageLocationId === primaryId,
  }));
}

/**
 * Shelves offered in the dialog: the branch's live nodes, plus any retired one
 * the item already stands on (it can be kept or removed, not newly chosen).
 * A cold-chain item is offered only refrigerated shelves, as the server
 * refuses the rest.
 */
export function shelfChoices(
  nodes: readonly ShelfChoice[],
  options: { current: readonly string[]; coldChainOnly: boolean },
): ShelfChoice[] {
  const current = new Set(options.current);
  return nodes.filter(
    (node) =>
      (node.isActive || current.has(node.id)) && (!options.coldChainOnly || node.isRefrigerated || current.has(node.id)),
  );
}

/** "Split across 3 shelves" for an item on more than one shelf, else null. */
export function splitLabel(item: { shelfCount?: number; splitAcrossShelves?: boolean }): string | null {
  const count = item.shelfCount ?? 0;
  if (!item.splitAcrossShelves || count < 2) return null;
  return `Split across ${count} shelves`;
}
