"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Loader2, RotateCcw } from "lucide-react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  AvailablePermissionResponse,
  RoleItem,
  rolesService,
} from "@/services/roles.service";
import type { RoleEditorRouteMode } from "@/components/roles/role-editor-route-mode";
import {
  hiddenRoleEditorModuleIds,
  resolvePermissionModule,
} from "@/lib/tenant-permissions";
import {
  areAllGranted,
  buildRolePermissionTree,
  countGranted,
  permissionActionLabel,
  setPermissions,
  type RolePermissionModule,
  type RolePermissionRef,
} from "./role-permission-tree.helpers";
const LOCKED_TENANT_ROLE_NAME = "Tenant Admin";

interface FormState {
  name: string;
  description: string;
  permissions: Record<string, string[]>;
}

const normalizePermissionName = (permission: string) =>
  permission === "update" ? "edit" : permission;

const toFormState = (role: RoleItem): FormState => {
  const grouped = role.permissions.reduce<Record<string, string[]>>(
    (acc, permission) => {
      if (!acc[permission.feature]) {
        acc[permission.feature] = [];
      }

      const normalized = normalizePermissionName(permission.permission);
      if (!acc[permission.feature].includes(normalized)) {
        acc[permission.feature].push(normalized);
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

function mapApiValidationError(
  message: string,
  setError: ReturnType<typeof useForm<RoleFormValues>>["setError"],
): boolean {
  const lowered = message.toLowerCase();
  if (lowered.includes("name")) {
    setError("name", { type: "server", message });
    return true;
  }
  if (lowered.includes("description")) {
    setError("description", { type: "server", message });
    return true;
  }
  if (lowered.includes("permission")) {
    setError("permissions", { type: "server", message });
    return true;
  }
  return false;
}

export function TenantCreateRolePage({
  mode,
  roleId,
}: RoleEditorRouteMode) {
  const isEditMode = mode === "edit";
  const { can, checkSession, navigationManifest } = useAuth();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const canSaveRole = isEditMode
    ? can("role", ["update", "edit"])
    : can("role", "create");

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

  // The catalogue arrives flat. Reshaping it into the sidebar's own
  // module -> page -> action structure is what lets an admin see which
  // checkbox governs which part of the app, and switch a whole module off.
  // The tree comes from the same manifest the sidebar is built from, so a page
  // ticked here is a tab the user can actually open — the editor cannot drift
  // from what the shell renders, because there is only one description of it.
  const permissionModules = useMemo(
    () =>
      permissionCatalog && navigationManifest.isLoaded
        ? buildRolePermissionTree(permissionCatalog.permissions, {
            tree: navigationManifest.modules,
            resolveModule: (slug) =>
              resolvePermissionModule(navigationManifest, slug),
            hiddenModuleIds: hiddenRoleEditorModuleIds(navigationManifest),
          })
        : ([] as RolePermissionModule[]),
    [permissionCatalog, navigationManifest],
  );

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        if (!canSaveRole) {
          toast.error(
            isEditMode
              ? "You do not have permission to edit roles"
              : "You do not have permission to create roles",
          );
          navigateTo("/team/roles", { replace: true });
          return;
        }

        const [catalog, existingRole] = await Promise.all([
          rolesService.getAvailablePermissions(),
          isEditMode && roleId
            ? rolesService.getRoleById(roleId)
            : Promise.resolve(null),
        ]);

        setPermissionCatalog(catalog);

        if (existingRole) {
          if (
            existingRole.isPrimary === 1 &&
            existingRole.name === LOCKED_TENANT_ROLE_NAME
          ) {
            toast.error("Tenant Admin role cannot be edited");
            navigateTo("/team/roles", { replace: true });
            return;
          }

          const roleFormState = toFormState(existingRole);
          reset(roleFormState);
          setInitialFormData(roleFormState);
        } else {
          const empty = { name: "", description: "", permissions: {} };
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
  }, [canSaveRole, isEditMode, navigateTo, reset, roleId]);

  /** One action's checkbox and label in the role editor's action rows. */
  const renderActionToggle = (action: RolePermissionRef) => (
    <>
      <Checkbox
        id={`action-${action.slug}`}
        checked={
          formPermissions?.[action.feature]?.includes(action.action) || false
        }
        onCheckedChange={() =>
          handlePermissionToggle(action.feature, action.action)
        }
      />
      <Label
        htmlFor={`action-${action.slug}`}
        className="cursor-pointer text-xs capitalize text-gray-700 dark:text-zinc-300"
      >
        {permissionActionLabel(action)}
      </Label>
    </>
  );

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

  /**
   * Turns a whole module on or off.
   *
   * Clearing every permission under a module is what removes it from the
   * sidebar: navigation drops a module once none of its pages are permitted,
   * and the route guard refuses the same paths, so there is no hidden-but-
   * reachable state to keep in step.
   */
  const handleModuleToggle = (
    module: RolePermissionModule,
    enabled: boolean,
  ) => {
    clearErrors("permissions");
    setValue(
      "permissions",
      setPermissions(formPermissions ?? {}, module.allPermissions, enabled),
      { shouldDirty: true, shouldValidate: true },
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
      const normalizedPermission = normalizePermissionName(permission.permission);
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
        await checkSession();
        toast.success("Role updated successfully");
      } else {
        await rolesService.createRole(payload);
        await checkSession();
        toast.success("Role created successfully");
      }

      navigateTo("/team/roles");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save role";
      if (mapApiValidationError(message, setError)) {
        toast.error("Please fix the highlighted field and try again");
      } else {
        toast.error(message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title={isEditMode ? "Edit Role" : "Create Role"}
        breadcrumbs={[
          { label: "Team", onClick: () => console.log("Navigate") },
          { label: "Roles", onClick: () => navigateTo("/team/roles") },
          { label: isEditMode ? "Edit Role" : "Create Role" },
        ]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: handleReset,
            variant: "outline",
            disabled: loading || saving || !canSaveRole,
          },
          ...(canSaveRole
            ? [
                {
                  label: saving
                    ? isEditMode
                      ? "Saving..."
                      : "Creating..."
                    : isEditMode
                      ? "Save Changes"
                      : "Create Role",
                  icon: saving ? Loader2 : Check,
                  onClick: handleSubmit(onSubmit),
                  variant: "primary" as const,
                  disabled: loading || saving,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 py-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Basic Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Define the role name and description.
              </p>
            </div>
            <div className="space-y-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Role Name
                </Label>
                <Input
                  placeholder="e.g. Senior Doctor"
                  {...register("name")}
                  className={
                    errors.name?.message
                      ? "border-red-500 focus-visible:border-red-500 focus-visible:ring-red-500/30"
                      : ""
                  }
                  disabled={loading}
                />
                {errors.name?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.name.message}</p>
                )}
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Description
                </Label>
                <Textarea
                  placeholder="Brief description of the role and its responsibilities"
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

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          <div className="px-4 md:px-6 py-4 md:py-6">
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 mb-6 items-start">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                  Permissions
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Select the permissions for this role. These determine what the
                  staff members with this role can access.
                </p>
              </div>
            </div>

            {loading ? (
              <div className="py-10 text-center text-sm text-gray-600 dark:text-zinc-400">
                Loading permissions...
              </div>
            ) : (
              <div className="mt-8 flex flex-col gap-4">
                {permissionModules.map((module) => {
                  const grantedCount = countGranted(
                    module.allPermissions,
                    formPermissions ?? {},
                  );
                  const moduleOn = grantedCount > 0;
                  const moduleFull = areAllGranted(
                    module.allPermissions,
                    formPermissions ?? {},
                  );

                  return (
                    <section
                      key={module.id}
                      className="rounded-lg border border-gray-200 dark:border-zinc-800"
                    >
                      {/* Module row. Turning it off clears everything beneath,
                          which is what removes the module from the sidebar —
                          navigation hides a module once none of its pages are
                          permitted. */}
                      <div className="flex items-center gap-3 border-b border-gray-200 px-4 py-3 dark:border-zinc-800">
                        <Checkbox
                          id={`module-${module.id}`}
                          checked={moduleFull}
                          onCheckedChange={() =>
                            handleModuleToggle(module, !moduleFull)
                          }
                        />
                        <Label
                          htmlFor={`module-${module.id}`}
                          className="cursor-pointer text-sm font-semibold text-gray-900 dark:text-white"
                        >
                          {module.label}
                        </Label>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[0.6875rem] ${
                            moduleOn
                              ? "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
                              : "bg-gray-100 text-gray-500 dark:bg-zinc-800 dark:text-zinc-400"
                          }`}
                        >
                          {moduleOn
                            ? `${grantedCount} of ${module.allPermissions.length} on`
                            : "Hidden from sidebar"}
                        </span>
                      </div>

                      <div className="flex flex-col gap-4 px-4 py-4">
                        {module.pages.length > 0 && (
                          <div>
                            <p className="mb-2 text-xs font-medium text-gray-500 dark:text-zinc-400">
                              Pages — untick to hide a tab from this module
                            </p>
                            <div className="flex flex-wrap gap-x-6 gap-y-2">
                              {module.pages.map((page) => (
                                <div
                                  key={page.slug}
                                  className="flex min-w-[170px] items-center gap-2"
                                >
                                  <Checkbox
                                    id={`page-${module.id}-${page.tabId}`}
                                    checked={
                                      formPermissions?.[page.feature]?.includes(
                                        page.action,
                                      ) || false
                                    }
                                    onCheckedChange={() =>
                                      handlePermissionToggle(
                                        page.feature,
                                        page.action,
                                      )
                                    }
                                  />
                                  <Label
                                    htmlFor={`page-${module.id}-${page.tabId}`}
                                    className="cursor-pointer text-xs font-medium text-gray-700 dark:text-zinc-300"
                                  >
                                    {page.label}
                                  </Label>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {module.actionGroups.length > 0 && (
                          <div>
                            <p className="mb-2 text-xs font-medium text-gray-500 dark:text-zinc-400">
                              {module.pages.length > 0
                                ? "Other actions — what this role may do inside those pages"
                                : "Actions"}
                            </p>
                            <div className="flex flex-col gap-2">
                              {module.actionGroups.map((group) => (
                                <div
                                  key={group.feature}
                                  className="grid gap-x-4 gap-y-1 sm:grid-cols-[220px_1fr] sm:items-baseline"
                                >
                                  <span className="text-xs text-gray-600 dark:text-zinc-400">
                                    {group.label}
                                  </span>
                                  {/* Read, Create, Edit… sit in fixed
                                      columns so they line up row under row (a
                                      missing one leaves its cell empty); other
                                      actions follow them. A row with none of
                                      the column actions starts at the left. */}
                                  <div className="flex flex-wrap items-center gap-y-1">
                                    {(group.actions.some((item) =>
                                      module.actionColumns.includes(item.action),
                                    )
                                      ? module.actionColumns
                                      : []
                                    ).map((column) => {
                                      const action = group.actions.find(
                                        (item) => item.action === column,
                                      );
                                      return (
                                        <div
                                          key={column}
                                          className="flex w-[130px] shrink-0 items-center gap-2"
                                        >
                                          {action ? renderActionToggle(action) : null}
                                        </div>
                                      );
                                    })}
                                    {group.actions
                                      .filter(
                                        (item) =>
                                          !module.actionColumns.includes(
                                            item.action,
                                          ),
                                      )
                                      .map((action) => (
                                        <div
                                          key={action.slug}
                                          className="mr-5 flex items-center gap-2"
                                        >
                                          {renderActionToggle(action)}
                                        </div>
                                      ))}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </section>
                  );
                })}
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
