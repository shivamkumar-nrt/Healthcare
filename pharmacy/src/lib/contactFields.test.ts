import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { contactErrorsFromServer, emailError, isMeaningfulName, phoneDigits, phoneError } from './contactFields';

describe('phoneDigits — a phone field keeps digits only', () => {
  it('drops letters and symbols as they are typed', () => {
    assert.equal(phoneDigits('jgsadhggdsgh'), '');
    assert.equal(phoneDigits('98a76-54 3210'), '9876543210');
    assert.equal(phoneDigits('+91 98765 43210'), '919876543210');
  });

  it('stops at twelve digits', () => {
    assert.equal(phoneDigits('9198765432101234'), '919876543210');
  });
});

describe('phoneError', () => {
  it('lets a blank optional field through', () => {
    assert.equal(phoneError(''), null);
    assert.equal(phoneError('   '), null);
  });

  it('accepts 10 digits or 91 and 10 digits', () => {
    assert.equal(phoneError('9876543210'), null);
    assert.equal(phoneError('919876543210'), null);
  });

  it('refuses a short number or one that is not a number', () => {
    assert.match(phoneError('12345') ?? '', /10-digit/);
    assert.match(phoneError('JHAGJHSDAG', 'Manager phone') ?? '', /^Manager phone/);
  });
});

describe('emailError', () => {
  it('lets a blank optional field through', () => {
    assert.equal(emailError(''), null);
  });

  it('refuses an address without @ or a domain', () => {
    assert.notEqual(emailError('pharmacy.example.com'), null);
    assert.notEqual(emailError('pharmacy@example'), null);
    assert.equal(emailError('pharmacy@example.com'), null);
  });
});

describe('isMeaningfulName', () => {
  it('refuses punctuation alone or a single character', () => {
    assert.equal(isMeaningfulName('.'), false);
    assert.equal(isMeaningfulName(' - '), false);
    assert.equal(isMeaningfulName('A'), false);
  });

  it('accepts a real name', () => {
    assert.equal(isMeaningfulName('IPD Pharmacy'), true);
    assert.equal(isMeaningfulName('P2'), true);
  });
});

// QA 1: the Supplier form was fixed, the other mobile fields were not.
it("every mobile or phone box keeps digits only as it is typed", () => {
  const box = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const pos = box("../components/SalesPOSView.tsx");
  const tablet = box("../app/(app)/pos-tablet/page.tsx");
  const masters = box("../app/(app)/masters/page.tsx");

  assert.match(pos, /phone: phoneDigits\(event\.target\.value\)/);
  assert.match(tablet, /setCustomerMobile\(phoneDigits\(event\.target\.value\)\)/);
  assert.match(masters, /set\('phone'\)\(phoneDigits\(event\.target\.value\)\)/);
});

// QA P24: a supplier's email and phone are refused when another supplier holds
// them; the form puts the server's sentence under the field it is about.
describe('contactErrorsFromServer', () => {
  it('splits a refusal naming both fields onto each field', () => {
    const errors = contactErrorsFromServer(
      'Supplier email a@b.in is already used by Raj (SUP-000001). Supplier phone 9856565689 is already used by Raj (SUP-000001).',
    );
    assert.equal(errors.email, 'Supplier email a@b.in is already used by Raj (SUP-000001).');
    assert.equal(errors.phone, 'Supplier phone 9856565689 is already used by Raj (SUP-000001).');
  });

  it('keeps a supplier name with a full stop in one piece', () => {
    assert.deepEqual(
      contactErrorsFromServer('Supplier phone 9856565689 is already used by Dr. Reddy Agencies (SUP-000004).'),
      { phone: 'Supplier phone 9856565689 is already used by Dr. Reddy Agencies (SUP-000004).' },
    );
  });

  it('maps one field, and nothing for a message about neither', () => {
    assert.deepEqual(contactErrorsFromServer('Email must be a valid email address.'), {
      email: 'Email must be a valid email address.',
    });
    assert.deepEqual(contactErrorsFromServer('Supplier GSTIN already exists.'), {});
  });
});

it('the supplier form shows a duplicate email or phone on the field', () => {
  const modal = readFileSync(new URL('../components/SupplierModal.tsx', import.meta.url), 'utf8');
  assert.match(modal, /contactErrorsFromServer\(/);
  assert.match(modal, /setFieldErrors\(contactErrorsFromServer\(/);
});
