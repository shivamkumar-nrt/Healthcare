import assert from 'node:assert/strict';
import test from 'node:test';

import {
  EMPTY_USER_FORM,
  buildUserPayload,
  isDoctorRoleName,
  isIndiaPhoneNumber,
  serverErrorsToFields,
  toUserFormValues,
  userDisplayName,
  validateUserForm,
  type UserFormValues,
} from './adminUserForm';

const valid: UserFormValues = {
  ...EMPTY_USER_FORM,
  fullName: 'Asha Rao',
  email: 'asha@clinic.in',
  password: 'Temp#2026',
  roleId: 'role-1',
  branchIds: ['b1', 'b2'],
  primaryBranchId: 'b2',
};

test('a complete form has no errors', () => {
  assert.deepEqual(validateUserForm(valid, { isEditing: false, isDoctor: false }), {});
});

test('create needs a temporary password; edit does not, but a typed one must be 8+', () => {
  const noPassword = { ...valid, password: '' };
  assert.match(validateUserForm(noPassword, { isEditing: false, isDoctor: false }).password ?? '', /required/);
  assert.equal(validateUserForm(noPassword, { isEditing: true, isDoctor: false }).password, undefined);
  assert.match(
    validateUserForm({ ...valid, password: 'short' }, { isEditing: true, isDoctor: false }).password ?? '',
    /8 characters/,
  );
});

test('DTO limits: name length, email, Indian phone, role and branches', () => {
  const errors = validateUserForm(
    { ...valid, fullName: 'A', email: 'nope', phoneNumber: '12345', roleId: '', branchIds: [] },
    { isEditing: false, isDoctor: false },
  );
  assert.ok(errors.fullName);
  assert.ok(errors.email);
  assert.ok(errors.phoneNumber);
  assert.ok(errors.roleId);
  assert.ok(errors.branchIds);
});

test('primary branch must be one of the selected branches', () => {
  const errors = validateUserForm({ ...valid, primaryBranchId: 'b9' }, { isEditing: false, isDoctor: false });
  assert.ok(errors.primaryBranchId);
});

test('doctor roles need the fields the service demands without an onboarding category', () => {
  const errors = validateUserForm(valid, { isEditing: false, isDoctor: true });
  assert.deepEqual(Object.keys(errors).sort(), ['departmentId', 'designation', 'qualification', 'specialization']);
});

test('doctor role names match the backend isDoctorRole', () => {
  assert.equal(isDoctorRoleName('Doctors'), true);
  assert.equal(isDoctorRoleName('Senior doctor'), true);
  assert.equal(isDoctorRoleName('Dermatologist'), true);
  assert.equal(isDoctorRoleName('Pharmacist'), false);
  assert.equal(isDoctorRoleName(null), false);
});

test('Indian phone numbers: 10 digits, or 12 with the 91 prefix', () => {
  assert.equal(isIndiaPhoneNumber('98765 43210'), true);
  assert.equal(isIndiaPhoneNumber('+91 98765 43210'), true);
  assert.equal(isIndiaPhoneNumber('0098765'), false);
});

test('create payload: DTO names, trimmed, empty optionals left out, password and status sent', () => {
  const payload = buildUserPayload({ ...valid, fullName: ' Asha Rao ', designation: '  ' }, false);
  assert.deepEqual(payload, {
    fullName: 'Asha Rao',
    email: 'asha@clinic.in',
    roleId: 'role-1',
    branchIds: ['b1', 'b2'],
    primaryBranchId: 'b2',
    password: 'Temp#2026',
    isActive: true,
  });
  assert.equal('staffOnboarding' in payload, false);
});

test('edit payload: no password unless one was typed, never isActive', () => {
  const withoutReset = buildUserPayload({ ...valid, password: '' }, true);
  assert.equal('password' in withoutReset, false);
  assert.equal('isActive' in withoutReset, false);
  assert.equal(buildUserPayload(valid, true).password, 'Temp#2026');
});

test('primary branch defaults to the first selected branch', () => {
  assert.equal(buildUserPayload({ ...valid, primaryBranchId: '' }, false).primaryBranchId, 'b1');
});

test('reading a user back never prefills a password', () => {
  const values = toUserFormValues({
    fullName: 'Asha Rao',
    email: 'asha@clinic.in',
    phoneNumber: null,
    roleId: 'r',
    departmentId: null,
    branchId: 'b1',
    branchIds: [],
    primaryBranchId: null,
    designation: null,
    specialization: null,
    qualification: null,
    licenseNo: null,
    isActive: false,
  });
  assert.equal(values.password, '');
  assert.deepEqual(values.branchIds, ['b1']);
  assert.equal(values.primaryBranchId, 'b1');
  assert.equal(values.isActive, false);
});

test('API refusals land on the field they are about', () => {
  assert.deepEqual(Object.keys(serverErrorsToFields('Email already exists. Please use a different email address.')), ['email']);
  const multi = serverErrorsToFields(
    'phoneNumber must be a valid Indian phone number., fullName must be longer than or equal to 2 characters',
  );
  assert.deepEqual(Object.keys(multi).sort(), ['fullName', 'phoneNumber']);
  assert.deepEqual(Object.keys(serverErrorsToFields('primaryBranchId must be a UUID')), ['primaryBranchId']);
  assert.deepEqual(Object.keys(serverErrorsToFields('Invalid role selected.')), ['roleId']);
  const doctor = serverErrorsToFields('Doctor staff members require department, designation.');
  assert.deepEqual(Object.keys(doctor).sort(), ['departmentId', 'designation']);
  assert.deepEqual(serverErrorsToFields('You cannot deactivate your own account.'), {});
});

test('display name falls back to the email', () => {
  assert.equal(userDisplayName({ email: 'a@b.in', profile: { firstName: 'Asha', lastName: null } }), 'Asha');
  assert.equal(userDisplayName({ email: 'a@b.in', profile: null }), 'a@b.in');
});

test('an Aesthetic Consultant is a clinician, as on the server', () => {
  assert.equal(isDoctorRoleName('Aesthetic Consultant'), true);
});
