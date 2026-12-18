"use client";

import { Controller, UseFormReturn } from "react-hook-form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  AssignableBranch,
  AssignableDepartment,
  AssignableRole,
} from "@/services/users.service";
import type { StaffWizardValues } from "../staff-onboarding.schema";
import { EMPLOYMENT_TYPE_OPTIONS } from "../staff-onboarding.constants";
import {
  ChipGroup,
  Field,
  FieldRow,
  Fieldset,
  NoteBox,
  compactInput,
  compactSelectTrigger,
} from "./fields";

interface Props {
  form: UseFormReturn<StaffWizardValues>;
  roles: AssignableRole[];
  departments: AssignableDepartment[];
  branches: AssignableBranch[];
  managers: { id: string; name: string }[];
  isDoctor: boolean;
  /**
   * The member completing their own onboarding: role, designation and posting
   * were set by the clinic and are shown, not edited; the manager and other
   * branches are left to an administrator.
   */
  selfService?: boolean;
  /**
   * Why the role cannot be changed here, when it cannot: the member's own
   * record, the clinic owner, or a non-Director editing someone. The field is
   * locked and the reason replaces its hint.
   */
  roleLockReason?: string | null;
  /** The role held, so a locked field still names it when it is not one the viewer may assign. */
  currentRole?: { id: string; name: string } | null;
}

export function StaffRoleStep({
  form,
  roles,
  departments,
  branches,
  managers,
  isDoctor,
  selfService = false,
  roleLockReason = null,
  currentRole = null,
}: Props) {
  const {
    control,
    register,
    watch,
    setValue,
    formState: { errors },
  } = form;

  const branchIds = watch("branchIds");
  const departmentId = watch("departmentId");

  const primaryBranchId = watch("primaryBranchId") ?? "";

  // Choosing where someone is posted also puts them on that branch's list —
  // a primary they do not work at is not a state worth being able to express.
  const selectPrimaryBranch = (branchId: string) => {
    setValue("primaryBranchId", branchId, { shouldDirty: true });
    setValue("branchId", branchId, { shouldDirty: true });
    if (!branchIds.includes(branchId)) {
      setValue("branchIds", [...branchIds, branchId], { shouldDirty: true });
    }
  };

  const toggleBranch = (branchId: string) => {
    // The primary branch stays ticked: it is changed in the field above rather
    // than removed here, so the two can never disagree.
    if (branchId === primaryBranchId) {
      return;
    }

    const next = branchIds.includes(branchId)
      ? branchIds.filter((id) => id !== branchId)
      : [...branchIds, branchId];
    setValue("branchIds", next, { shouldDirty: true });
    setValue("branchId", primaryBranchId || next[0] || "", {
      shouldDirty: true,
    });
  };

  return (
    <>
      {/*
        No "Staff category" picker any more (16-10-2026): the category is read
        off the system role (staffCategoryForRoleName), which already says the
        same thing.
      */}
      <Fieldset legend="Posting">
        <FieldRow>
          <Field
            label="System role"
            required
            hint={
              roleLockReason ??
              "Decides what this member can reach inside the EMR."
            }
            error={errors.roleId?.message}
          >
            <Controller
              control={control}
              name="roleId"
              render={({ field }) => (
                <Select
                  value={field.value || undefined}
                  onValueChange={field.onChange}
                  disabled={selfService || Boolean(roleLockReason)}
                >
                  <SelectTrigger className={compactSelectTrigger}>
                    <SelectValue placeholder="Choose a role" />
                  </SelectTrigger>
                  <SelectContent>
                    {currentRole &&
                    !roles.some((role) => role.id === currentRole.id) ? (
                      <SelectItem value={currentRole.id}>
                        {currentRole.name}
                      </SelectItem>
                    ) : null}
                    {roles.map((role) => (
                      <SelectItem key={role.id} value={role.id}>
                        {role.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field
            label="Designation"
            htmlFor="staff-designation"
            required={isDoctor}
            error={errors.designation?.message}
          >
            <Input
              id="staff-designation"
              placeholder="Consultant Dermatologist & Dermatosurgeon"
              className={
                selfService
                  ? `${compactInput} bg-muted text-muted-foreground`
                  : compactInput
              }
              readOnly={selfService}
              {...register("designation")}
            />
          </Field>
        </FieldRow>

        <FieldRow>
          {selfService ? null : (
            <Field label="Reports to">
              <Controller
                control={control}
                name="onboarding.reportsToUserId"
                render={({ field }) => (
                  <Select
                    value={field.value || undefined}
                    onValueChange={field.onChange}
                  >
                    <SelectTrigger className={compactSelectTrigger}>
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                    <SelectContent>
                      {managers.map((manager) => (
                        <SelectItem key={manager.id} value={manager.id}>
                          {manager.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
          )}
          <Field
            label="Specialization"
            htmlFor="staff-specialization"
            required={isDoctor}
            error={errors.specialization?.message}
          >
            <Input
              id="staff-specialization"
              placeholder="Aesthetic Physician"
              className={compactInput}
              {...register("specialization")}
            />
          </Field>
        </FieldRow>

        {/*
          The clinic sets the department on the invite. The member sees it here
          only if a doctor was invited without one (before 16-10-2026), so their
          submission is not refused over a field they cannot reach.
        */}
        {!selfService || (isDoctor && !departmentId) ? (
          <Field
            label="Department"
            required={isDoctor}
            error={errors.departmentId?.message}
            className="mb-3"
          >
            <ChipGroup
              multiple={false}
              options={departments.map((department) => ({
                value: department.id,
                label: department.name,
              }))}
              selected={departmentId ? [departmentId] : []}
              onToggle={(value) =>
                setValue("departmentId", value === departmentId ? "" : value, {
                  shouldDirty: true,
                })
              }
            />
          </Field>
        ) : null}

        <Field
          label="Primary branch"
          required
          error={errors.primaryBranchId?.message ?? errors.branchId?.message}
          hint="Where this person is posted."
          className="mb-3"
        >
          <Select
            value={primaryBranchId}
            onValueChange={selectPrimaryBranch}
            disabled={selfService}
          >
            <SelectTrigger className={compactSelectTrigger}>
              <SelectValue placeholder="Select primary branch" />
            </SelectTrigger>
            <SelectContent>
              {branches.map((branch) => (
                <SelectItem key={branch.id} value={branch.id}>
                  {branch.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        {selfService ? null : (
          <Field
            label="Associated branches"
            hint={
              isDoctor
                ? "Other branches this person works at. Separate timings are set per branch in step 4."
                : "Other branches this person works at."
            }
            className="mb-3"
          >
            <ChipGroup
              multiple
              options={branches.map((branch) => ({
                value: branch.id,
                label: branch.name,
              }))}
              selected={branchIds}
              onToggle={toggleBranch}
            />
          </Field>
        )}

        <FieldRow columns={3}>
          <Field label="Employment type" required>
            <Controller
              control={control}
              name="onboarding.employmentType"
              render={({ field }) => (
                <Select
                  value={field.value || undefined}
                  onValueChange={field.onChange}
                >
                  <SelectTrigger className={compactSelectTrigger}>
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    {EMPLOYMENT_TYPE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          <Field
            label="Date of joining"
            htmlFor="staff-joining-date"
            marker={selfService ? "Set by admin" : undefined}
          >
            {/* The clinic records when someone joined; the member only sees it. */}
            <Input
              id="staff-joining-date"
              type="date"
              className={
                selfService
                  ? `${compactInput} bg-muted text-muted-foreground`
                  : compactInput
              }
              readOnly={selfService}
              {...register("onboarding.dateOfJoining")}
            />
          </Field>
          <Field
            label="Employee code"
            htmlFor="staff-employee-code"
            marker="Set by admin"
          >
            <Input
              id="staff-employee-code"
              placeholder="Auto-generated"
              className={
                selfService
                  ? `${compactInput} bg-muted text-muted-foreground`
                  : compactInput
              }
              readOnly={selfService}
              {...register("onboarding.employeeCode")}
            />
          </Field>
        </FieldRow>
      </Fieldset>

      <Fieldset legend="System access">
        <NoteBox title="Assigned, not chosen" tone="muted">
          The EMR permission set — which patient records, prescriptions, billing
          screens and discount limits this member can reach — comes from the
          system role above and the permission matrix an administrator
          maintains. It is not set on this form.
        </NoteBox>
      </Fieldset>
    </>
  );
}
