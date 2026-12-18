/**
 * Which Procedure routes open as a dialog over the list, and what each is called.
 *
 * Kept apart from the components that render them so the table is plain data:
 * the order of these patterns is load-bearing, and a test can check it without
 * mounting fifteen screens.
 */

export type ProcedureModalRouteKey =
  | "room-add"
  | "room-edit"
  | "room-duplicate"
  | "room-schedule"
  | "room-view"
  | "equipment-add"
  | "equipment-edit"
  | "equipment-view"
  | "consumable-add"
  | "consumable-edit"
  | "consumable-view"
  | "supplier-add"
  | "supplier-edit"
  | "supplier-view"
  | "purchase-order-add"
  | "purchase-order-edit"
  | "purchase-order-view"
  | "package-add"
  | "package-edit"
  | "package-view"
  | "procedure-add"
  | "procedure-edit"
  | "procedure-view";

export type ProcedureModalRoute = {
  key: ProcedureModalRouteKey;
  pattern: RegExp;
  title: string;
  size: "default" | "wide";
};

/*
 * Matching is first-wins, exactly as it is in the navigation manifest.
 *
 * Every `add` and every literal sub-page therefore has to precede the `:id`
 * rule for its own subtree, because `:id` matches any single segment and would
 * otherwise claim the word — `/rooms/schedule` opening a detail screen for a
 * room named "schedule".
 */
export const PROCEDURE_MODAL_ROUTES: ProcedureModalRoute[] = [
  // Rooms — the same screens serve OPD procedure rooms (Procedure Master) and
  // ward rooms (Hospital Infrastructure). The prefix group is non-capturing so
  // `match[1]` is still the room id. Duplicate exists only under Hospital
  // Infrastructure.
  {
    key: "room-add",
    pattern: /^\/(?:procedure-master|hospital-infrastructure\/manage)\/rooms\/add$/,
    title: "Create Room",
    size: "wide",
  },
  {
    key: "room-edit",
    pattern: /^\/(?:procedure-master|hospital-infrastructure\/manage)\/rooms\/([^/]+)\/edit$/,
    title: "Edit Room",
    size: "wide",
  },
  {
    key: "room-duplicate",
    pattern: /^\/hospital-infrastructure\/manage\/rooms\/([^/]+)\/duplicate$/,
    title: "Duplicate Room",
    size: "wide",
  },
  {
    key: "room-schedule",
    pattern: /^\/(?:procedure-master|hospital-infrastructure\/manage)\/rooms\/([^/]+)\/schedule$/,
    title: "Room Schedule",
    size: "wide",
  },
  {
    key: "room-schedule",
    pattern: /^\/(?:procedure-master|hospital-infrastructure\/manage)\/rooms\/schedule$/,
    title: "Room Schedule",
    size: "wide",
  },
  {
    key: "room-view",
    pattern: /^\/(?:procedure-master|hospital-infrastructure\/manage)\/rooms\/([^/]+)$/,
    title: "Room Details",
    size: "wide",
  },

  // Equipment
  {
    key: "equipment-add",
    pattern: /^\/procedure-master\/equipment\/add$/,
    title: "Create Equipment",
    size: "wide",
  },
  {
    key: "equipment-edit",
    pattern: /^\/procedure-master\/equipment\/([^/]+)\/edit$/,
    title: "Edit Equipment",
    size: "wide",
  },
  {
    key: "equipment-view",
    pattern: /^\/procedure-master\/equipment\/([^/]+)$/,
    title: "Equipment Details",
    size: "wide",
  },

  // Consumables
  {
    key: "consumable-add",
    pattern: /^\/procedure-master\/consumables\/add$/,
    title: "Create Consumable",
    size: "wide",
  },
  {
    key: "consumable-edit",
    pattern: /^\/procedure-master\/consumables\/([^/]+)\/edit$/,
    title: "Edit Consumable",
    size: "wide",
  },
  {
    key: "consumable-view",
    pattern: /^\/procedure-master\/consumables\/([^/]+)$/,
    title: "Consumable Details",
    size: "wide",
  },

  // Suppliers
  {
    key: "supplier-add",
    pattern: /^\/procedure-master\/suppliers\/add$/,
    title: "Create Supplier",
    size: "default",
  },
  {
    key: "supplier-edit",
    pattern: /^\/procedure-master\/suppliers\/([^/]+)\/edit$/,
    title: "Edit Supplier",
    size: "default",
  },
  {
    key: "supplier-view",
    pattern: /^\/procedure-master\/suppliers\/([^/]+)$/,
    title: "Supplier Details",
    size: "default",
  },

  // Purchase orders
  {
    key: "purchase-order-add",
    pattern: /^\/procedure-master\/purchase-orders\/add$/,
    title: "Create Purchase Order",
    size: "wide",
  },
  {
    key: "purchase-order-edit",
    pattern: /^\/procedure-master\/purchase-orders\/([^/]+)\/edit$/,
    title: "Edit Purchase Order",
    size: "wide",
  },
  {
    key: "purchase-order-view",
    pattern: /^\/procedure-master\/purchase-orders\/([^/]+)$/,
    title: "Purchase Order Details",
    size: "wide",
  },

  // Packages
  {
    key: "package-add",
    pattern: /^\/procedure-master\/packages\/add$/,
    title: "Create Package",
    size: "wide",
  },
  {
    key: "package-edit",
    pattern: /^\/procedure-master\/packages\/([^/]+)\/edit$/,
    title: "Edit Package",
    size: "wide",
  },
  {
    key: "package-view",
    pattern: /^\/procedure-master\/packages\/([^/]+)$/,
    title: "Package Details",
    size: "wide",
  },

  // Procedure catalog
  {
    key: "procedure-add",
    pattern: /^\/procedures\/catalog\/add$/,
    title: "Create Procedure",
    size: "wide",
  },
  {
    key: "procedure-edit",
    pattern: /^\/procedures\/catalog\/([^/]+)\/edit$/,
    title: "Edit Procedure",
    size: "wide",
  },
  {
    key: "procedure-view",
    pattern: /^\/procedures\/catalog\/([^/]+)$/,
    title: "Procedure Details",
    size: "wide",
  },
];

export type ProcedureModalRouteMatch = {
  key: ProcedureModalRouteKey;
  /** Empty for routes that address no particular record, such as `add`. */
  id: string;
  path: string;
  title: string;
  size: "default" | "wide";
};

export function matchProcedureModalRoute(
  path: string,
): ProcedureModalRouteMatch | null {
  // A query string and a trailing slash are the router's business, not a
  // different screen.
  const clean = path.split("?")[0].replace(/\/+$/, "") || "/";

  for (const route of PROCEDURE_MODAL_ROUTES) {
    const match = clean.match(route.pattern);
    if (match) {
      return {
        key: route.key,
        id: match[1] ?? "",
        path: clean,
        title: route.title,
        size: route.size,
      };
    }
  }
  return null;
}
