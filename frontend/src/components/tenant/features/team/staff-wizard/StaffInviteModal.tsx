"use client";

import { useEffect, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Send, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  MODAL_FOOTER_CLASS,
  MODAL_HEADER_BAND_CLASS,
  MODAL_HEADER_CLOSE_CLASS,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/components/ui/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AssignableBranch,
  AssignableDepartment,
  AssignableRole,
  usersService,
} from "@/services/users.service";
import { useAuth } from "@/contexts/AuthContext";
import { isDoctorRoleName } from "../staff-form";
import {
  emptyStaffInviteValues,
  getStaffInviteDepartmentError,
  getStaffInviteDesignationError,
  resolveStaffInviteErrorField,
  staffInviteSchema,
  type StaffInviteValues,
} from "../staff-invite.schema";
import {
  Field,
  FieldRow,
  Fieldset,
  NoteBox,
  compactInput,
  compactSelectTrigger,
} from "./fields";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInvited: () => void;
  /**
   * An invited member to correct, rather than a new one to invite. They have
   * not filled anything in yet, so this short form is all there is to edit.
   */
  staffId?: string | null;
}

/**
 * Registers a staff member with the basics and emails them a link to complete
 * the rest of their onboarding and set a password. They can sign in once an
 * administrator approves what they submit.
 */
export function StaffInviteModal({
  open,
  onOpenChange,
  onInvited,
  staffId = null,
}: Props) {
  const isEditing = staffId !== null;
  // The same form opens from View Details, so saving and resending are shown
  // only to users the server would allow them for. Resending is guarded by
  // the create permission on the server.
  const { can } = useAuth();
  const canSave = can("staff", isEditing ? "update" : "create");
  const canResend = can("staff", "create");
  const [resending, setResending] = useState(false);
  const [roles, setRoles] = useState<AssignableRole[]>([]);
  const [branches, setBranches] = useState<AssignableBranch[]>([]);
  const [departments, setDepartments] = useState<AssignableDepartment[]>([]);
  const [loading, setLoading] = useState(true);

  const form = useForm<StaffInviteValues>({
    resolver: zodResolver(staffInviteSchema),
    defaultValues: emptyStaffInviteValues,
  });
  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = form;

  const roleId = watch("roleId");
  const isDoctor = useMemo(
    () => isDoctorRoleName(roles.find((role) => role.id === roleId)?.name),
    [roleId, roles],
  );

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    reset(emptyStaffInviteValues);
    setLoading(true);
    void Promise.all([
      usersService.getAssignableRoles(),
      usersService.getAssignableBranches(),
      staffId ? usersService.getUserById(staffId) : Promise.resolve(null),
      usersService.getAssignableDepartments(),
    ])
      .then(([roleItems, branchItems, user, departmentItems]) => {
        if (cancelled) return;
        setRoles(roleItems);
        setBranches(branchItems);
        setDepartments(departmentItems);
        if (user) {
          reset({
            fullName: user.fullName ?? "",
            email: user.email,
            roleId: user.roleId ?? "",
            designation: user.designation ?? "",
            primaryBranchId: user.primaryBranchId ?? user.branchId ?? "",
            departmentId: user.departmentId ?? "",
          });
        }
      })
      .catch((error: unknown) => {
        toast.error(
          error instanceof Error ? error.message : "Failed to load the form",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, reset, staffId]);

  const resendLink = async () => {
    if (!staffId) return;
    setResending(true);
    try {
      const result = await usersService.resendInvite(staffId);
      if (result.emailSent) {
        toast.success("A new onboarding link was sent");
      } else {
        toast.warning(
          "A new link was created, but the email could not be sent",
          { description: result.emailError ?? undefined },
        );
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to resend the link",
      );
    } finally {
      setResending(false);
    }
  };

  const onSubmit = async (values: StaffInviteValues) => {
    const designationError = getStaffInviteDesignationError(values, isDoctor);
    if (designationError) {
      setError("designation", { type: "manual", message: designationError });
      return;
    }
    const departmentError = getStaffInviteDepartmentError(values, isDoctor);
    if (departmentError) {
      setError("departmentId", { type: "manual", message: departmentError });
      return;
    }
    const payload = {
      fullName: values.fullName.trim(),
      email: values.email.trim(),
      roleId: values.roleId,
      designation: values.designation?.trim() || undefined,
      primaryBranchId: values.primaryBranchId,
      // Editing an invite with none chosen clears it; a new invite omits it.
      departmentId: values.departmentId || (staffId ? null : undefined),
    };
    try {
      if (staffId) {
        const result = await usersService.updateInvite(staffId, payload);
        if (!result.emailChanged) {
          toast.success("Changes saved");
        } else if (result.emailSent) {
          toast.success(
            `Saved. A new onboarding link was sent to ${payload.email}`,
          );
        } else {
          toast.warning(
            "Saved, but the email to the new address could not be sent. Use Resend link.",
            { description: result.emailError ?? undefined },
          );
        }
        onInvited();
        onOpenChange(false);
        return;
      }
      const result = await usersService.inviteStaff(payload);
      if (result.emailSent) {
        toast.success(`Onboarding link sent to ${values.email.trim()}`);
      } else {
        toast.warning(
          "Staff member registered, but the email could not be sent. Use Resend invite from the staff list.",
          { description: result.emailError ?? undefined },
        );
      }
      onInvited();
      onOpenChange(false);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to invite staff member";
      const field = resolveStaffInviteErrorField(message);
      if (field) {
        setError(field, { type: "server", message }, { shouldFocus: true });
      }
      toast.error(message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[92vh] w-[calc(100vw-2rem)] max-w-[720px] flex-col gap-0 overflow-hidden p-0 sm:max-w-[720px]"
      >
        <header
          className={cn(
            "m-4 mb-0 flex shrink-0 items-center gap-4",
            MODAL_HEADER_BAND_CLASS,
          )}
        >
          <div>
            <p className="text-[11px] uppercase tracking-[0.14em] text-white/85">
              Staff onboarding
            </p>
            <DialogTitle className="mt-0.5">
              {isEditing
                ? "Edit invited staff member"
                : "Invite a staff member"}
            </DialogTitle>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Close"
            className={MODAL_HEADER_CLOSE_CLASS}
          >
            <X className="size-4" />
          </button>
        </header>

        {loading ? (
          <div className="flex min-h-[320px] items-center justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <form
            onSubmit={handleSubmit(onSubmit)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
              <Fieldset legend="Who you are inviting">
                <FieldRow>
                  <Field
                    label="Full name"
                    htmlFor="invite-full-name"
                    required
                    error={errors.fullName?.message}
                  >
                    <Input
                      id="invite-full-name"
                      placeholder="As on the council registration"
                      className={compactInput}
                      {...register("fullName")}
                    />
                  </Field>
                  <Field
                    label="Work email"
                    htmlFor="invite-email"
                    required
                    hint="The onboarding link is sent here. It is also the login ID."
                    error={errors.email?.message}
                  >
                    <Input
                      id="invite-email"
                      type="email"
                      placeholder="name@clinic.com"
                      className={compactInput}
                      {...register("email")}
                    />
                  </Field>
                </FieldRow>
              </Fieldset>

              <Fieldset legend="Role & posting">
                <FieldRow>
                  <Field
                    label="System role"
                    required
                    hint="Decides what this member can reach inside the EMR."
                    error={errors.roleId?.message}
                  >
                    <Controller
                      control={control}
                      name="roleId"
                      render={({ field }) => (
                        <Select
                          value={field.value || undefined}
                          onValueChange={field.onChange}
                        >
                          <SelectTrigger className={compactSelectTrigger}>
                            <SelectValue placeholder="Choose a role" />
                          </SelectTrigger>
                          <SelectContent>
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
                    htmlFor="invite-designation"
                    required={isDoctor}
                    error={errors.designation?.message}
                  >
                    <Input
                      id="invite-designation"
                      placeholder="Consultant Dermatologist"
                      className={compactInput}
                      {...register("designation")}
                    />
                  </Field>
                </FieldRow>
                <FieldRow>
                  <Field
                    label="Primary branch"
                    required
                    hint="Where this person is posted."
                    error={errors.primaryBranchId?.message}
                  >
                    <Controller
                      control={control}
                      name="primaryBranchId"
                      render={({ field }) => (
                        <Select
                          value={field.value || undefined}
                          onValueChange={field.onChange}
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
                      )}
                    />
                  </Field>
                  <Field
                    label="Department"
                    required={isDoctor}
                    hint="Set here; the staff member's form does not ask for it."
                    error={errors.departmentId?.message}
                  >
                    <Controller
                      control={control}
                      name="departmentId"
                      render={({ field }) => (
                        <Select
                          value={field.value || undefined}
                          onValueChange={field.onChange}
                        >
                          <SelectTrigger className={compactSelectTrigger}>
                            <SelectValue placeholder="Select department" />
                          </SelectTrigger>
                          <SelectContent>
                            {departments.map((department) => (
                              <SelectItem
                                key={department.id}
                                value={department.id}
                              >
                                {department.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </Field>
                </FieldRow>
              </Fieldset>

              {isEditing ? (
                <NoteBox title="Still waiting on the staff member" tone="muted">
                  They have not submitted their onboarding yet, so these basics
                  are all there is to edit. If you change the email, the old
                  link stops working and a new one is sent to the new address.
                  Once they submit, Edit opens the full onboarding form.
                </NoteBox>
              ) : (
                <NoteBox title="What happens next" tone="muted">
                  The staff member gets an email with a link, valid for 72
                  hours. They fill in the rest of the onboarding form and set
                  their own password. You approve their submission from the
                  staff list, and then they can sign in.
                </NoteBox>
              )}
            </div>

            <footer className={cn(MODAL_FOOTER_CLASS, "shrink-0 px-6 py-3.5")}>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              {isEditing && canResend ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={resending || isSubmitting}
                  onClick={() => void resendLink()}
                >
                  {resending ? (
                    <Loader2 className="mr-2 size-4 animate-spin" />
                  ) : (
                    <Send className="mr-2 size-4" />
                  )}
                  Resend link
                </Button>
              ) : null}
              {canSave ? (
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? (
                    <Loader2 className="mr-2 size-4 animate-spin" />
                  ) : isEditing ? null : (
                    <Send className="mr-2 size-4" />
                  )}
                  {isEditing ? "Save changes" : "Send onboarding link"}
                </Button>
              ) : null}
            </footer>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
