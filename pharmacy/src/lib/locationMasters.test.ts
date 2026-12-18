import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  budgetProblem,
  budgetText,
  COMMON_EXPENSE_HEADS,
  EXPENSE_KIND,
  missingExpenseHeads,
  splitExpenseHeads,
  canNestStorage,
  EXPENSE_GROUPS,
  nextStorageType,
  storageCodeProblem,
  storageParentChoices,
  storageRows,
  suggestStorageCode,
  temperatureBandProblem,
  visibleStorageRows,
} from './locationMasters';
import type { StorageNode } from './pharmacyApi';

const node = (over: Partial<StorageNode> & Pick<StorageNode, 'id'>): StorageNode => ({
  branchId: 'b1',
  parentId: null,
  nodeType: 'Room',
  code: over.id.toUpperCase(),
  fullCode: over.id.toUpperCase(),
  name: over.id,
  isRefrigerated: false,
  minCelsius: null,
  maxCelsius: null,
  isActive: true,
  notes: null,
  ...over,
});

describe('storage nesting', () => {
  it('lets only a room stand alone', () => {
    assert.equal(canNestStorage('Room', null), true);
    assert.equal(canNestStorage('Rack', null), false);
    assert.equal(canNestStorage('Bin', null), false);
  });

  it('allows skipping a level but never going back up', () => {
    assert.equal(canNestStorage('Rack', 'Room'), true);
    assert.equal(canNestStorage('Shelf', 'Room'), true);
    assert.equal(canNestStorage('Bin', 'Rack'), true);
    assert.equal(canNestStorage('Shelf', 'Bin'), false);
    assert.equal(canNestStorage('Rack', 'Rack'), false);
    assert.equal(canNestStorage('Room', 'Room'), false);
  });

  it('offers parents in the same branch, never itself or its own children', () => {
    const nodes = [
      node({ id: 'room' }),
      node({ id: 'rack', nodeType: 'Rack', parentId: 'room' }),
      node({ id: 'shelf', nodeType: 'Shelf', parentId: 'rack' }),
      node({ id: 'other', branchId: 'b2' }),
      node({ id: 'retired', isActive: false }),
    ];
    assert.deepEqual(
      storageParentChoices(nodes, 'Shelf', 'b1').map((n) => n.id),
      ['room', 'rack'],
    );
    assert.deepEqual(
      storageParentChoices(nodes, 'Rack', 'b1', 'rack').map((n) => n.id),
      ['room'],
    );
    // A room moved nowhere has no parents on offer at all.
    assert.deepEqual(storageParentChoices(nodes, 'Room', 'b1'), []);
  });
});

describe('storage rows', () => {
  it('puts each child under its parent and keeps sibling order', () => {
    const nodes = [
      node({ id: 'a' }),
      node({ id: 'b' }),
      node({ id: 'a1', nodeType: 'Rack', parentId: 'a' }),
      node({ id: 'a1s', nodeType: 'Shelf', parentId: 'a1' }),
      node({ id: 'a2', nodeType: 'Rack', parentId: 'a' }),
    ];
    assert.deepEqual(
      storageRows(nodes).map((row) => `${row.node.id}:${row.depth}`),
      ['a:0', 'a1:1', 'a1s:2', 'a2:1', 'b:0'],
    );
  });

  it('shows an orphan at the top rather than dropping it', () => {
    const rows = storageRows([node({ id: 'lost', nodeType: 'Shelf', parentId: 'gone' })]);
    assert.deepEqual(rows.map((row) => `${row.node.id}:${row.depth}`), ['lost:0']);
  });
});

describe('storage form checks', () => {
  it('accepts the codes the API accepts', () => {
    assert.equal(storageCodeProblem('R3'), null);
    assert.equal(storageCodeProblem('S2.1'), null);
    assert.match(storageCodeProblem('') ?? '', /required/);
    assert.match(storageCodeProblem('R3-S2') ?? '', /hyphen/);
    assert.match(storageCodeProblem('x'.repeat(21)) ?? '', /20/);
  });

  it('wants both ends of a cold band, in order', () => {
    assert.equal(temperatureBandProblem('', ''), null);
    assert.equal(temperatureBandProblem('2', '8'), null);
    assert.match(temperatureBandProblem('2', '') ?? '', /both/);
    assert.match(temperatureBandProblem('8', '2') ?? '', /below/);
    assert.match(temperatureBandProblem('-50', '8') ?? '', /-40 and 60/);
    assert.match(temperatureBandProblem('a', '8') ?? '', /numbers/);
  });
});

describe('expense heads', () => {
  it('books expenses to the two expense groups only', () => {
    assert.deepEqual([...EXPENSE_GROUPS].sort(), ['Direct Expenses', 'Indirect Expenses']);
  });

  it('treats a budget as optional, but a real one needs an amount and a period', () => {
    assert.equal(budgetProblem('', ''), null);
    assert.equal(budgetProblem('5000', 'Monthly'), null);
    assert.match(budgetProblem('0', 'Monthly') ?? '', /above zero/);
    assert.match(budgetProblem('12.345', 'Monthly') ?? '', /two decimal/);
    assert.match(budgetProblem('5000', '') ?? '', /monthly, quarterly or yearly/);
  });
});

describe('guided add', () => {
  it('adds the next level down, and nothing inside a bin', () => {
    assert.equal(nextStorageType(null), 'Room');
    assert.equal(nextStorageType('Room'), 'Rack');
    assert.equal(nextStorageType('Rack'), 'Shelf');
    assert.equal(nextStorageType('Shelf'), 'Bin');
    assert.equal(nextStorageType('Bin'), null);
  });

  it('suggests the next free code among siblings only', () => {
    const nodes = [
      node({ id: 'a' }),
      node({ id: 'r1', code: 'R1', nodeType: 'Rack', parentId: 'a' }),
      node({ id: 'r4', code: 'r4', nodeType: 'Rack', parentId: 'a', isActive: false }),
      node({ id: 'x', code: 'R9', nodeType: 'Rack', parentId: 'other' }),
      node({ id: 'y', code: 'R7', nodeType: 'Rack', parentId: 'a', branchId: 'b2' }),
    ];
    assert.equal(suggestStorageCode(nodes, 'b1', 'a', 'Rack'), 'R5');
    assert.equal(suggestStorageCode(nodes, 'b1', 'r1', 'Shelf'), 'S1');
    assert.equal(suggestStorageCode(nodes, 'b1', null, 'Room'), 'RM1');
  });
});

describe('the location tree', () => {
  const rows = storageRows([
    node({ id: 'a', name: 'Dispensing' }),
    node({ id: 'a1', nodeType: 'Rack', parentId: 'a', name: 'Rack one' }),
    node({ id: 'a1s', nodeType: 'Shelf', parentId: 'a1', name: 'Top shelf' }),
    node({ id: 'b', name: 'Godown' }),
  ]);
  const ids = (list: ReturnType<typeof visibleStorageRows>) => list.map((row) => row.node.id);

  it('shows everything open by default and marks which rows have children', () => {
    const visible = visibleStorageRows(rows, new Set(), '');
    assert.deepEqual(ids(visible), ['a', 'a1', 'a1s', 'b']);
    assert.deepEqual(
      visible.map((row) => row.hasChildren),
      [true, true, false, false],
    );
  });

  it('hides everything beneath a collapsed node', () => {
    assert.deepEqual(ids(visibleStorageRows(rows, new Set(['a']), '')), ['a', 'b']);
    assert.deepEqual(ids(visibleStorageRows(rows, new Set(['a1']), '')), ['a', 'a1', 'b']);
  });

  it('shows a match with its path even inside a collapsed room', () => {
    const visible = visibleStorageRows(rows, new Set(['a']), 'top');
    assert.deepEqual(ids(visible), ['a', 'a1', 'a1s']);
    assert.ok(visible.every((row) => row.isOpen));
  });
});

describe('expense heads in plain words', () => {
  it('names both groups for someone who does not keep the books', () => {
    assert.equal(EXPENSE_KIND['Indirect Expenses'].title, 'Running costs');
    assert.equal(EXPENSE_KIND['Direct Expenses'].title, 'Stock buying costs');
  });

  it('offers only the common heads not already there, whatever the case', () => {
    const missing = missingExpenseHeads([{ name: 'rent ' }, { name: 'ELECTRICITY' }]).map((head) => head.name);
    assert.ok(!missing.includes('Rent'));
    assert.ok(!missing.includes('Electricity'));
    assert.ok(missing.includes('Salaries & Wages'));
    assert.ok(COMMON_EXPENSE_HEADS.every((head) => EXPENSE_GROUPS.includes(head.group)));
  });

  it('keeps built-in heads apart from the clinic own, by group', () => {
    const split = splitExpenseHeads([
      { id: 'a', group: 'Indirect Expenses', isSystem: false },
      { id: 'b', group: 'Direct Expenses', isSystem: false },
      { id: 'c', group: 'Indirect Expenses', isSystem: true },
    ]);
    assert.deepEqual(split.own.map((part) => part.rows.map((row) => row.id)), [['a'], ['b']]);
    assert.deepEqual(split.builtIn.map((row) => row.id), ['c']);
  });

  it('reads a budget as an amount per period', () => {
    const rupees = (n: number) => `Rs ${n}`;
    assert.equal(budgetText(25000, 'Monthly', rupees), 'Rs 25000 / month');
    assert.equal(budgetText(9000, 'Quarterly', rupees), 'Rs 9000 / quarter');
    assert.equal(budgetText(null, 'Monthly', rupees), null);
  });
});
