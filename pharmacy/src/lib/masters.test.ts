import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  COMMON_MASTERS,
  MASTER_FAMILIES,
  MASTER_KIND_META,
  RETIRED_KINDS,
  childLabel,
  describeUnit,
  detailsBody,
  detailsForm,
  detailsProblems,
  familyOf,
  fillFromGstin,
  isPackUnit,
  kindHasDetails,
  masterTreeRows,
  missingCommon,
  packBaseChoices,
  packSentence,
  unitInBasic,
  kindFromQuery,
  parentKindOf,
  unitConversionProblem,
  likelyDuplicates,
  masterKindMeta,
  mergeTargets,
  retireRefusal,
  selfNests,
} from './masters';
import type { MasterRecord } from './pharmacyApi';

const record = (over: Partial<MasterRecord> = {}): MasterRecord => ({
  id: 'r1',
  kind: 'manufacturer',
  name: 'Sun Pharma',
  code: null,
  description: null,
  parentId: null,
  parentName: null,
  manufacturerId: null,
  manufacturerName: null,
  unitMeasure: null,
  baseUnitId: null,
  baseUnitName: null,
  factorToBase: null,
  sortOrder: 0,
  isSystem: false,
  isActive: true,
  mergedIntoId: null,
  mergedIntoName: null,
  details: null,
  itemCount: 0,
  ...over,
});

describe('the master lists', () => {
  it('covers every kind the API knows, each with its own words', () => {
    assert.equal(MASTER_KIND_META.length, 10);
    const titles = new Set(MASTER_KIND_META.map((meta) => meta.title));
    assert.equal(titles.size, 10);
  });

  it('nests only where a tree means something', () => {
    assert.equal(masterKindMeta('category').nests, true);
    assert.equal(masterKindMeta('unit').nests, false);
  });

  it("carries §10's chain: a division under a manufacturer, a brand under a division", () => {
    assert.equal(masterKindMeta('division').nests, true);
    assert.equal(masterKindMeta('brand').nests, true);
    assert.equal(masterKindMeta('manufacturer').nests, false);
  });
});

describe('retiring a record', () => {
  it('allows an ordinary one, even when items use it', () => {
    // Switching off a discontinued brand should hide it from new items and
    // leave the ones already filed under it alone.
    assert.equal(retireRefusal(record({ itemCount: 40 })), null);
  });

  it('refuses a unit that came with the module', () => {
    const refusal = retireRefusal(record({ kind: 'unit', isSystem: true }));
    assert.match(String(refusal), /Rename it/);
  });

  it('says where a merged record went', () => {
    const refusal = retireRefusal(
      record({ mergedIntoId: 'r2', mergedIntoName: 'Sun Pharma' }),
    );
    assert.match(String(refusal), /Sun Pharma/);
  });
});

describe('choosing what to merge into', () => {
  it('offers the busiest survivor first', () => {
    const loser = record({ id: 'a', name: 'Sun Pharmaceutical' });
    const targets = mergeTargets(loser, [
      loser,
      record({ id: 'b', name: 'Sun Pharma', itemCount: 12 }),
      record({ id: 'c', name: 'Cipla Ltd', itemCount: 30 }),
    ]);

    assert.deepEqual(
      targets.map((target) => target.id),
      ['c', 'b'],
    );
  });

  it('never offers itself, another list, or something already merged', () => {
    const loser = record({ id: 'a' });
    const targets = mergeTargets(loser, [
      loser,
      record({ id: 'b', kind: 'brand' }),
      record({ id: 'c', mergedIntoId: 'b' }),
    ]);

    assert.deepEqual(targets, []);
  });
});

describe('spotting names that look alike', () => {
  it('pairs up spellings that differ only by punctuation or case', () => {
    const pairs = likelyDuplicates([
      record({ id: 'a', name: 'Sun Pharma' }),
      record({ id: 'b', name: 'sun pharma.' }),
      record({ id: 'c', name: 'Cipla Ltd' }),
    ]);

    assert.equal(pairs.length, 1);
    assert.deepEqual(
      pairs[0].map((entry) => entry.id),
      ['a', 'b'],
    );
  });

  it('leaves genuinely different names alone', () => {
    const pairs = likelyDuplicates([
      record({ id: 'a', name: 'Sun Pharma' }),
      record({ id: 'b', name: 'Sun Pharmaceutical' }),
    ]);

    // These two probably are the same company, and a person should decide
    // that — guessing it here would merge names nobody asked about.
    assert.deepEqual(pairs, []);
  });

  it('ignores a record that has already been merged away', () => {
    const pairs = likelyDuplicates([
      record({ id: 'a', name: 'Sun Pharma' }),
      record({ id: 'b', name: 'sun pharma', mergedIntoId: 'a' }),
    ]);

    assert.deepEqual(pairs, []);
  });
});

describe('describing a unit', () => {
  it('shows what a pack unit holds by default', () => {
    assert.equal(
      describeUnit(
        record({
          kind: 'unit',
          name: 'Strip',
          baseUnitName: 'Tablet',
          factorToBase: 10,
        }),
      ),
      'Strip — 10 Tablet',
    );
  });

  it('shows a base unit as just its name', () => {
    assert.equal(describeUnit(record({ kind: 'unit', name: 'Tablet' })), 'Tablet');
  });
});

describe('master families', () => {
  it('files every list under exactly one menu entry', () => {
    const filed = MASTER_FAMILIES.flatMap((family) => family.kinds);
    assert.equal(new Set(filed).size, filed.length);
    assert.deepEqual(
      [...filed].sort(),
      MASTER_KIND_META.map((meta) => meta.kind)
        .filter((kind) => !(kind in RETIRED_KINDS))
        .sort(),
    );
    for (const family of MASTER_FAMILIES) assert.equal(family.kinds[0], family.lead);
  });

  it('finds the family of a tab and falls back to categories', () => {
    assert.equal(familyOf('division').lead, 'manufacturer');
    assert.equal(familyOf('brand').lead, 'manufacturer');
    assert.equal(familyOf('salt').lead, 'category');
    assert.equal(familyOf('dosage-form').lead, 'category');
    assert.equal(familyOf('unit').lead, 'category');
    assert.equal(familyOf('nonsense').lead, 'category');
    assert.equal(familyOf(null).lead, 'category');
  });

  it('trusts a query value only when it names a list', () => {
    assert.equal(kindFromQuery('brand'), 'brand');
    // Salt groups are no longer a screen; an old link opens salts.
    assert.equal(kindFromQuery('salt-group'), 'salt');
    assert.equal(kindFromQuery('DROP TABLE'), 'category');
    assert.equal(kindFromQuery(null), 'category');
  });

  it('draws a parent from the list the §10 chain names', () => {
    assert.equal(parentKindOf('division'), 'manufacturer');
    assert.equal(parentKindOf('brand'), 'division');
    assert.equal(parentKindOf('category'), 'category');
    assert.equal(parentKindOf('salt-group'), 'salt-group');
    assert.equal(parentKindOf('manufacturer'), null);
    assert.equal(parentKindOf('unit'), null);
  });
});

describe('unit conversion form', () => {
  it('lets a base unit through with neither field', () => {
    assert.equal(unitConversionProblem('', ''), null);
  });

  it('asks for both halves of a pack unit', () => {
    assert.match(unitConversionProblem('', '10') ?? '', /Choose the unit/);
    assert.match(unitConversionProblem('u1', '') ?? '', /how many/);
    assert.match(unitConversionProblem('u1', '0') ?? '', /above zero/);
    assert.match(unitConversionProblem('u1', 'ten') ?? '', /above zero/);
    assert.match(unitConversionProblem('u1', '1.23456') ?? '', /four decimal/);
    assert.equal(unitConversionProblem('u1', '10'), null);
    assert.equal(unitConversionProblem('u1', '2.5'), null);
  });
});

describe("a manufacturer's company details", () => {
  it('only manufacturers carry them', () => {
    assert.equal(kindHasDetails('manufacturer'), true);
    assert.equal(kindHasDetails('brand'), false);
    assert.equal(kindHasDetails('unit'), false);
  });

  it('asks for nothing: an empty form has no problems and sends null', () => {
    const form = detailsForm(null);
    assert.deepEqual(detailsProblems(form), {});
    assert.equal(detailsBody(form), null);
  });

  it('round-trips what is on file', () => {
    const form = detailsForm({ gstin: '24AADCS3124K1ZN', city: 'Vadodara' });
    assert.equal(form.gstin, '24AADCS3124K1ZN');
    assert.equal(form.pan, '');
    assert.deepEqual(detailsBody(form), { gstin: '24AADCS3124K1ZN', city: 'Vadodara' });
  });

  it('sends ids in capitals and trims everything', () => {
    const form = { ...detailsForm(null), gstin: ' 24aadcs3124k1zn ', city: ' Vadodara ' };
    assert.deepEqual(detailsBody(form), { gstin: '24AADCS3124K1ZN', city: 'Vadodara' });
  });

  it('accepts well-formed particulars', () => {
    const form = {
      ...detailsForm(null),
      gstin: '24AADCS3124K1ZN',
      pan: 'aadcs3124k',
      tin: '24071200123',
      cin: 'L24230GJ1993PLC019050',
      phone: '+91 22 4324 4324',
      email: 'accounts@sunpharma.com',
      pincode: '390020',
    };
    assert.deepEqual(detailsProblems(form), {});
  });

  it('names each malformed field', () => {
    const problems = detailsProblems({
      ...detailsForm(null),
      gstin: '24AADCS3124K1Z',
      pan: 'AADCS3124',
      cin: 'X24230GJ1993PLC019050',
      phone: 'call me',
      email: 'not-an-email',
      pincode: '012345',
    });
    assert.deepEqual(Object.keys(problems).sort(), ['cin', 'email', 'gstin', 'pan', 'phone', 'pincode']);
  });

  it('refuses a PAN that is not the one inside the GSTIN', () => {
    const problems = detailsProblems({
      ...detailsForm(null),
      gstin: '24AADCS3124K1ZN',
      pan: 'AAACS3124K',
    });
    assert.match(problems.pan ?? '', /AADCS3124K/);
  });

  it('fills PAN and state from a complete GSTIN, leaving typed values alone', () => {
    const filled = fillFromGstin({ ...detailsForm(null), gstin: '24aadcs3124k1zn' });
    assert.equal(filled.pan, 'AADCS3124K');
    assert.equal(filled.stateCode, '24');

    const kept = fillFromGstin({
      ...detailsForm(null),
      gstin: '24AADCS3124K1ZN',
      pan: 'typed',
      stateCode: '27',
    });
    assert.equal(kept.pan, 'typed');
    assert.equal(kept.stateCode, '27');

    const partial = fillFromGstin({ ...detailsForm(null), gstin: '24AADCS' });
    assert.equal(partial.pan, '');
  });
});

describe('packs and basic units', () => {
  const tablet = record({ id: 'tab', kind: 'unit', name: 'Tablet', unitMeasure: 'count' });
  const strip = record({
    id: 'strip',
    kind: 'unit',
    name: 'Strip',
    unitMeasure: 'count',
    baseUnitId: 'tab',
    baseUnitName: 'Tablet',
    factorToBase: 10,
  });
  const box = record({
    id: 'box',
    kind: 'unit',
    name: 'Box',
    unitMeasure: 'count',
    baseUnitId: 'strip',
    baseUnitName: 'Strip',
    factorToBase: 10,
  });
  const all = [tablet, strip, box];

  it('tells a pack from a basic unit', () => {
    assert.equal(isPackUnit(strip), true);
    assert.equal(isPackUnit(tablet), false);
  });

  it('reads a pack as one sentence, with the basic count for a pack of packs', () => {
    assert.equal(packSentence(strip, all), '1 Strip = 10 Tablet');
    assert.equal(packSentence(box, all), '1 Box = 10 Strip (100 Tablet)');
    assert.equal(packSentence(tablet, all), null);
  });

  it('works out the basic count down the chain, and gives up on a loop', () => {
    assert.deepEqual(unitInBasic(box, all), { quantity: 100, unitName: 'Tablet' });
    const loopA = record({ id: 'a', kind: 'unit', name: 'A', baseUnitId: 'b', baseUnitName: 'B', factorToBase: 2 });
    const loopB = record({ id: 'b', kind: 'unit', name: 'B', baseUnitId: 'a', baseUnitName: 'A', factorToBase: 2 });
    assert.equal(unitInBasic(loopA, [loopA, loopB]), null);
  });

  it('never offers a pack itself, or a pack built on it, as what it holds', () => {
    assert.deepEqual(
      packBaseChoices('strip', all).map((unit) => unit.id),
      ['tab'],
    );
    assert.deepEqual(
      packBaseChoices(null, all).map((unit) => unit.id),
      ['tab', 'strip', 'box'],
    );
  });
});

describe('categories as a tree', () => {
  const rows = [
    record({ id: 'skin', kind: 'category', name: 'Skin care' }),
    record({ id: 'sun', kind: 'category', name: 'Sunscreens', parentId: 'skin' }),
    record({ id: 'spf', kind: 'category', name: 'SPF 50', parentId: 'sun' }),
    record({ id: 'tabs', kind: 'category', name: 'Tablets' }),
    record({ id: 'lost', kind: 'category', name: 'Orphan', parentId: 'gone' }),
  ];
  const ids = (list: ReturnType<typeof masterTreeRows>) =>
    list.map((row) => `${row.record.id}:${row.depth}`);

  it('only self-nesting, live lists are trees', () => {
    assert.equal(selfNests('category'), true);
    assert.equal(selfNests('therapeutic-class'), true);
    assert.equal(selfNests('salt-group'), false);
    assert.equal(selfNests('brand'), false);
    assert.equal(childLabel('category'), 'sub-category');
    assert.equal(childLabel('therapeutic-class'), 'sub-class');
  });

  it('puts children under parents and an orphan at the top', () => {
    assert.deepEqual(ids(masterTreeRows(rows, new Set(), '')), [
      'skin:0',
      'sun:1',
      'spf:2',
      'tabs:0',
      'lost:0',
    ]);
  });

  it('hides everything beneath a collapsed row', () => {
    assert.deepEqual(ids(masterTreeRows(rows, new Set(['skin']), '')), ['skin:0', 'tabs:0', 'lost:0']);
    assert.deepEqual(ids(masterTreeRows(rows, new Set(['sun']), '')), [
      'skin:0',
      'sun:1',
      'tabs:0',
      'lost:0',
    ]);
  });

  it('shows a search match with its parents even when collapsed', () => {
    const found = masterTreeRows(rows, new Set(['skin']), 'spf');
    assert.deepEqual(ids(found), ['skin:0', 'sun:1', 'spf:2']);
    assert.ok(found.every((row) => row.isOpen));
  });
});

describe('quick start', () => {
  it('offers the usual entries the list does not have yet', () => {
    const missing = missingCommon('dosage-form', [
      record({ kind: 'dosage-form', name: 'tablet ' }),
    ]);
    assert.ok(!missing.includes('Tablet'));
    assert.ok(missing.includes('Capsule'));
  });

  it('preselects only names it offers, and offers nothing for other lists', () => {
    for (const common of Object.values(COMMON_MASTERS)) {
      for (const name of common?.preselected ?? []) assert.ok(common?.names.includes(name), name);
    }
    assert.deepEqual(missingCommon('brand', []), []);
  });
});
