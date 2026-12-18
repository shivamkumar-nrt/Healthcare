'use client';

import React, { useState } from 'react';
import { Check, Loader2, ShieldCheck } from 'lucide-react';
import { ApiError } from '@/lib/http';
import { useToast } from '@/lib/toast';
import { useRBAC } from '@/lib/rbacStore';
import { permissionHelp } from '@/lib/permissionHelp';
import { realmSlug } from '@/lib/staffRealm';
import { count } from '@/lib/format';
import { adminRolesApi, type AdminRole } from '@/lib/api/adminApi';
import {
  roleErrorField,
  savableSlugs,
  validateRoleForm,
  type GroupedCatalogue,
  type RoleFormErrors,
  type RoleFormValues,
} from '@/lib/adminPermissions';
import {
  Field,
  FormGrid,
  FormSection,
  Modal,
  Notice,
  buttonClass,
  inputClass,
  textareaClass,
} from '@/components/ui/form';
import { FieldError } from './AdminParts';
import { PermissionPicker } from './PermissionPicker';

/**
 * Create or edit a role and its permission set - `POST /roles` and
 * `PUT /roles/:id` with `{ name, description, permissionSlugs }`, the body the
 * EMR's role editor sends.
 */
export function RoleFormModal({
  role,
  catalogue,
  catalogueSlugs,
  onClose,
  onSaved,
  readOnly = false,
}: {
  /** Shows the role without offering to change it. */
  readOnly?: boolean;
  /** Null to create a role. */
  role: AdminRole | null;
  catalogue: GroupedCatalogue;
  catalogueSlugs: ReadonlySet<string>;
  onClose: () => void;
  onSaved: (saved: AdminRole) => Promise<void> | void;
}) {
  const toast = useToast();
  const { currentUser } = useRBAC();
  const isEditing = Boolean(role);
  const [values, setValues] = useState<RoleFormValues>(() => ({
    name: role?.name ?? '',
    description: role?.description ?? '',
    permissionSlugs: role ? role.permissions.map((permission) => permission.slug) : [],
  }));
  const [errors, setErrors] = useState<RoleFormErrors>({});
  const [isSaving, setIsSaving] = useState(false);

  // Held by the role, not offered by the catalogue: a save cannot keep them.
  const { dropped } = savableSlugs(values.permissionSlugs, catalogueSlugs);

  const set = <K extends keyof RoleFormValues>(field: K, value: RoleFormValues[K]) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };

  const save = async () => {
    const { slugs } = savableSlugs(values.permissionSlugs, catalogueSlugs);
    const found = validateRoleForm({ ...values, permissionSlugs: slugs });
    setErrors(found);
    const first = Object.values(found).find(Boolean);
    if (first) {
      toast.error(first);
      return;
    }

    const payload = {
      name: values.name.trim(),
      description: values.description.trim(),
      permissionSlugs: slugs,
    };
    setIsSaving(true);
    try {
      const saved = role
        ? await adminRolesApi.update(role.id, payload)
        : await adminRolesApi.create(payload);
      toast.success(role ? 'Role updated.' : 'Role created.');
      await onSaved(saved);
    } catch (error) {
      if (error instanceof ApiError && error.isForbidden) {
        toast.error(
          permissionHelp(role ? 'edit roles' : 'create roles', currentUser?.role, [
            realmSlug(role ? 'tenant:role:update' : 'tenant:role:create'),
          ]),
        );
      } else {
        const message = error instanceof Error ? error.message : 'Could not save the role.';
        const field = roleErrorField(message);
        if (field) setErrors({ [field]: message });
        toast.error(message);
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      title={readOnly ? (role?.name ?? 'Role') : isEditing ? `Edit ${role?.name}` : 'Create a role'}
      description="A role is a set of permissions. Everyone given the role gets all of them, in the EMR and here."
      icon={ShieldCheck}
      size="xl"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            {readOnly ? 'Close' : 'Cancel'}
          </button>
          {!readOnly && (
          <button type="button" onClick={() => void save()} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            {isEditing ? 'Save changes' : 'Create role'}
          </button>
          )}
        </>
      }
    >
      <div className="space-y-5">
        <FormSection title="Role">
          <FormGrid columns={2}>
            <Field label="Name" required>
              <input
                value={values.name}
                onChange={(event) => set('name', event.target.value)}
                maxLength={80}
                autoFocus={!readOnly}
                disabled={readOnly}
                aria-invalid={Boolean(errors.name)}
                className={inputClass}
              />
              <FieldError message={errors.name} />
            </Field>
            <Field label="Description" span={2}>
              <textarea
                value={values.description}
                onChange={(event) => set('description', event.target.value)}
                maxLength={500}
                rows={2}
                disabled={readOnly}
                placeholder="What this role is for"
                aria-invalid={Boolean(errors.description)}
                className={textareaClass}
              />
              <FieldError message={errors.description} />
            </Field>
          </FormGrid>
        </FormSection>

        <FormSection
          title="Permissions"
          hint={`${count(values.permissionSlugs.length - dropped.length)} selected. Tick a module to grant everything under it.`}
        >
          <div className="space-y-3">
            {dropped.length > 0 && !readOnly && (
              <Notice tone="warning">
                This role holds {count(dropped.length)} permission{dropped.length === 1 ? '' : 's'} the
                role editor does not offer ({dropped.join(', ')}). The API refuses to save them on a
                role, so saving here - or in the EMR - removes them.
              </Notice>
            )}
            {catalogue.hiddenSlugs.length > 0 && (
              <p className="text-[11px] text-muted-foreground">
                Permissions of modules hidden from the role editor are kept as they are.
              </p>
            )}
            <PermissionPicker
              modules={catalogue.modules}
              selected={values.permissionSlugs}
              onChange={(next) => set('permissionSlugs', next)}
              disabled={readOnly}
            />
            <FieldError message={errors.permissionSlugs} />
          </div>
        </FormSection>
      </div>
    </Modal>
  );
}
