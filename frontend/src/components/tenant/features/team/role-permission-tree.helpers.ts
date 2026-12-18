/**
 * Reshapes the flat permission catalogue into the sidebar's own shape: modules
 * on the outside, the pages inside each one, and the remaining actions filed
 * underneath.
 *
 * The editor used to list every permission as a flat run of "X Management"
 * groups in alphabetical order, so there was no way to tell which checkbox
 * governed which part of the app — or to turn a whole module off. Grouping by
 * the navigation tree makes both obvious, and because the tree is derived from
 * the route rules the runtime enforces, a page ticked here is a page the user
 * can actually open.
 */

/** A permission split into the two halves the form state is keyed by. */
export type RolePermissionRef = {
  /** Feature segment of the slug, e.g. `nav.opd.appointments`. */
  feature: string;
  /** Action segment, e.g. `read`. */
  action: string;
  slug: string;
};

export type RolePermissionPage = RolePermissionRef & {
  tabId: string;
  label: string;
};

export type RolePermissionActionGroup = {
  feature: string;
  label: string;
  actions: RolePermissionRef[];
};

export type RolePermissionModule = {
  id: string;
  label: string;
  /** Sidebar tabs, each with the permission that decides it is shown. */
  pages: RolePermissionPage[];
  /** Everything else the module owns — imports, approvals, POS actions. */
  actionGroups: RolePermissionActionGroup[];
  /**
   * The everyday actions (Read, Create, Edit, Delete, Import, Export, Status)
   * this module uses, in display order, so each row puts them in the same
   * column. Anything else — a sign-off, a record step, Adjust — follows that
   * row's columns rather than widening every row.
   */
  actionColumns: string[];
  /** Every permission under this module, for the module-level switch. */
  allPermissions: RolePermissionRef[];
};

export type CataloguePermission = { feature: string; permission: string };

/**
 * The navigation tree and module lookup, passed in rather than imported.
 *
 * Keeps this file a pure function of its inputs: the tests can drive it with a
 * small fixture instead of the real 90-tab tree, and it does not drag a `@/`
 * alias into a module the test runner has to resolve.
 */
export type NavigationSource = {
  /**
   * Readonly, because in the app this is the compiled navigation manifest and
   * nothing here may edit it. Structural, rather than importing the manifest
   * type, so the tests can drive this with a three-tab fixture.
   */
  tree: ReadonlyArray<{
    id: string;
    label: string;
    tabs: ReadonlyArray<{ id: string; label: string; permission: string }>;
  }>;
  resolveModule: (slug: string) => string | null;
  /**
   * Modules the editor must not offer at all — neither as their own section nor
   * as loose actions under "Other".
   */
  hiddenModuleIds?: ReadonlySet<string>;
};

const UNGROUPED_MODULE_ID = "other";

export const toPermissionSlug = (feature: string, action: string) =>
  `tenant:${feature}:${action}`;

export const toTitle = (value: string) =>
  value
    .split(/[._-]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

/**
 * Names for permissions whose raw feature/action reads poorly. OPD's three
 * actions are named the way the clinic speaks of them (28-10-2026).
 */
const ACTION_GROUP_LABELS: Record<string, string> = {
  "opd.appointment": "Appointments",
  "opd.consultation": "Consultation",
  // Named as the Medical Masters tabs are.
  "medical-masters.diagnoses": "Diagnosis",
  "medical-masters.pre-op-checklists": "Pre-Op Checklist",
  "medical-masters.post-op-instructions": "Post-Op Instructions",
  "medical-masters.prescription-templates": "Prescription Templates",
  // Named as the Procedure Master tabs are.
  "procedure.room-masters": "Room Masters",
  "procedure.equipment": "Equipment",
  "procedure.consumables": "Consumables",
  "procedure.rooms": "Rooms",
  "procedure.suppliers": "Suppliers",
  "procedure.purchase-orders": "Purchase Orders",
  "procedure.packages": "Packages",
};

const ACTION_LABELS: Record<string, string> = {
  "tenant:opd.appointment:booking": "Booking",
  "tenant:opd.consultation:emr": "EMR",
  "tenant:opd.consultation:view": "View EMR",
  // The Procedure Record's five steps, named as its step bar names them.
  "tenant:procedure.record:sessions": "Previous Sessions",
  "tenant:procedure.record:consultation": "Today's Consultation",
  "tenant:procedure.record:record": "Procedure Record",
  "tenant:procedure.record:plan": "Plan Procedure / Package",
  "tenant:procedure.record:costs": "Costs & Printout",
};

/**
 * The order actions are shown in, so Read, Create, Edit, Delete and Import
 * sit in the same place on every row. Unlisted actions follow, A–Z.
 */
const ACTION_ORDER = [
  "read",
  "booking",
  "emr",
  "view",
  "create",
  "edit",
  "delete",
  "import",
  "export",
  "status",
  // Procedure Record steps, in step order.
  "sessions",
  "consultation",
  "record",
  "plan",
  "costs",
];

/** Actions that get a fixed column in a module's rows. */
const COLUMN_ACTIONS = new Set([
  "read",
  "create",
  "edit",
  "delete",
  "import",
  "export",
  "status",
]);

const actionRank = (action: string) => {
  const index = ACTION_ORDER.indexOf(action);
  return index === -1 ? ACTION_ORDER.length : index;
};

export const compareActions = (a: string, b: string) =>
  actionRank(a) - actionRank(b) || a.localeCompare(b);

/**
 * A group's label without the module's own name in front: under Medical
 * Masters, "Medical Masters Allergies" reads as "Allergies".
 */
const withoutModulePrefix = (label: string, moduleLabel: string) => {
  const prefix = `${moduleLabel.toLowerCase()} `;
  return label.toLowerCase().startsWith(prefix) && label.length > prefix.length
    ? label.slice(prefix.length)
    : label;
};

/** The checkbox label for an action; the raw action name when unnamed. */
export const permissionActionLabel = (ref: { slug: string; action: string }) =>
  ACTION_LABELS[ref.slug] ?? ref.action;

/**
 * `update` is stored as `edit` by the existing form state, so the catalogue is
 * normalised the same way here — otherwise a permission would render unticked
 * while the role actually holds it.
 */
export const normalizePermissionAction = (permission: string) =>
  permission === "update" ? "edit" : permission;

export function buildRolePermissionTree(
  catalogue: CataloguePermission[],
  navigation: NavigationSource,
): RolePermissionModule[] {
  const available = new Map<string, RolePermissionRef>();
  for (const item of catalogue) {
    const action = normalizePermissionAction(item.permission);
    const slug = toPermissionSlug(item.feature, action);
    if (!available.has(slug)) {
      available.set(slug, { feature: item.feature, action, slug });
    }
  }

  const claimed = new Set<string>();
  const modules: RolePermissionModule[] = [];
  const hidden = navigation.hiddenModuleIds ?? new Set<string>();
  const isHidden = (slug: string) => {
    const moduleId = navigation.resolveModule(slug);
    return moduleId !== null && hidden.has(moduleId);
  };

  for (const navModule of navigation.tree) {
    if (hidden.has(navModule.id)) {
      continue;
    }
    const pages: RolePermissionPage[] = [];

    for (const tab of navModule.tabs) {
      // A tab whose permission the backend does not (yet) publish is skipped
      // rather than rendered dead: ticking it could never take effect.
      const ref = available.get(tab.permission);
      if (!ref || claimed.has(ref.slug)) {
        continue;
      }
      claimed.add(ref.slug);
      pages.push({ ...ref, tabId: tab.id, label: tab.label });
    }

    modules.push({
      id: navModule.id,
      label: navModule.label,
      pages,
      actionGroups: [],
      actionColumns: [],
      allPermissions: [...pages],
    });
  }

  const byId = new Map(modules.map((module) => [module.id, module]));
  const ungrouped: RolePermissionRef[] = [];

  for (const ref of available.values()) {
    if (claimed.has(ref.slug)) {
      continue;
    }
    // A hidden module's actions are dropped rather than falling through to
    // "Other": skipping only its section would move every one of its
    // permissions into that bucket, which shows more of the module than
    // leaving it in place did.
    if (isHidden(ref.slug)) {
      continue;
    }
    const moduleId = navigation.resolveModule(ref.slug);
    const target = moduleId ? byId.get(moduleId) : undefined;
    if (!target) {
      ungrouped.push(ref);
      continue;
    }
    addAction(target, ref);
  }

  // Nothing is dropped by accident: a permission the map cannot place still has
  // to be grantable, or the editor would quietly remove access an admin used to
  // have. Only an explicitly hidden module is withheld, above.
  if (ungrouped.length) {
    const other: RolePermissionModule = {
      id: UNGROUPED_MODULE_ID,
      label: "Other",
      pages: [],
      actionGroups: [],
      actionColumns: [],
      allPermissions: [],
    };
    for (const ref of ungrouped) {
      addAction(other, ref);
    }
    modules.push(other);
  }

  for (const entry of modules) {
    // A group named like one of the module's tabs sits in that tab's place;
    // the rest follow, A–Z.
    const tabOrder = new Map(
      (navigation.tree.find((item) => item.id === entry.id)?.tabs ?? []).map(
        (tab, index) => [tab.label.toLowerCase(), index] as const,
      ),
    );
    const rank = (label: string) =>
      tabOrder.get(label.toLowerCase()) ?? Number.MAX_SAFE_INTEGER;
    entry.actionGroups.sort(
      (a, b) => rank(a.label) - rank(b.label) || a.label.localeCompare(b.label),
    );
    const columns = new Set<string>();
    for (const group of entry.actionGroups) {
      group.actions.sort((a, b) => compareActions(a.action, b.action));
      for (const action of group.actions) {
        if (COLUMN_ACTIONS.has(action.action)) columns.add(action.action);
      }
    }
    entry.actionColumns = [...columns].sort(compareActions);
  }

  return modules.filter(
    (entry) => entry.pages.length > 0 || entry.actionGroups.length > 0,
  );
}

// Named `owner` rather than `module`: Next forbids assigning to that identifier.
function addAction(owner: RolePermissionModule, ref: RolePermissionRef) {
  let group = owner.actionGroups.find((item) => item.feature === ref.feature);
  if (!group) {
    group = {
      feature: ref.feature,
      label:
        ACTION_GROUP_LABELS[ref.feature] ??
        withoutModulePrefix(toTitle(ref.feature), owner.label),
      actions: [],
    };
    owner.actionGroups.push(group);
  }
  group.actions.push(ref);
  owner.allPermissions.push(ref);
}

/** Whether every permission in the list is currently granted. */
export function areAllGranted(
  permissions: RolePermissionRef[],
  granted: Record<string, string[]>,
): boolean {
  return (
    permissions.length > 0 &&
    permissions.every((ref) => granted[ref.feature]?.includes(ref.action))
  );
}

/** How many of the listed permissions are granted, for the module summary. */
export function countGranted(
  permissions: RolePermissionRef[],
  granted: Record<string, string[]>,
): number {
  return permissions.filter((ref) => granted[ref.feature]?.includes(ref.action))
    .length;
}

/**
 * Grants or clears a whole list at once, used by the module and page switches.
 * Returns a new map rather than mutating, so it drops straight into form state.
 */
export function setPermissions(
  granted: Record<string, string[]>,
  permissions: RolePermissionRef[],
  enabled: boolean,
): Record<string, string[]> {
  const next: Record<string, string[]> = { ...granted };

  for (const ref of permissions) {
    const current = new Set(next[ref.feature] ?? []);
    if (enabled) {
      current.add(ref.action);
    } else {
      current.delete(ref.action);
    }
    next[ref.feature] = [...current];
  }

  return next;
}
