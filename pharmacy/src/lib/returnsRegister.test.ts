import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const source = readFileSync(new URL('../app/(app)/returns/page.tsx', import.meta.url), 'utf8');

describe('Returns register', () => {
  // QA P10: "Adjust against due · ₹Y paid back" never said the ₹Y went by UPI.
  it('says how the money paid back went, from the payouts the list returns', () => {
    const cell = source.slice(source.indexOf("id: 'refund'"), source.indexOf("id: 'taxableValue'"));
    assert.match(cell, /paidBackText\(row\)/);
    assert.match(source, /paidBackMethods\?: string\[\]/);
  });

  // A later refund no longer overwrites the note's own method, so the GST
  // notes list names the paid-back method(s) from the payouts, as the
  // register does, rather than the method the note was settled by.
  it('names the paid-back method on the GST credit notes list', () => {
    const notes = readFileSync(new URL('../app/(app)/gst/notes/page.tsx', import.meta.url), 'utf8');
    const cell = notes.slice(notes.indexOf("id: 'refunded'"), notes.indexOf("id: 'outstanding'"));
    assert.match(cell, /note\.paidBackMethods\?\.length \? note\.paidBackMethods\.join\(' \+ '\) : note\.refundMethod/);
  });

  // QA P9: the server now refuses a rejection without a reason; the screen
  // still asks for one first and sends nothing when it is left blank.
  it('asks why before a write-off is rejected', () => {
    assert.match(source, /window\.prompt\('Why is this write-off rejected\?'\)/);
    assert.match(source, /if \(!approve && !reason\?\.trim\(\)\) return;/);
  });
});
