"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { ArrowLeft, Loader2, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePickerKeyboard } from "@/lib/use-picker-keyboard";
import { cn } from "@/components/ui/utils";
import { branchesService, type BranchOption } from "@/services/branches.service";
import {
  departmentsService,
  type DepartmentOption,
} from "@/services/departments.service";
import { usersService } from "@/services/users.service";
import { useAuth } from "@/contexts/AuthContext";
import { QuickCreatePackageModal } from "@/components/tenant/features/services/QuickCreatePackageModal";
import {
  ServiceCatalogueEditor,
  type StaffOption,
} from "@/components/tenant/features/services/ServiceCatalogueEditor";
import {
  saveDraft,
  validateDraft,
  type SavedService,
} from "@/components/tenant/features/services/service-catalogue.actions";
import {
  emptyServiceCatalogueSettings,
  filterServicePickerOptions,
  formatRupees,
  SERVICE_COLOR_PALETTE,
  servicePickerValue,
  type ServiceCatalogueDraft,
  type ServiceKind,
  type ServicePickerOption,
} from "@/components/tenant/features/services/service-catalogue.helpers";

interface ServicePickerSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Consultation services and procedures, in one list. */
  services: ServicePickerOption[];
  packages: ServicePickerOption[];
  /** True while a line is being added to the booking. */
  isAdding: boolean;
  /** Receives `"service:<id>"` / `"procedure:<id>"` / `"package:<id>"`. */
  onSelect: (value: string) => void;
  /** Kinds the user may create. Empty hides the create path entirely. */
  allowedKinds: ServiceKind[];
  /** Fired after a service is created here, so the caller can add and reload it. */
  onCreated: (saved: SavedService) => void;
  /**
   * Fired after a package is built here, with its id. Leaving it out hides the
   * package create path — a caller whose Package tab is not offered has no
   * use for one.
   */
  onPackageCreated?: (packageId: string) => void;
}

type SheetTab = "service" | "package";

/**
 * The picker a booking adds services from.
 *
 * A sheet rather than a dropdown because choosing what a visit is for is a
 * search-and-scan job: reception knows the name, not its position in a list,
 * and needs to see the price before adding. The master's own create form is
 * reachable from the same sheet — a service that does not exist yet is a normal
 * thing to hit mid-booking, and sending reception to another screen to fix it
 * loses the booking they were in the middle of.
 */
export function ServicePickerSheet({
  open,
  onOpenChange,
  services,
  packages,
  isAdding,
  onSelect,
  allowedKinds,
  onCreated,
  onPackageCreated,
}: ServicePickerSheetProps) {
  const [tab, setTab] = useState<SheetTab>("service");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<ServiceCatalogueDraft | null>(null);
  const [saving, setSaving] = useState(false);
  // Holds the name the New Package screen opens with; null while it is shut.
  const [packageCreateName, setPackageCreateName] = useState<string | null>(
    null,
  );
  const { can } = useAuth();
  const canCreatePackage =
    Boolean(onPackageCreated) && can("procedure.packages", "create");
  const closePackageCreate = useCallback(() => setPackageCreateName(null), []);

  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [staff, setStaff] = useState<StaffOption[]>([]);

  // Only fetched once the create form is actually asked for: a booking that
  // just picks an existing service should not pay for three extra requests.
  useEffect(() => {
    if (!draft || branches.length > 0 || departments.length > 0) {
      return;
    }

    let cancelled = false;
    void (async () => {
      const [branchOptions, departmentOptions, staffOptions] =
        await Promise.all([
          branchesService.getBranchOptions().catch(() => [] as BranchOption[]),
          departmentsService
            .getDepartmentOptions()
            .catch(() => [] as DepartmentOption[]),
          usersService
            .getUsers({ status: "active" }, { pageSize: 200 })
            .then((response) =>
              response.data.map((user) => ({
                id: user.id,
                name:
                  [user.profile?.firstName, user.profile?.lastName]
                    .filter(Boolean)
                    .join(" ") || user.email,
                subtitle: user.role?.name ?? null,
              })),
            )
            .catch(() => [] as StaffOption[]),
        ]);

      if (cancelled) {
        return;
      }
      setBranches(branchOptions.filter((branch) => branch.isActive !== false));
      setDepartments(
        departmentOptions.filter((option) => option.isActive !== false),
      );
      setStaff(staffOptions);
    })();

    return () => {
      cancelled = true;
    };
  }, [branches.length, departments.length, draft]);

  const startCreate = useCallback(() => {
    const kind: ServiceKind = allowedKinds.includes("consultation")
      ? "consultation"
      : "procedure";

    setDraft({
      ...emptyServiceCatalogueSettings(),
      kind,
      id: null,
      code: "",
      // Whatever was being searched for is almost always the name of the thing
      // that turned out not to exist.
      name: search.trim(),
      subType: kind === "procedure" ? "Minor" : "New Visit",
      departmentId: "",
      description: "",
      durationValue: "30",
      durationUnit: "minutes",
      price: "0",
      gstPercent: "0",
      isActive: true,
      calendarColor: SERVICE_COLOR_PALETTE[0],
      taxTreatment: "exempt",
    });
  }, [allowedKinds, search]);

  const handleCreate = useCallback(async () => {
    if (!draft) {
      return;
    }

    const invalid = validateDraft(draft);
    if (invalid) {
      toast.error(invalid.message);
      return;
    }

    setSaving(true);
    try {
      const saved = await saveDraft(draft);
      toast.success(`${saved.name} added to services`);
      setDraft(null);
      setSearch("");
      // The caller reloads the master and puts the new service on the booking,
      // so creating it here finishes the job reception started.
      onCreated(saved);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not create this service",
      );
    } finally {
      setSaving(false);
    }
  }, [draft, onCreated]);

  const options = tab === "service" ? services : packages;
  // Memoised so the keyboard highlight survives re-renders that do not change
  // the list — it resets whenever the list itself is a new one.
  const visible = useMemo(
    () => filterServicePickerOptions(options, search),
    [options, search],
  );
  const canCreate =
    tab === "service" ? allowedKinds.length > 0 : canCreatePackage;
  const startCreateForTab = () => {
    if (tab === "service") {
      startCreate();
      return;
    }
    // Whatever was searched for is the package that turned out not to exist.
    setPackageCreateName(search.trim());
  };

  /*
   * ↓ / ↑ walk the matches from the search box and Enter adds the highlighted
   * one — the same `onSelect` a click uses. The list is always on screen, so
   * Escape is not claimed: it still closes the sheet.
   */
  const listboxId = `service-picker-results-${useId()}`;
  const pickOption = (option: ServicePickerOption) =>
    onSelect(servicePickerValue(option));
  const keyboard = usePickerKeyboard({
    open: !draft,
    inline: true,
    options: visible,
    selectable: !isAdding,
    onPick: pickOption,
    listboxId,
  });

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setDraft(null);
          setSearch("");
        }
        onOpenChange(next);
      }}
    >
      <SheetContent
        className={`flex w-full flex-col gap-0 p-0 ${
          draft ? "sm:max-w-3xl" : "sm:max-w-md"
        }`}
      >
        <SheetHeader variant="brand">
          <SheetTitle>
            {draft ? "New service" : "Add service"}
          </SheetTitle>
          <SheetDescription>
            {draft
              ? "Saved to the Services master and added to this booking."
              : "Pick what this visit is for. Prices come from the Services master."}
          </SheetDescription>
        </SheetHeader>

        {draft ? (
          <div className="flex-1 overflow-y-auto p-4">
            <Button
              variant="outline"
              size="sm"
              className="mb-3 h-8 text-xs"
              disabled={saving}
              onClick={() => setDraft(null)}
            >
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              Back to services
            </Button>

            <ServiceCatalogueEditor
              draft={draft}
              onChange={(patch) =>
                setDraft((prev) => (prev ? { ...prev, ...patch } : prev))
              }
              branches={branches}
              staff={staff}
              departments={departments}
              allowedKinds={allowedKinds}
              canEdit
              saving={saving}
              isDirty
              statusLabel={null}
              onSave={() => void handleCreate()}
              onDiscard={() => setDraft(null)}
              onClose={() => setDraft(null)}
            />
          </div>
        ) : (
          <>
            <div className="border-b border-gray-100 px-4 py-3 dark:border-zinc-800">
              <div className="mb-3 grid grid-cols-2 gap-1 rounded-md bg-[var(--brand-primary)]/10 p-1">
                {(["service", "package"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setTab(value)}
                    className={`rounded px-3 py-1.5 text-xs capitalize transition-colors ${
                      tab === value
                        ? "bg-[var(--brand-primary)] text-white shadow-sm"
                        : "text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/10"
                    }`}
                    style={{ fontWeight: 600 }}
                  >
                    {value === "service" ? "Service" : "Package"}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--brand-primary)]" />
                <Input
                  value={search}
                  autoFocus
                  aria-label={`Search ${tab === "service" ? "services" : "packages"} by name`}
                  {...keyboard.comboboxProps}
                  onKeyDown={keyboard.onKeyDown}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search by name"
                  className="h-9 pl-9 text-sm focus-visible:border-[var(--brand-primary)] focus-visible:ring-[var(--brand-primary)]/30"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {visible.length > 0 ? (
                <div
                  id={listboxId}
                  role="listbox"
                  aria-label={
                    tab === "service"
                      ? "Matching services"
                      : "Matching packages"
                  }
                >
                  {visible.map((option, index) => (
                    /*
                     * The whole row is the option, so the keyboard highlight and a
                     * click agree on what "this one" is. The + keeps its look but is
                     * no longer a separate button: a button inside an option is a
                     * control a screen reader cannot reach.
                     */
                    <div
                      key={`${option.kind}-${option.id}`}
                      id={keyboard.optionId(index)}
                      role="option"
                      aria-selected={index === keyboard.activeIndex}
                      aria-disabled={isAdding || undefined}
                      tabIndex={-1}
                      title={`Add ${option.name}`}
                      onMouseMove={() => {
                        if (index !== keyboard.activeIndex)
                          keyboard.setActiveIndex(index);
                      }}
                      onClick={() => {
                        if (!isAdding) pickOption(option);
                      }}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 border-b border-gray-100 px-4 py-3 last:border-b-0 dark:border-zinc-800",
                        "transition-colors",
                        isAdding && "cursor-wait",
                      )}
                      // The same colour the booking will show in on the calendar,
                      // so the two read as one thing. A tint of it across the
                      // whole row, stronger on the highlighted one, so the text
                      // stays readable in both themes.
                      style={{
                        backgroundColor: `color-mix(in srgb, ${option.color} ${
                          index === keyboard.activeIndex ? 24 : 12
                        }%, transparent)`,
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-gray-900 dark:text-white">
                          {option.name}
                        </p>
                        <p className="truncate text-xs text-gray-500 dark:text-zinc-400">
                          {option.subtitle}
                        </p>
                      </div>
                      <span
                        className="shrink-0 text-sm text-[var(--brand-primary)]"
                        style={{ fontWeight: 600 }}
                      >
                        {formatRupees(option.price)}
                      </span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          buttonVariants({ size: "icon", variant: "outline" }),
                          "h-8 w-8 shrink-0 border-[var(--brand-primary)]/40 text-[var(--brand-primary)]",
                          index === keyboard.activeIndex &&
                            "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary)] hover:text-white",
                          isAdding && "opacity-50",
                        )}
                      >
                        {isAdding ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Plus className="h-4 w-4" />
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}

              {visible.length === 0 ? (
                <div className="px-4 py-10 text-center">
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    {search.trim()
                      ? `No ${tab === "service" ? "service" : "package"} matches "${search.trim()}".`
                      : `No ${tab === "service" ? "services" : "packages"} configured yet.`}
                  </p>
                  {/* The service or package that is missing is exactly the one
                      being looked for, so the way to add it sits where the
                      search came up empty. */}
                  {canCreate ? (
                    <Button
                      size="sm"
                      className="mt-3 h-8 bg-[var(--brand-primary)] text-xs text-white hover:bg-[var(--brand-primary)]/90"
                      onClick={startCreateForTab}
                    >
                      <Plus className="mr-1.5 h-3.5 w-3.5" />
                      {tab === "service"
                        ? "Add this to the Services master"
                        : "Create a new package"}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>

            {canCreate && visible.length > 0 ? (
              <div className="border-t border-gray-200 px-4 py-3 dark:border-zinc-800">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 w-full border-dashed border-[var(--brand-primary)]/50 text-xs text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/5 hover:text-[var(--brand-primary)]"
                  onClick={startCreateForTab}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  {tab === "service"
                    ? "Not listed? Add a new service"
                    : "Not listed? Create a new package"}
                </Button>
              </div>
            ) : null}
          </>
        )}

        {/* Inside the sheet so the two layer as one: clicks in the modal do
            not count as clicks outside the sheet. */}
        {packageCreateName !== null && onPackageCreated ? (
          <QuickCreatePackageModal
            initialName={packageCreateName || undefined}
            onClose={closePackageCreate}
            onCreated={(packageId) => {
              setPackageCreateName(null);
              setSearch("");
              onPackageCreated(packageId);
            }}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
