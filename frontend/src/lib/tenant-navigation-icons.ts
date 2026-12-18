import {
  BarChart3,
  BedDouble,
  Boxes,
  Building2,
  CircleDot,
  ClipboardList,
  Droplet,
  Droplets,
  FlaskConical,
  Heart,
  Hospital,
  LayoutDashboard,
  MessageSquare,
  PhoneCall,
  Pill,
  Receipt,
  Shield,
  Siren,
  Stethoscope,
  Syringe,
  Wrench,
} from "lucide-react";

/**
 * Icon name → component, for the names the navigation manifest sends.
 *
 * The manifest carries a *name* rather than an icon because an icon is a React
 * component: it cannot be serialised, and a bundler cannot tree-shake an import
 * chosen at runtime. This registry is the one place the tenant navigation still
 * needs a literal, and it is a rendering detail rather than a description of the
 * application — adding a module means adding a name here only if it wants an
 * icon nothing else already uses.
 *
 * Importing by name from `lucide-react` dynamically was the alternative and is
 * worse: it pulls the entire icon set into the bundle, several megabytes of it,
 * to render fourteen glyphs.
 */
export type TenantNavigationIcon = React.ComponentType<{ className?: string }>;

const TENANT_NAVIGATION_ICONS: Record<string, TenantNavigationIcon> = {
  BarChart3,
  BedDouble,
  Boxes,
  Building2,
  ClipboardList,
  Droplet,
  Droplets,
  FlaskConical,
  Heart,
  Hospital,
  LayoutDashboard,
  MessageSquare,
  PhoneCall,
  Pill,
  Receipt,
  Shield,
  Siren,
  Stethoscope,
  Syringe,
  Wrench,
};

/**
 * The fallback is a real icon, not null.
 *
 * A module whose icon name this build does not know is a manifest that is ahead
 * of the deployed frontend — a new module shipped server-side first. Rendering
 * it with a neutral glyph keeps it reachable; refusing to render it would hide
 * a module the user has every right to open, which is the worse failure.
 */
export function resolveTenantNavigationIcon(
  name: string,
): TenantNavigationIcon {
  return TENANT_NAVIGATION_ICONS[name] ?? CircleDot;
}

/** The names this build can render, for the test that pins them to the manifest. */
export function knownTenantNavigationIconNames(): string[] {
  return Object.keys(TENANT_NAVIGATION_ICONS);
}
