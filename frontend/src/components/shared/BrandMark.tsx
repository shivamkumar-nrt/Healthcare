"use client";

import { useTheme } from "@/contexts/ThemeContext";
import { brandInitials, isCustomBrandLogo } from "@/lib/brand-assets";
import { cn } from "@/components/ui/utils";

/**
 * The platform's brand mark, from Settings › Branding.
 *
 * Shows the uploaded logo when there is one. Until then it shows the app
 * name's initials on the brand colour, so a renamed platform never shows the
 * shipped product logo; both follow the saved settings.
 *
 * `className` sizes the mark (e.g. "w-8 h-8"); the initials scale with it.
 */
export function BrandMark({ className }: { className?: string }) {
  const { logoUrl, appName } = useTheme();

  if (isCustomBrandLogo(logoUrl)) {
    return (
      // Plain img: the logo is an uploaded file, not a build-time asset.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={logoUrl} alt={appName} className={cn("object-contain", className)} />
    );
  }

  return (
    <span
      role="img"
      aria-label={appName}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-md font-bold leading-none text-white select-none",
        className,
      )}
      style={{
        backgroundColor: "var(--brand-primary)",
        // Lets the initials size themselves to the box (cqh units below).
        containerType: "size",
      }}
    >
      <span style={{ fontSize: "42cqh" }}>{brandInitials(appName)}</span>
    </span>
  );
}
