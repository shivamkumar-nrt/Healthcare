"use client";

import { useRouter, useParams } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import { useEffect, useMemo, useState } from "react";
import { Check, RotateCcw, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import {
  formatPhoneForInput,
  isOptionalPhoneValidForCurrency,
  normalizeOptionalPhoneForApi,
} from "@/lib/phone-format";
import { usersService } from "@/services/users.service";

const buildSchema = (isEditMode: boolean) =>
  z
    .object({
      fullName: z.string().trim().min(2, "Full Name must be at least 2 characters"),
      email: z.string().trim().email("Enter a valid email address"),
      username: z.string().trim().max(30, "Username cannot exceed 30 characters").optional(),
      phoneNumber: z
        .string()
        .trim()
        .optional()
        .refine(
          (value) => isOptionalPhoneValidForCurrency(value),
          "Enter a valid phone number",
        ),
      password: isEditMode
        ? z.string().trim().max(72, "Password cannot exceed 72 characters").optional()
        : z.string().trim().min(8, "Password must be at least 8 characters").max(72),
      confirmPassword: z.string().trim().optional(),
      roleId: z.string().min(1, "Please select a role"),
      isActive: z.boolean(),
      bio: z.string().trim().max(500, "Bio cannot exceed 500 characters").optional(),
    })
    .superRefine((value, ctx) => {
      if (!isEditMode && !value.password) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["password"],
          message: "Password is required",
        });
      }

      if ((value.password || value.confirmPassword) && value.password !== value.confirmPassword) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["confirmPassword"],
          message: "Passwords do not match",
        });
      }
    });

type UserFormValues = {
  fullName: string;
  email: string;
  username?: string;
  phoneNumber?: string;
  password: string | undefined;
  confirmPassword?: string;
  roleId: string;
  isActive: boolean;
  bio?: string;
};

export function CreateUserPage() {
  const router = useRouter();
  const params = useParams<{ id?: string }>();
  const userId = params?.id;
  const isEditMode = Boolean(userId);
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();

  const schema = useMemo(() => buildSchema(isEditMode), [isEditMode]);
  const [roles, setRoles] = useState<{ id: string; name: string; description: string | null }[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<UserFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      fullName: "",
      email: "",
      username: "",
      phoneNumber: "",
      password: "",
      confirmPassword: "",
      roleId: "",
      isActive: true,
      bio: "",
    },
  });

  // The platform owner keeps their role and stays active (server enforces it).
  const [isOwner, setIsOwner] = useState(false);
  const selectedRoleId = watch("roleId");
  const selectedRole = roles.find((role) => role.id === selectedRoleId);
  const phoneNumberRegister = register("phoneNumber", {
    onChange: (event) => {
      event.target.value = formatPhoneForInput(event.target.value);
    },
  });

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const [assignableRoles, existingUser] = await Promise.all([
          usersService.getAssignableRoles(),
          isEditMode && userId ? usersService.getUserById(userId) : Promise.resolve(null),
        ]);

        setRoles(assignableRoles);
        setIsOwner(existingUser?.isTenantOwner === true);

        if (existingUser) {
          reset({
            fullName: existingUser.fullName,
            email: existingUser.email,
            username: existingUser.username || "",
            phoneNumber: formatPhoneForInput(existingUser.phoneNumber),
            password: "",
            confirmPassword: "",
            roleId: existingUser.roleId || "",
            isActive: existingUser.isActive,
            bio: existingUser.bio || "",
          });
        } else {
          reset({
            fullName: "",
            email: "",
            username: "",
            phoneNumber: "",
            password: "",
            confirmPassword: "",
            roleId: "",
            isActive: true,
            bio: "",
          });
        }
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load user form");
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [isEditMode, userId, reset]);

  const handleReset = () => {
    if (isEditMode && userId) {
      void usersService.getUserById(userId).then((existingUser) => {
        reset({
          fullName: existingUser.fullName,
          email: existingUser.email,
          username: existingUser.username || "",
          phoneNumber: formatPhoneForInput(existingUser.phoneNumber),
          password: "",
          confirmPassword: "",
          roleId: existingUser.roleId || "",
          isActive: existingUser.isActive,
          bio: existingUser.bio || "",
        });
      });
      return;
    }

    reset({
      fullName: "",
      email: "",
      username: "",
      phoneNumber: "",
      password: "",
      confirmPassword: "",
      roleId: "",
      isActive: true,
      bio: "",
    });
  };

  const onSubmit = async (values: UserFormValues) => {
    try {
      setSaving(true);

      const payload = {
        fullName: values.fullName.trim(),
        email: values.email.trim(),
        username: values.username?.trim() || undefined,
        phoneNumber: normalizeOptionalPhoneForApi(values.phoneNumber),
        roleId: values.roleId,
        isActive: values.isActive,
        bio: values.bio?.trim() || undefined,
        ...(values.password?.trim() ? { password: values.password.trim() } : {}),
      };

      if (isEditMode && userId) {
        await usersService.updateUser(userId, payload);
        toast.success("User updated successfully");
      } else {
        await usersService.createUser({
          ...payload,
          password: values.password?.trim() || "",
        });
        toast.success("User created successfully");
      }

      router.push("/users");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save user");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title={isEditMode ? "Edit User" : "Create User"}
        breadcrumbs={[
          {
            label: "Accounts",
            onClick: () => console.log("Navigate to Accounts"),
          },
          {
            label: "Users",
            onClick: () => router.push("/users"),
          },
          { label: isEditMode ? "Edit User" : "Create User" },
        ]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: handleReset,
            variant: "outline",
            disabled: loading || saving,
          },
          {
            label: saving
              ? "Saving..."
              : isEditMode
                ? "Save Changes"
                : "Create User",
            icon: saving ? Loader2 : Check,
            onClick: handleSubmit(onSubmit),
            variant: "primary",
            disabled: loading || saving,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 py-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Basic Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Enter the user&apos;s personal details and contact information.
              </p>
            </div>
            <div className="space-y-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Full Name <span className="text-red-500">*</span>
                </Label>
                <Input id="fullName" placeholder="e.g. John Doe" {...register("fullName")} />
                {errors.fullName?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.fullName.message}</p>
                )}
              </div>

              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Email Address <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="john.doe@example.com"
                  {...register("email")}
                />
                {errors.email?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.email.message}</p>
                )}
              </div>

              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Username{" "}
                  <span className="text-gray-500 dark:text-zinc-500">(Optional)</span>
                </Label>
                <Input id="username" placeholder="johndoe" {...register("username")} />
                {errors.username?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.username.message}</p>
                )}
              </div>

              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Phone Number{" "}
                  <span className="text-gray-500 dark:text-zinc-500">(Optional)</span>
                </Label>
                <Input
                  id="phoneNumber"
                  type="tel"
                  placeholder="+1 (555) 123-4567"
                  inputMode="tel"
                  autoComplete="tel"
                  {...phoneNumberRegister}
                />
                {errors.phoneNumber?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.phoneNumber.message}</p>
                )}
              </div>

              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Bio <span className="text-gray-500 dark:text-zinc-500">(Optional)</span>
                </Label>
                <Textarea
                  id="bio"
                  placeholder="Brief description about the user"
                  rows={3}
                  {...register("bio")}
                />
                {errors.bio?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.bio.message}</p>
                )}
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800"></div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Account Security
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Set up password and account access credentials for the user.
              </p>
            </div>
            <div className="space-y-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Password {!isEditMode && <span className="text-red-500">*</span>}
                </Label>
                <PasswordInput id="password" placeholder="Enter password" {...register("password")} />
                {errors.password?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.password.message}</p>
                )}
              </div>

              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Confirm Password {!isEditMode && <span className="text-red-500">*</span>}
                </Label>
                <PasswordInput
                  id="confirmPassword"
                  placeholder="Re-enter password"
                  {...register("confirmPassword")}
                />
                {errors.confirmPassword?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.confirmPassword.message}</p>
                )}
              </div>

              <div>
                <Label className="text-xs font-medium mb-2 block">Account Status</Label>
                <Controller
                  name="isActive"
                  control={control}
                  render={({ field }) => (
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      disabled={isOwner}
                    />
                  )}
                />
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800"></div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Role Assignment
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Assign a role to determine the user&apos;s permissions and access level.
              </p>
            </div>
            <div className="space-y-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Select Role <span className="text-red-500">*</span>
                </Label>
                <Controller
                  name="roleId"
                  control={control}
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      disabled={isOwner}
                    >
                      <SelectTrigger>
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
                {errors.roleId?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.roleId.message}</p>
                )}
                {isOwner && (
                  <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                    This is the platform owner account. Its role and status cannot be changed.
                  </p>
                )}
              </div>

              {selectedRole && (
                <div className="p-3 bg-gray-50 dark:bg-zinc-900 rounded-md border border-gray-200 dark:border-zinc-800">
                  <p className="text-xs font-medium text-gray-900 dark:text-white mb-1">
                    {selectedRole.name}
                  </p>
                  <p className="text-xs text-gray-600 dark:text-zinc-400">
                    {selectedRole.description || "No role description available"}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
