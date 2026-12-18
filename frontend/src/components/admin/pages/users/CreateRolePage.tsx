"use client";

import { useDashboard } from "@/contexts/DashboardContext";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Check, RotateCcw, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AvailablePermissionResponse,
  RoleItem,
  rolesService,
} from "@/services/roles.service";
import { toast } from "sonner";
import type { RoleEditorRouteMode } from "@/components/roles/role-editor-route-mode";

interface PermissionGroup {
  name: string;
  key: string;
  description: string;
  permissions: string[];
}

interface FormState {
  name: string;
  description: string;
  permissions: Record<string, string[]>;
}

const normalizePermissionName = (permission: string) =>
  permission === "update" ? "edit" : permission;

const toTitle = (value: string) =>
  value
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

const toPermissionGroups = (
  payload: AvailablePermissionResponse,
): PermissionGroup[] => {
  const grouped = payload.permissions.reduce<Record<string, Set<string>>>(
    (acc, item) => {
      if (!acc[item.feature]) {
        acc[item.feature] = new Set();
      }

      acc[item.feature].add(normalizePermissionName(item.permission));
      return acc;
    },
    {},
  );

  return Object.entries(grouped).map(([feature, permissions]) => ({
    name: `${toTitle(feature)} Management`,
    key: feature,
    description: `Define ${toTitle(feature).toLowerCase()} access for this role`,
    permissions: [...permissions],
  }));
};

const toFormState = (role: RoleItem): FormState => {
  const grouped = role.permissions.reduce<Record<string, string[]>>(
    (acc, permission) => {
      if (!acc[permission.feature]) {
        acc[permission.feature] = [];
      }

      const normalizedPermission = normalizePermissionName(
        permission.permission,
      );
      if (!acc[permission.feature].includes(normalizedPermission)) {
        acc[permission.feature].push(normalizedPermission);
      }

      return acc;
    },
    {},
  );

  return {
    name: role.name,
    description: role.description || "",
    permissions: grouped,
  };
};

const roleFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Role name must be at least 2 characters")
      .max(80, "Role name cannot exceed 80 characters"),
    description: z
      .string()
      .trim()
      .max(500, "Description cannot exceed 500 characters"),
    permissions: z.record(z.string(), z.array(z.string())),
  })
  .superRefine((value, ctx) => {
    const totalSelected = Object.values(value.permissions).reduce(
      (acc, permissionSet) => acc + permissionSet.length,
      0,
    );

    if (totalSelected < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["permissions"],
        message: "Select at least one permission",
      });
    }
  });

type RoleFormValues = z.infer<typeof roleFormSchema>;

export function CreateRolePage({
  mode,
  roleId,
}: RoleEditorRouteMode) {
  const router = useRouter();
  const isEditMode = mode === "edit";
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();

  const [permissionCatalog, setPermissionCatalog] =
    useState<AvailablePermissionResponse | null>(null);
  const [initialFormData, setInitialFormData] = useState<RoleFormValues>({
    name: "",
    description: "",
    permissions: {},
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    clearErrors,
    setError,
    formState: { errors },
  } = useForm<RoleFormValues>({
    resolver: zodResolver(roleFormSchema),
    defaultValues: {
      name: "",
      description: "",
      permissions: {},
    },
  });

  const formPermissions = watch("permissions");

  const permissionGroups = useMemo(
    () =>
      permissionCatalog
        ? toPermissionGroups(permissionCatalog)
        : ([] as PermissionGroup[]),
    [permissionCatalog],
  );

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);

        const [catalog, existingRole] = await Promise.all([
          rolesService.getAvailablePermissions(),
          isEditMode && roleId
            ? rolesService.getRoleById(roleId)
            : Promise.resolve(null),
        ]);

        setPermissionCatalog(catalog);

        if (existingRole) {
          if (existingRole.isPrimary === 1) {
            toast.error("Predefined roles cannot be edited");
            router.push("/users/roles");
            return;
          }
          const roleFormState = toFormState(existingRole);
          reset(roleFormState);
          setInitialFormData(roleFormState);
        } else {
          const empty: RoleFormValues = {
            name: "",
            description: "",
            permissions: {},
          };
          reset(empty);
          setInitialFormData(empty);
        }
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load role information",
        );
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [isEditMode, roleId, reset, router]);

  const handlePermissionToggle = (groupKey: string, permission: string) => {
    clearErrors("permissions");
    const groupPermissions = formPermissions?.[groupKey] || [];
    const newGroupPermissions = groupPermissions.includes(permission)
      ? groupPermissions.filter((p) => p !== permission)
      : [...groupPermissions, permission];

    setValue(
      "permissions",
      {
        ...formPermissions,
        [groupKey]: newGroupPermissions,
      },
      { shouldDirty: true, shouldValidate: true },
    );
  };

  const handleGroupToggle = (groupKey: string, allPermissions: string[]) => {
    clearErrors("permissions");
    const groupPermissions = formPermissions?.[groupKey] || [];
    const allSelected = allPermissions.every((p) =>
      groupPermissions.includes(p),
    );

    setValue(
      "permissions",
      {
        ...formPermissions,
        [groupKey]: allSelected ? [] : allPermissions,
      },
      { shouldDirty: true, shouldValidate: true },
    );
  };

  const isGroupFullySelected = (groupKey: string, allPermissions: string[]) => {
    const groupPermissions = formPermissions?.[groupKey] || [];
    return (
      allPermissions.length > 0 &&
      allPermissions.every((p) => groupPermissions.includes(p))
    );
  };

  const handleReset = () => {
    reset(initialFormData);
    clearErrors();
  };

  const collectPermissionSlugs = (
    selectedByFeature: Record<string, string[]>,
  ) => {
    if (!permissionCatalog) {
      return [];
    }
    const preferredByFeaturePermission = new Map<
      string,
      AvailablePermissionResponse["permissions"][number]
    >();

    permissionCatalog.permissions.forEach((permission) => {
      const normalizedPermission = normalizePermissionName(
        permission.permission,
      );
      const selectedPermissions = selectedByFeature[permission.feature] || [];
      if (!selectedPermissions.includes(normalizedPermission)) {
        return;
      }

      const mapKey = `${permission.feature}:${normalizedPermission}`;
      const existing = preferredByFeaturePermission.get(mapKey);
      if (!existing || permission.permission === "edit") {
        preferredByFeaturePermission.set(mapKey, permission);
      }
    });

    return [...preferredByFeaturePermission.values()].map(
      (permission) => permission.slug,
    );
  };

  const onSubmit = async (values: RoleFormValues) => {
    const permissionSlugs = collectPermissionSlugs(values.permissions);

    if (!permissionSlugs.length) {
      setError("permissions", {
        type: "manual",
        message: "Select at least one permission",
      });
      toast.error("Please fix the validation errors");
      return;
    }

    try {
      setSaving(true);

      const payload = {
        name: values.name.trim(),
        description: values.description.trim(),
        permissionSlugs,
      };

      if (isEditMode && roleId) {
        await rolesService.updateRole(roleId, payload);
        toast.success("Role updated successfully");
      } else {
        await rolesService.createRole(payload);
        toast.success("Role created successfully");
      }

      router.push("/users/roles");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save role",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title={isEditMode ? "Edit Role" : "Create Role"}
        breadcrumbs={[
          {
            label: "Accounts",
            onClick: () => console.log("Navigate to Accounts"),
          },
          {
            label: "Roles",
            onClick: () => router.push("/users/roles"),
          },
          { label: isEditMode ? "Edit Role" : "Create Role" },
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
            label: saving ? "Saving..." : "Save Changes",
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
                Define the role name and description to help identify its
                purpose and responsibilities.
              </p>
            </div>
            <div className="space-y-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Role Name <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="name"
                  placeholder="e.g. Content Manager"
                  {...register("name")}
                  className={
                    errors.name?.message
                      ? "border-red-500 focus-visible:border-red-500 focus-visible:ring-red-500/30"
                      : ""
                  }
                  disabled={loading}
                />
                {errors.name?.message && (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.name.message}
                  </p>
                )}
              </div>

              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Description
                </Label>
                <Textarea
                  id="description"
                  placeholder="Describe the responsibilities and access level of this role"
                  {...register("description")}
                  className={
                    errors.description?.message
                      ? "border-red-500 focus-visible:border-red-500 focus-visible:ring-red-500/30"
                      : ""
                  }
                  rows={3}
                  disabled={loading}
                />
                {errors.description?.message && (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.description.message}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800"></div>

          <div className="px-4 md:px-6 py-4 md:py-6">
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 mb-6 items-start">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                  Permissions <span className="text-red-500">*</span>
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Select the permissions that users with this role will have.
                  These control what actions they can perform in the system.
                </p>
              </div>
            </div>

            {loading ? (
              <div className="py-10 text-center text-sm text-gray-600 dark:text-zinc-400">
                Loading permissions...
              </div>
            ) : (
              <div className="mt-10">
                {permissionGroups.map((group, index) => (
                  <div key={group.key}>
                    <div
                      className={`grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 items-start py-10 ${index !== permissionGroups.length - 1 ? "border-b border-gray-200 dark:border-zinc-800" : ""}`}
                    >
                      <div>
                        <h4 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                          {group.name}
                        </h4>
                        <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                          {group.description}
                        </p>
                      </div>

                      <div className="flex flex-col gap-3">
                        <div className="flex items-center gap-2">
                          <Checkbox
                            id={`all-${group.key}`}
                            checked={isGroupFullySelected(
                              group.key,
                              group.permissions,
                            )}
                            onCheckedChange={() =>
                              handleGroupToggle(group.key, group.permissions)
                            }
                          />
                          <Label
                            htmlFor={`all-${group.key}`}
                            className="text-xs font-medium text-gray-900 dark:text-white cursor-pointer"
                          >
                            Allow All
                          </Label>
                        </div>

                        <div className="flex flex-wrap gap-x-8 gap-y-3">
                          {group.permissions.map((permission) => (
                            <div
                              key={permission}
                              className="flex items-center gap-2 min-w-[120px]"
                            >
                              <Checkbox
                                id={`${group.key}-${permission}`}
                                checked={
                                  formPermissions?.[group.key]?.includes(
                                    permission,
                                  ) || false
                                }
                                onCheckedChange={() =>
                                  handlePermissionToggle(group.key, permission)
                                }
                              />
                              <Label
                                htmlFor={`${group.key}-${permission}`}
                                className="text-xs font-medium text-gray-700 dark:text-zinc-300 cursor-pointer capitalize"
                              >
                                {permission}
                              </Label>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {errors.permissions?.message && (
              <p className="mt-4 text-xs text-red-500">
                {String(errors.permissions.message)}
              </p>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
