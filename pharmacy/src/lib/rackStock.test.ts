import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  filterRackRows,
  placedByLabel,
  rackCsvFileName,
  rackItemsCsv,
  rackNodesCsv,
  rackStockRows,
  type RackStockItem,
  type RackStockNode,
} from './rackStock';

const node = (over: Partial<RackStockNode> & Pick<RackStockNode, 'id'>): RackStockNode => ({
  parentId: null,
  branchId: 'b1',
  nodeType: 'Room',
  code: over.id.toUpperCase(),
  fullCode: over.id.toUpperCase(),
  name: over.id,
  isActive: true,
  itemCount: 0,
  stockQty: 0,
  ...over,
});

const item = (over: Partial<RackStockItem> = {}): RackStockItem => ({
  medicineId: 'm1',
  name: 'Paracetamol 500',
  code: 'PCM',
  strength: '500mg',
  storageLocationId: 's1',
  storageFullCode: 'DW1-R1-S1',
  storageName: 'Shelf 1',
  placedBy: 'shelf',
  rackLocation: null,
  stockQty: 12,
  stockValue: 30,
  batches: 2,
  ...over,
});

const tree = [
  node({ id: 'room', fullCode: 'DW1', name: 'Dispensing' }),
  node({ id: 'rack', parentId: 'room', nodeType: 'Rack', fullCode: 'DW1-R1', name: 'Rack one' }),
  node({ id: 'shelf', parentId: 'rack', nodeType: 'Shelf', fullCode: 'DW1-R1-S1', name: 'Top shelf' }),
  node({ id: 'store', fullCode: 'ST1', name: 'Store room' }),
];

describe('rackStockRows', () => {
  it('indents each node under its parent', () => {
    assert.deepEqual(
      rackStockRows(tree).map((row) => [row.node.id, row.depth]),
      [
        ['room', 0],
        ['rack', 1],
        ['shelf', 2],
        ['store', 0],
      ],
    );
  });

  it('shows a node whose parent was left out at the top', () => {
    const rows = rackStockRows([node({ id: 'orphan', parentId: 'retired-room' })]);
    assert.deepEqual(rows.map((row) => row.depth), [0]);
  });
});

describe('filterRackRows', () => {
  it('keeps the ancestors of a match', () => {
    const rows = filterRackRows(rackStockRows(tree), 'top shelf');
    assert.deepEqual(
      rows.map((row) => row.node.id),
      ['room', 'rack', 'shelf'],
    );
  });

  it('returns everything for a blank search', () => {
    assert.equal(filterRackRows(rackStockRows(tree), '  ').length, 4);
  });
});

describe('rack CSV', () => {
  it('writes the value column only with the costs permission', () => {
    const rows = rackStockRows([node({ id: 'room', fullCode: 'DW1', itemCount: 2, stockQty: 9, stockValue: 45 })]);
    assert.equal(
      rackNodesCsv(rows, { includeCosts: true }),
      'Code,Name,Type,Status,Items,Units,Value at cost\r\nDW1,room,Room,Active,2,9,45',
    );
    assert.equal(
      rackNodesCsv(rows, { includeCosts: false }),
      'Code,Name,Type,Status,Items,Units\r\nDW1,room,Room,Active,2,9',
    );
  });

  it('leaves the value blank when the API withheld it', () => {
    const rows = rackStockRows([node({ id: 'room', fullCode: 'DW1' })]);
    assert.match(rackNodesCsv(rows, { includeCosts: true }), /,0,0,$/);
  });

  it('marks unplaced items and typed racks', () => {
    const csv = rackItemsCsv(
      [
        item(),
        item({
          medicineId: 'm2',
          name: 'Loose, item',
          storageFullCode: null,
          placedBy: null,
          rackLocation: 'by the door',
          stockValue: undefined,
        }),
      ],
      { includeCosts: true },
    );
    const lines = csv.split('\r\n');
    assert.equal(lines[0], 'Item,Code,Strength,Location,Placed by,Typed rack,Batches,Units,Value at cost');
    assert.equal(lines[1], 'Paracetamol 500,PCM,500mg,DW1-R1-S1,Assigned,,2,12,30');
    assert.equal(lines[2], '"Loose, item",PCM,500mg,Unplaced,,by the door,2,12,');
  });
});

describe('labels', () => {
  it('names how an item was placed', () => {
    assert.equal(placedByLabel('shelf'), 'Assigned');
    assert.equal(placedByLabel('rackText'), 'Typed rack');
    assert.equal(placedByLabel(null), '');
  });

  it('builds a safe file name', () => {
    assert.equal(rackCsvFileName('DW1-R3'), 'rack-stock-DW1-R3.csv');
    assert.equal(rackCsvFileName(null), 'rack-stock-all.csv');
    assert.equal(rackCsvFileName('Unplaced / legacy'), 'rack-stock-Unplaced-legacy.csv');
  });
});
