'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { Check, Eye, EyeOff, Loader2, UserPlus, UserCog } from 'lucide-react';
import { ApiError, apiGetSafe } from '@/lib/http';
import { useToast } from '@/lib/toast';
import { useRBAC } from '@/lib/rbacStore';
import { permissionHelp } from '@/lib/permissionHelp';
import { realmSlug } from '@/lib/staffRealm';
import { useLoadEffect } from '@/lib/useLoadEffect';
import {
  adminUsersApi,
  staffPostingsApi,
  type AssignableBranch,
  type AssignableDepartment,
  type AssignableRole,
} from '@/lib/api/adminApi';
import {
  EMPTY_USER_FORM,
  buildUserPayload,
  isDoctorRoleName,
  serverErrorsToFields,
  toUserFormValues,
  validateUserForm,
  type UserFormErrors,
  type UserFormField,
  type UserFormValues,
} from '@/lib/adminUserForm';
import {
  Field,
  FormGrid,
  FormSection,
  Modal,
  Notice,
  SelectBox,
  Toggle,
  buttonClass,
  inputClass,
  labelTextClass,
} from '@/components/ui/form';
import { FieldError } from './AdminParts';

/** `GET /pharmacy/pharmacies/options`, the part the posting picker needs. */
interface PharmacyOption {
  id: string;
  name: string;
  branchId: string;
}

/**
 * Add or edit a staff member - the EMR's short staff form, in the pharmacy's
 * look. The six-step onboarding wizard (documents, schedule, public profile)
 * stays in the EMR; a record edited here keeps whatever that wizard stored.
 */
export function UserFormModal({
  userId,
  roles,
  departments,
  branches,
  onClose,
  onSaved,
}: {
  /** Null to add a new user. */
  userId: string | null;
  roles: AssignableRole[];
  departments: AssignableDepartment[];
  branches: AssignableBranch[];
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const toast = useToast();
  const { currentUser, hasSlug } = useRBAC();
  // PUT /pharmacy/admin/users/:id/locations (pharmacy-admin-users.controller.ts).
  const canSetPostings = hasSlug('tenant:pharmacy.staff:update');
  const isEditing = Boolean(userId);
  const [values, setValues] = useState<UserFormValues>(() => ({
    ...EMPTY_USER_FORM,
    // A new user starts in the clinic's primary branch, as most staff work in one.
    branchIds: branches.filter((branch) => branch.isPrimary).map((branch) => branch.id).slice(0, 1),
  }));
  const [errors, setErrors] = useState<UserFormErrors>({});
  const [isLoading, setIsLoading] = useState(isEditing);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  /**
   * The pharmacies and counters a pharmacy-role user is posted at. Empty is
   * every pharmacy in their branches, which is what staff had before postings.
   */
  const [postedPharmacyIds, setPostedPharmacyIds] = useState<string[]>([]);
  const [pharmacyOptions, setPharmacyOptions] = useState<PharmacyOption[]>([]);

  const load = useCallback(async () => {
    // Offered only where the clinic runs more than one pharmacy; the options
    // endpoint refuses otherwise, and an empty list hides the section.
    setPharmacyOptions(await apiGetSafe<PharmacyOption[]>('/pharmacy/pharmacies/options', []));
    if (!userId) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const detail = await adminUsersApi.get(userId);
      setValues(toUserFormValues(detail));
      const postings = await staffPostingsApi.get(userId).catch(() => null);
      setPostedPharmacyIds(postings?.pharmacyIds ?? []);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load this user.');
    } finally {
      setIsLoading(false);
    }
  }, [userId]);

  useLoadEffect(load, [load]);

  const selectedRole = roles.find((role) => role.id === values.roleId);
  const isDoctor = isDoctorRoleName(selectedRole?.name);
  const isPharmacyRole = selectedRole?.scope === 'pharmacy';

  const set = <K extends UserFormField>(field: K, value: UserFormValues[K]) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };

  const toggleBranch = (branchId: string) => {
    const has = values.branchIds.includes(branchId);
    const branchIds = has
      ? values.branchIds.filter((id) => id !== branchId)
      : [...values.branchIds, branchId];
    set('branchIds', branchIds);
    if (has && values.primaryBranchId === branchId) set('primaryBranchId', '');
  };

  const selectedBranches = useMemo(
    () => branches.filter((branch) => values.branchIds.includes(branch.id)),
    [branches, values.branchIds],
  );

  // Only the pharmacies inside the branches chosen above can be posted to.
  const postablePharmacies = useMemo(
    () => pharmacyOptions.filter((pharmacy) => values.branchIds.includes(pharmacy.branchId)),
    [pharmacyOptions, values.branchIds],
  );

  const togglePosting = (pharmacyId: string) => {
    setPostedPharmacyIds((current) =>
      current.includes(pharmacyId)
        ? current.filter((id) => id !== pharmacyId)
        : [...current, pharmacyId],
    );
  };

  const save = async () => {
    const found = validateUserForm(values, { isEditing, isDoctor });
    setErrors(found);
    const first = Object.values(found)[0];
    if (first) {
      toast.error(first);
      return;
    }

    const payload = buildUserPayload(values, isEditing);
    setIsSaving(true);
    try {
      const saved = userId
        ? await adminUsersApi.update(userId, payload)
        : await adminUsersApi.create(payload);
      if (canSetPostings && isPharmacyRole && pharmacyOptions.length > 0) {
        // Postings outside the chosen branches are dropped rather than refused.
        const branchPharmacyIds = new Set(postablePharmacies.map((pharmacy) => pharmacy.id));
        await staffPostingsApi.set(
          saved.id,
          postedPharmacyIds.filter((id) => branchPharmacyIds.has(id)),
        );
      }
      toast.success(userId ? 'User updated.' : 'User created.');
      await onSaved();
    } catch (error) {
      if (error instanceof ApiError && error.isForbidden) {
        toast.error(
          permissionHelp(isEditing ? 'edit users' : 'add users', currentUser?.role, [
            realmSlug(isEditing ? 'tenant:staff:update' : 'tenant:staff:create'),
          ]),
        );
      } else {
        const message = error instanceof Error ? error.message : 'Could not save the user.';
        setErrors(serverErrorsToFields(message));
        toast.error(message);
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      title={isEditing ? 'Edit user' : 'Add a user'}
      description="A clinic staff account - the same record the EMR's Team → Staff shows."
      icon={isEditing ? UserCog : UserPlus}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={isSaving || isLoading || Boolean(loadError)}
            className={buttonClass.primary}
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            {isEditing ? 'Save changes' : 'Create user'}
          </button>
        </>
      }
    >
      {isLoading ? (
        <p className="text-sm text-muted-foreground flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading…
        </p>
      ) : loadError ? (
        <Notice tone="danger">{loadError}</Notice>
      ) : (
        <form
          className="space-y-5"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <FormSection title="Identity" hint="How this person signs in and is reached.">
            <FormGrid columns={2}>
              <Field label="Full name" required>
                <input
                  value={values.fullName}
                  onChange={(event) => set('fullName', event.target.value)}
                  maxLength={120}
                  autoFocus
                  aria-invalid={Boolean(errors.fullName)}
                  className={inputClass}
                />
                <FieldError message={errors.fullName} />
              </Field>
              <Field label="Email" required hint="Used to sign in.">
                <input
                  type="email"
                  value={values.email}
                  onChange={(event) => set('email', event.target.value)}
                  aria-invalid={Boolean(errors.email)}
                  className={inputClass}
                />
                <FieldError message={errors.email} />
              </Field>
              <Field label="Phone">
                <input
                  type="tel"
                  value={values.phoneNumber}
                  onChange={(event) => set('phoneNumber', event.target.value)}
                  maxLength={20}
                  placeholder="10-digit mobile"
                  aria-invalid={Boolean(errors.phoneNumber)}
                  className={`${inputClass} tabular-nums`}
                />
                <FieldError message={errors.phoneNumber} />
              </Field>
              <Field
                label={isEditing ? 'Reset password' : 'Temporary password'}
                required={!isEditing}
                hint={
                  isEditing
                    ? 'Leave blank to keep the current password.'
                    : 'Share it with the user privately; 8 to 72 characters.'
                }
              >
                <span className="relative block">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={values.password}
                    onChange={(event) => set('password', event.target.value)}
                    autoComplete="new-password"
                    maxLength={72}
                    aria-invalid={Boolean(errors.password)}
                    className={`${inputClass} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </span>
                <FieldError message={errors.password} />
              </Field>
            </FormGrid>
          </FormSection>

          <FormSection title="Role & posting" hint="What they may do, and where.">
            <div className="space-y-5">
              <FormGrid columns={2}>
                <Field label="Role" required>
                  <SelectBox
                    value={values.roleId}
                    onChange={(value) => set('roleId', value)}
                    aria-invalid={Boolean(errors.roleId)}
                  >
                    <option value="">Select a role</option>
                    {roles.map((role) => (
                      <option key={role.id} value={role.id}>
                        {role.name}
                      </option>
                    ))}
                  </SelectBox>
                  <FieldError message={errors.roleId} />
                </Field>
                <Field label="Department" required={isDoctor}>
                  <SelectBox value={values.departmentId} onChange={(value) => set('departmentId', value)}>
                    <option value="">No department</option>
                    {departments.map((department) => (
                      <option key={department.id} value={department.id}>
                        {department.name}
                      </option>
                    ))}
                  </SelectBox>
                  <FieldError message={errors.departmentId} />
                </Field>
                <Field label="Designation" required={isDoctor}>
                  <input
                    value={values.designation}
                    onChange={(event) => set('designation', event.target.value)}
                    maxLength={120}
                    className={inputClass}
                  />
                  <FieldError message={errors.designation} />
                </Field>
                <Field label="Specialization" required={isDoctor}>
                  <input
                    value={values.specialization}
                    onChange={(event) => set('specialization', event.target.value)}
                    maxLength={160}
                    className={inputClass}
                  />
                  <FieldError message={errors.specialization} />
                </Field>
              </FormGrid>

              <div>
                <span className={labelTextClass}>
                  Branches
                  <span className="text-danger-emphasis" aria-hidden="true">
                    *
                  </span>
                </span>
                {branches.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No branches are available to assign.</p>
                ) : (
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Branches">
                    {branches.map((branch) => (
                      <Toggle
                        key={branch.id}
                        label={branch.name}
                        on={values.branchIds.includes(branch.id)}
                        onChange={() => toggleBranch(branch.id)}
                      />
                    ))}
                  </div>
                )}
                <FieldError message={errors.branchIds} />
              </div>

              {canSetPostings && isPharmacyRole && postablePharmacies.length > 0 && (
                <div>
                  <span className={labelTextClass}>Pharmacies &amp; counters</span>
                  <p className="text-xs text-muted-foreground mb-2">
                    Where this person may work. Leave all off for every pharmacy in their branches.
                  </p>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Pharmacies and counters">
                    {postablePharmacies.map((pharmacy) => (
                      <Toggle
                        key={pharmacy.id}
                        label={pharmacy.name}
                        on={postedPharmacyIds.includes(pharmacy.id)}
                        onChange={() => togglePosting(pharmacy.id)}
                      />
                    ))}
                  </div>
                </div>
              )}

              {selectedBranches.length > 1 && (
                <FormGrid columns={2}>
                  <Field label="Primary branch" hint="Where this person is posted by default.">
                    <SelectBox
                      value={values.primaryBranchId || values.branchIds[0] || ''}
                      onChange={(value) => set('primaryBranchId', value)}
                    >
                      {selectedBranches.map((branch) => (
                        <option key={branch.id} value={branch.id}>
                          {branch.name}
                        </option>
                      ))}
                    </SelectBox>
                    <FieldError message={errors.primaryBranchId} />
                  </Field>
                </FormGrid>
              )}
            </div>
          </FormSection>

          <FormSection
            title="Credentials"
            hint={
              isDoctor
                ? 'Required for a clinician role.'
                : 'Optional. A pharmacist’s registration number goes here.'
            }
          >
            <FormGrid columns={2}>
              <Field label="Qualification" required={isDoctor}>
                <input
                  value={values.qualification}
                  onChange={(event) => set('qualification', event.target.value)}
                  maxLength={160}
                  className={inputClass}
                />
                <FieldError message={errors.qualification} />
              </Field>
              <Field label="Licence / registration no.">
                <input
                  value={values.licenseNo}
                  onChange={(event) => set('licenseNo', event.target.value)}
                  maxLength={120}
                  className={inputClass}
                />
                <FieldError message={errors.licenseNo} />
              </Field>
            </FormGrid>
          </FormSection>

          {!isEditing && (
            <Toggle label="Active - can sign in straight away" on={values.isActive} onChange={(on) => set('isActive', on)} />
          )}
          {/* Lets Enter submit from any field. */}
          <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
        </form>
      )}
    </Modal>
  );
}
