import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { ItemPlacement } from './api/placementsApi';
import {
  draftFromPlacements,
  placementPayload,
  setPrimaryPlacement,
  shelfChoices,
  splitLabel,
  togglePlacement,
  type ShelfChoice,
} from './itemPlacements';

const placement = (storageLocationId: string, isPrimary: boolean): ItemPlacement => ({
  id: `p-${storageLocationId}`,
  branchId: 'b1',
  storageLocationId,
  storageFullCode: storageLocationId.toUpperCase(),
  storageName: storageLocationId,
  isRefrigerated: false,
  isActive: true,
  isPrimary,
  createdAt: '2026-09-24T00:00:00.000Z',
});

const shelf = (id: string, over: Partial<ShelfChoice> = {}): ShelfChoice => ({
  id,
  fullCode: id.toUpperCase(),
  name: id,
  isRefrigerated: false,
  isActive: true,
  ...over,
});

describe('item shelves draft', () => {
  it('starts from the saved shelves, primary first', () => {
    assert.deepEqual(draftFromPlacements([placement('s2', false), placement('s1', true)]), {
      selected: ['s1', 's2'],
      primaryId: 's1',
    });
    assert.deepEqual(draftFromPlacements([]), { selected: [], primaryId: null });
  });

  it('makes the first shelf ticked primary, and hands primary on when it is unticked', () => {
    let draft = togglePlacement({ selected: [], primaryId: null }, 's1');
    draft = togglePlacement(draft, 's2');
    assert.deepEqual(draft, { selected: ['s1', 's2'], primaryId: 's1' });

    draft = togglePlacement(draft, 's1');
    assert.deepEqual(draft, { selected: ['s2'], primaryId: 's2' });

    draft = togglePlacement(draft, 's2');
    assert.deepEqual(draft, { selected: [], primaryId: null });
  });

  it('ticks a shelf when it is made primary', () => {
    assert.deepEqual(setPrimaryPlacement({ selected: ['s1'], primaryId: 's1' }, 's3'), {
      selected: ['s1', 's3'],
      primaryId: 's3',
    });
  });

  it('sends exactly one primary whenever anything is chosen', () => {
    assert.deepEqual(placementPayload({ selected: ['s1', 's2'], primaryId: 's2' }), [
      { storageLocationId: 's1', isPrimary: false },
      { storageLocationId: 's2', isPrimary: true },
    ]);
    // A stale primary falls back to the first shelf.
    assert.deepEqual(placementPayload({ selected: ['s1', 's2'], primaryId: 'gone' }), [
      { storageLocationId: 's1', isPrimary: true },
      { storageLocationId: 's2', isPrimary: false },
    ]);
    assert.deepEqual(placementPayload({ selected: [], primaryId: null }), []);
  });
});

describe('shelfChoices', () => {
  const nodes = [shelf('s1'), shelf('old', { isActive: false }), shelf('fridge', { isRefrigerated: true })];

  it('offers live shelves, and a retired one only while the item is on it', () => {
    assert.deepEqual(
      shelfChoices(nodes, { current: [], coldChainOnly: false }).map((node) => node.id),
      ['s1', 'fridge'],
    );
    assert.deepEqual(
      shelfChoices(nodes, { current: ['old'], coldChainOnly: false }).map((node) => node.id),
      ['s1', 'old', 'fridge'],
    );
  });

  it('offers a cold-chain item only refrigerated shelves', () => {
    assert.deepEqual(
      shelfChoices(nodes, { current: [], coldChainOnly: true }).map((node) => node.id),
      ['fridge'],
    );
  });
});

describe('splitLabel', () => {
  it('names the shelf count only for a split item', () => {
    assert.equal(splitLabel({ shelfCount: 3, splitAcrossShelves: true }), 'Split across 3 shelves');
    assert.equal(splitLabel({ shelfCount: 1, splitAcrossShelves: false }), null);
    assert.equal(splitLabel({}), null);
  });
});
