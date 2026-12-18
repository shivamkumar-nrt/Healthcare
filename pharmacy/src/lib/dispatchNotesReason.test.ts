import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const source = readFileSync(new URL('../components/StockSupply.tsx', import.meta.url), 'utf8');

describe('Internal Supply dispatch notes', () => {
  it('shows the reason typed at dispatch on the row', () => {
    const table = source.slice(source.indexOf('function DispatchTable('), source.indexOf('function ReceiveModal('));
    assert.match(table, /row\.notes && [\s\S]*?Notes: \{row\.notes\}/);
  });
});
