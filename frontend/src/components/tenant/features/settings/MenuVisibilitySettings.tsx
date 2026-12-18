"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, type FieldErrors } from "react-hook-form";
import { toast } from "sonner";
import { Check, ChevronDown, ChevronRight, Loader2, Lock } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  LOCKED_MENU_ITEMS,
  MENU_VISIBILITY_CHANGED_EVENT,
  menuTabKey,
  pickInitialMenuRole,
  setMenuItemVisible,
} from "@/lib/menu-visibility";
import {
  menuVisibilityService,
  type MenuVisibilityRole,
} from "@/services/menu-visibility.service";

/**
 * Settings › General › Menu Visibility (13-11-2026).
 *
 * Pick a role, then switch its top-bar modules and their tabs on or off. Every
 * switch saves straight away — like a switch anywhere else — so there is no
 * second Save button to miss (the page's own "Save Changes" saves the general
 * settings form, not this). Only what the role's users *see* changes; their
 * permissions do not, so a hidden page still opens from a link. Pharmacy-only
 * roles never open this dashboard and are not listed.
 */

const menuVisibilitySchema = z.object({
  roleId: z.string().min(1, "Select a role"),
  hiddenItems: z.array(z.string()).max(500),
});

type MenuVisibilityFormValues = z.infer<typeof menuVisibilitySchema>;
type SaveStatus = "idle" | "saving" | "saved" | "error";

export function MenuVisibilitySettings({ canEdit }: { canEdit: boolean }) {
  const { navigationManifest, user } = useAuth();
  const currentRoleId = user?.roleId ?? null;
  const [roles, setRoles] = useState<MenuVisibilityRole[]>([]);
  // The last state the server confirmed, per role — what a failed save reverts to.
  const savedByRoleRef = useRef<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  // Saves run one after another, each sending the values current when it
  // starts, so quick toggles can never land on the server out of order.
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());

  const {
    control,
    watch,
    reset,
    setValue,
    getValues,
    setError,
    clearErrors,
    handleSubmit,
    formState: { errors },
  } = useForm<MenuVisibilityFormValues>({
    resolver: zodResolver(menuVisibilitySchema),
    defaultValues: { roleId: "", hiddenItems: [] },
  });

  const roleId = watch("roleId");
  const hiddenItems = watch("hiddenItems");
  const hidden = useMemo(() => new Set(hiddenItems), [hiddenItems]);

  const modules = useMemo(
    () =>
      navigationManifest.modules.map((module) => ({
        id: module.id,
        label: module.label,
        tabs: module.tabs.filter((tab) => !tab.shownUnder),
      })),
    [navigationManifest.modules],
  );

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        // Its own role list (dashboard roles, A-Z): the full Roles read is
        // not needed, so a role given only Menu Visibility can use it.
        const [dashboardRoles, current] = await Promise.all([
          menuVisibilityService.getRoles(),
          menuVisibilityService.getSettings(),
        ]);
        if (cancelled) return;
        const hiddenByRole = current?.hiddenByRole ?? {};
        const initialRoleId = pickInitialMenuRole(
          dashboardRoles.map((role) => role.id),
          currentRoleId,
        );
        savedByRoleRef.current = hiddenByRole;
        setRoles(dashboardRoles);
        reset({
          roleId: initialRoleId,
          hiddenItems: hiddenByRole[initialRoleId] ?? [],
        });
      } catch (error) {
        if (!cancelled) {
          const message =
            error instanceof Error
              ? error.message
              : "Failed to load menu visibility";
          setLoadError(message);
          toast.error(message);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [reset, currentRoleId]);

  const onSave = async (values: MenuVisibilityFormValues) => {
    try {
      const updated = await menuVisibilityService.updateRole(
        values.roleId,
        values.hiddenItems,
      );
      savedByRoleRef.current = updated?.hiddenByRole ?? {};
      clearErrors("hiddenItems");
      setSaveStatus("saved");
      // The open shell re-reads the signed-in user's own menus.
      window.dispatchEvent(new Event(MENU_VISIBILITY_CHANGED_EVENT));
      toast.success("Menu visibility saved", { id: "menu-visibility-saved" });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save menu visibility";
      // Put the switches back to what the server actually holds.
      if (getValues("roleId") === values.roleId) {
        setValue(
          "hiddenItems",
          savedByRoleRef.current[values.roleId] ?? [],
        );
      }
      setError("hiddenItems", { type: "server", message });
      setSaveStatus("error");
      toast.error(message);
    }
  };

  const onInvalid = (formErrors: FieldErrors<MenuVisibilityFormValues>) => {
    const message =
      formErrors.roleId?.message ??
      formErrors.hiddenItems?.message ??
      "Menu visibility could not be saved";
    setSaveStatus("error");
    toast.error(message);
  };

  const queueSave = () => {
    setSaveStatus("saving");
    saveChainRef.current = saveChainRef.current.then(() =>
      handleSubmit(onSave, onInvalid)(),
    );
  };

  const selectRole = (nextRoleId: string) => {
    reset({
      roleId: nextRoleId,
      hiddenItems: savedByRoleRef.current[nextRoleId] ?? [],
    });
    setSaveStatus("idle");
  };

  const setVisible = (item: string, visible: boolean) => {
    setValue(
      "hiddenItems",
      setMenuItemVisible(getValues("hiddenItems"), item, visible),
    );
    queueSave();
  };

  const showAll = () => {
    setValue("hiddenItems", []);
    queueSave();
  };

  const toggleExpanded = (moduleId: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(moduleId)) next.delete(moduleId);
      else next.add(moduleId);
      return next;
    });
  };

  if (loading) {
    return (
      <p className="text-xs text-gray-500 dark:text-zinc-400">
        Loading menu visibility...
      </p>
    );
  }

  if (loadError) {
    return <p className="text-xs text-red-500">{loadError}</p>;
  }

  if (roles.length === 0) {
    return (
      <p className="text-xs text-gray-500 dark:text-zinc-400">
        No roles found. Create a role under Team › Roles first.
      </p>
    );
  }

  const visibleModuleCount = modules.filter(
    (module) => !hidden.has(module.id),
  ).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
            Role
          </Label>
          <Controller
            name="roleId"
            control={control}
            render={({ field }) => (
              <Select value={field.value} onValueChange={selectRole}>
                <SelectTrigger aria-label="Role">
                  <SelectValue placeholder="Select a role" />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((role) => (
                    <SelectItem key={role.id} value={role.id}>
                      {role.name}
                      {role.id === currentRoleId ? " (your role)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          {errors.roleId?.message && (
            <p className="mt-1 text-xs text-red-500">{errors.roleId.message}</p>
          )}
        </div>
        <div className="flex items-center gap-3 sm:pb-2.5">
          <SaveStatusText status={saveStatus} />
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            {visibleModuleCount} of {modules.length} modules shown
          </p>
        </div>
      </div>

      <div className="border border-gray-200 dark:border-zinc-800 rounded-md divide-y divide-gray-200 dark:divide-zinc-800">
        {modules.map((module) => {
          const moduleLocked = LOCKED_MENU_ITEMS.has(module.id);
          const moduleShown = moduleLocked || !hidden.has(module.id);
          const isExpanded = expanded.has(module.id);
          const shownTabs = module.tabs.filter(
            (tab) => !hidden.has(menuTabKey(module.id, tab.id)),
          ).length;
          return (
            <div key={module.id}>
              <div className="flex items-center gap-2 px-3 py-2">
                <button
                  type="button"
                  onClick={() => toggleExpanded(module.id)}
                  aria-expanded={isExpanded}
                  aria-label={`${isExpanded ? "Collapse" : "Expand"} ${module.label} tabs`}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-gray-400 hover:text-gray-700 dark:text-zinc-500 dark:hover:text-zinc-200 cursor-pointer"
                >
                  {isExpanded ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                </button>
                <span
                  className={`flex-1 text-sm font-medium ${
                    moduleShown
                      ? "text-gray-900 dark:text-white"
                      : "text-gray-400 dark:text-zinc-500"
                  }`}
                >
                  {module.label}
                </span>
                <span className="text-xs text-gray-500 dark:text-zinc-400">
                  {shownTabs}/{module.tabs.length} tabs
                </span>
                {moduleLocked && (
                  <Lock
                    className="h-3.5 w-3.5 text-gray-400 dark:text-zinc-500"
                    aria-label="Always shown"
                  />
                )}
                <Switch
                  checked={moduleShown}
                  disabled={!canEdit || moduleLocked}
                  onCheckedChange={(checked) => setVisible(module.id, checked)}
                  aria-label={`Show ${module.label}`}
                />
              </div>

              {isExpanded && (
                <div className="bg-gray-50 dark:bg-zinc-950 px-3 py-1">
                  {module.tabs.map((tab) => {
                    const key = menuTabKey(module.id, tab.id);
                    const tabLocked = LOCKED_MENU_ITEMS.has(key);
                    const tabShown = tabLocked || !hidden.has(key);
                    return (
                      <div
                        key={key}
                        className="flex items-center gap-2 py-1.5 pl-8"
                      >
                        <span
                          className={`flex-1 text-xs ${
                            moduleShown && tabShown
                              ? "text-gray-700 dark:text-zinc-300"
                              : "text-gray-400 dark:text-zinc-500"
                          }`}
                        >
                          {tab.label}
                        </span>
                        {tabLocked && (
                          <Lock
                            className="h-3 w-3 text-gray-400 dark:text-zinc-500"
                            aria-label="Always shown"
                          />
                        )}
                        <Switch
                          checked={tabShown}
                          disabled={!canEdit || tabLocked || !moduleShown}
                          onCheckedChange={(checked) => setVisible(key, checked)}
                          aria-label={`Show ${module.label} › ${tab.label}`}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {errors.hiddenItems?.message && (
        <p className="text-xs text-red-500">{errors.hiddenItems.message}</p>
      )}

      {canEdit && (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={hiddenItems.length === 0 || !roleId}
            onClick={showAll}
          >
            Show all
          </Button>
        </div>
      )}
    </div>
  );
}

function SaveStatusText({ status }: { status: SaveStatus }) {
  if (status === "saving") {
    return (
      <span className="flex items-center gap-1 text-xs text-gray-500 dark:text-zinc-400">
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
        Saving...
      </span>
    );
  }
  if (status === "saved") {
    return (
      <span className="flex items-center gap-1 text-xs text-green-600 dark:text-green-500">
        <Check className="h-3 w-3" aria-hidden="true" />
        Saved
      </span>
    );
  }
  return null;
}
